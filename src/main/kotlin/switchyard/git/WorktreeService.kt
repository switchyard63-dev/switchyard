package switchyard.git

import switchyard.core.Naming
import switchyard.core.Repo
import switchyard.core.RepoWorktree
import switchyard.core.SwitchTask
import switchyard.core.TaskStatus
import switchyard.core.Workspace
import java.io.File
import java.nio.file.Files
import java.nio.file.Path

data class NewTaskRequest(
    val ticket: String,
    val title: String,
    val repoIds: List<String>,
    val primaryRepoId: String,
    /** Base branch per Repo id. Missing entries use the Repo's default branch. */
    val baseBranches: Map<String, String> = emptyMap(),
    val agent: String = "copilot",
    /** Repos the agent can read but not change (no worktree is made for them). */
    val readOnlyRepoIds: List<String> = emptyList(),
    val ideDatabase: Boolean = false,
    val databaseHint: String = "",
    val designDir: String = "",
)

/** What creating a Task would do, shown in the New task dialog before anything is created. */
data class TaskPlan(
    val slug: String,
    val branch: String,
    val worktrees: List<PlannedWorktree>,
)

data class PlannedWorktree(val repoId: String, val repoName: String, val path: String, val baseBranch: String)

sealed class CreateResult {
    data class Created(val task: SwitchTask) : CreateResult()
    data class Failed(val message: String) : CreateResult()
}

data class ChangedFile(
    val path: String,
    /** 'M' modified, 'A' added, 'D' deleted, 'R' renamed. */
    val kind: Char,
    val added: Int,
    val removed: Int,
    val untracked: Boolean = false,
    val oldPath: String? = null,
)

data class RepoStatus(
    val branch: String,
    val changedFiles: Int,
    val uncommitted: Boolean,
    /** Commits on the Task branch that are not on the base branch. */
    val ahead: Int,
)

sealed class MergeResult {
    object Merged : MergeResult()
    object AlreadyMerged : MergeResult()
    data class Conflict(val files: List<String>) : MergeResult()
    data class Failed(val message: String) : MergeResult()
}

sealed class PushResult {
    object Pushed : PushResult()

    /** There is no remote called origin, so nothing to push. */
    object NoRemote : PushResult()
    data class Failed(val message: String) : PushResult()
}

class WorktreeService(private val git: GitCli = GitCli()) {

    // ---- Planning and creation -------------------------------------------------------------

    fun plan(workspace: Workspace, request: NewTaskRequest): TaskPlan {
        val slug = Naming.slugify(request.ticket.ifBlank { request.title })
        val planned = request.repoIds.mapNotNull { id ->
            val repo = workspace.repo(id) ?: return@mapNotNull null
            PlannedWorktree(repo.id, repo.name, Naming.worktreePath(repo.path, slug).toString(), request.baseBranches[id] ?: repo.defaultBranch)
        }
        return TaskPlan(slug, Naming.branchName(slug), planned)
    }

    /**
     * Creates one worktree per Repo, all on the same new branch. If any Repo fails, every worktree and branch
     * already created is removed again, so a failed attempt leaves nothing behind.
     */
    fun create(
        workspace: Workspace,
        request: NewTaskRequest,
        taskId: String,
        createdAt: Long,
        portOffset: Int,
    ): CreateResult {
        if (request.repoIds.isEmpty()) return CreateResult.Failed("Pick at least one Repo.")
        if (request.readOnlyRepoIds.any { it in request.repoIds }) return CreateResult.Failed("A Repo cannot be both writable and read-only.")
        if (request.readOnlyRepoIds.any { id -> workspace.repo(id) == null }) return CreateResult.Failed("A read-only Repo is not in this Workspace.")
        if (request.primaryRepoId !in request.repoIds) return CreateResult.Failed("The primary Repo must be one of the picked Repos.")
        val plan = plan(workspace, request)
        if (plan.worktrees.size != request.repoIds.size) return CreateResult.Failed("A picked Repo is not in this Workspace.")

        // Check everything first so the common failures never touch the disk.
        for (p in plan.worktrees) {
            val repo = workspace.repo(p.repoId)!!
            validateForCreate(repo, p, plan.branch)?.let { return CreateResult.Failed(it) }
        }

        val created = ArrayList<PlannedWorktree>()
        for (p in plan.worktrees) {
            val repo = workspace.repo(p.repoId)!!
            val target = File(p.path)
            target.parentFile?.mkdirs()
            val r = git.run(repo.path, "worktree", "add", "-b", plan.branch, p.path, p.baseBranch)
            if (!r.ok) {
                rollback(workspace, created, plan.branch)
                return CreateResult.Failed("${repo.name}: ${r.message()}")
            }
            created.add(p)
        }

        val task = SwitchTask(
            id = taskId,
            workspaceId = workspace.id,
            ticket = request.ticket.ifBlank { plan.slug },
            title = request.title,
            slug = plan.slug,
            branch = plan.branch,
            primaryRepoId = request.primaryRepoId,
            worktrees = plan.worktrees.map { RepoWorktree(it.repoId, it.path, it.baseBranch) },
            status = TaskStatus.WAITING,
            createdAt = createdAt,
            portOffset = portOffset,
            agent = switchyard.core.Agents.normalize(request.agent),
            readOnlyRepoIds = request.readOnlyRepoIds,
            ideDatabase = request.ideDatabase,
            databaseHint = request.databaseHint.trim(),
            designDir = request.designDir.trim(),
        )
        return CreateResult.Created(task)
    }

    private fun validateForCreate(repo: Repo, p: PlannedWorktree, branch: String): String? {
        val dir = File(repo.path)
        if (!dir.isDirectory) return "${repo.name}: folder not found (${repo.path})."
        if (git.run(dir, "rev-parse", "--is-inside-work-tree").out() != "true") return "${repo.name}: not a git repository."
        if (!git.run(dir, "rev-parse", "--verify", "--quiet", "refs/heads/${p.baseBranch}").ok) {
            return "${repo.name}: base branch '${p.baseBranch}' does not exist."
        }
        if (git.run(dir, "rev-parse", "--verify", "--quiet", "refs/heads/$branch").ok) {
            return "${repo.name}: branch '$branch' already exists."
        }
        if (File(p.path).exists()) return "${repo.name}: ${p.path} already exists."
        return null
    }

    private fun rollback(workspace: Workspace, created: List<PlannedWorktree>, branch: String) {
        for (p in created.asReversed()) {
            val repo = workspace.repo(p.repoId) ?: continue
            removeWorktree(repo.path, p.path)
            git.run(repo.path, "branch", "-D", branch)
        }
    }

    // ---- Status and changes ----------------------------------------------------------------

    fun status(worktreePath: String, baseBranch: String): RepoStatus {
        val branch = git.run(worktreePath, "rev-parse", "--abbrev-ref", "HEAD").out()
        val uncommitted = git.run(worktreePath, "status", "--porcelain").out().isNotEmpty()
        val ahead = git.run(worktreePath, "rev-list", "--count", "$baseBranch..HEAD").out().toIntOrNull() ?: 0
        return RepoStatus(branch, changedFiles(worktreePath, baseBranch).size, uncommitted, ahead)
    }

    /** Files changed against the point where the Task branch left the base branch, including uncommitted and untracked files. */
    fun changedFiles(worktreePath: String, baseBranch: String): List<ChangedFile> {
        val base = mergeBase(worktreePath, baseBranch) ?: return emptyList()
        val files = LinkedHashMap<String, ChangedFile>()

        val numstat = HashMap<String, Pair<Int, Int>>()
        for (line in git.run(worktreePath, "diff", "--numstat", "-M", base).stdout.lines()) {
            val parts = line.split('\t')
            if (parts.size < 3) continue
            val path = parts.last().let { renameTarget(it) }
            numstat[path] = (parts[0].toIntOrNull() ?: 0) to (parts[1].toIntOrNull() ?: 0)
        }
        for (line in git.run(worktreePath, "diff", "--name-status", "-M", base).stdout.lines()) {
            if (line.isBlank()) continue
            val parts = line.split('\t')
            val code = parts[0].firstOrNull() ?: continue
            val path = parts.last()
            val (added, removed) = numstat[path] ?: (0 to 0)
            files[path] = ChangedFile(path, if (code == 'C') 'A' else code, added, removed, oldPath = if (code == 'R' && parts.size >= 3) parts[1] else null)
        }
        for (path in git.run(worktreePath, "ls-files", "--others", "--exclude-standard").stdout.lines()) {
            if (path.isBlank()) continue
            files[path] = ChangedFile(path, 'A', countLines(File(worktreePath, path)), 0, untracked = true)
        }
        return files.values.toList()
    }

    /** The old text of [relPath] (as of where the Task branch left the base branch), or null if the file is new. */
    fun fileAtBase(worktreePath: String, baseBranch: String, relPath: String): String? {
        val base = mergeBase(worktreePath, baseBranch) ?: return null
        val r = git.run(worktreePath, "show", "$base:$relPath")
        return if (r.ok) r.stdout else null
    }

    private fun mergeBase(worktreePath: String, baseBranch: String): String? {
        val r = git.run(worktreePath, "merge-base", baseBranch, "HEAD")
        return if (r.ok) r.out() else null
    }

    private fun renameTarget(path: String): String {
        // numstat prints renames as "old => new" or "dir/{old => new}/file"
        if (!path.contains(" => ")) return path
        val brace = Regex("""^(.*)\{(.*) => (.*)\}(.*)$""").find(path)
        if (brace != null) {
            val (pre, _, new, post) = brace.destructured
            return (pre + new + post).replace("//", "/")
        }
        return path.substringAfter(" => ")
    }

    private fun countLines(file: File): Int =
        try {
            if (file.isFile && file.length() < 2_000_000) file.readLines().size else 0
        } catch (e: java.io.IOException) {
            0
        }

    // ---- Committing, merging, pushing, cleaning up ----------------------------------------

    /** Commits everything in the worktree. Returns true if a commit was made, false if there was nothing to commit. */
    fun commitAll(worktreePath: String, message: String): Result<Boolean> {
        if (git.run(worktreePath, "status", "--porcelain").out().isEmpty()) return Result.success(false)
        val add = git.run(worktreePath, "add", "-A")
        if (!add.ok) return Result.failure(IllegalStateException(add.message()))
        val commit = git.run(worktreePath, "commit", "-m", message)
        return if (commit.ok) Result.success(true) else Result.failure(IllegalStateException(commit.message()))
    }

    fun isMerged(repoPath: String, branch: String, baseBranch: String): Boolean =
        git.run(repoPath, "merge-base", "--is-ancestor", branch, baseBranch).ok

    fun mergeInProgress(repoPath: String): Boolean = git.run(repoPath, "rev-parse", "-q", "--verify", "MERGE_HEAD").ok

    /**
     * Merges the Task branch into [baseBranch] in the Repo's main checkout (no fast-forward, so the Task stays visible in history).
     * On a conflict the merge is left in progress so it can be resolved in the IDE.
     */
    fun merge(repoPath: String, branch: String, baseBranch: String, message: String): MergeResult {
        if (mergeInProgress(repoPath)) return MergeResult.Failed("A merge is already in progress here. Resolve or abort it in the IDE, then retry.")
        if (isMerged(repoPath, branch, baseBranch)) return MergeResult.AlreadyMerged
        val current = git.run(repoPath, "rev-parse", "--abbrev-ref", "HEAD").out()
        if (current != baseBranch) return MergeResult.Failed("The main checkout is on '$current', not '$baseBranch'. Switch it to '$baseBranch' first.")
        if (git.run(repoPath, "status", "--porcelain", "--untracked-files=no").out().isNotEmpty()) {
            return MergeResult.Failed("The main checkout has uncommitted changes. Commit or stash them first.")
        }
        val r = git.run(repoPath, "merge", "--no-ff", "-m", message, branch)
        if (r.ok) return MergeResult.Merged
        val conflicts = git.run(repoPath, "diff", "--name-only", "--diff-filter=U").stdout.lines().filter { it.isNotBlank() }
        return if (conflicts.isNotEmpty()) MergeResult.Conflict(conflicts) else MergeResult.Failed(r.message())
    }

    fun push(repoPath: String, baseBranch: String): PushResult {
        if (!git.run(repoPath, "remote", "get-url", "origin").ok) return PushResult.NoRemote
        val r = git.run(repoPath, "push", "origin", baseBranch)
        return if (r.ok) PushResult.Pushed else PushResult.Failed(r.message())
    }

    /** Removes the worktree folder and its git bookkeeping. The branch is kept. */
    fun removeWorktree(repoPath: String, worktreePath: String): Boolean {
        val r = git.run(repoPath, "worktree", "remove", "--force", worktreePath)
        git.run(repoPath, "worktree", "prune")
        val dir = File(worktreePath)
        if (dir.exists()) dir.deleteRecursively()
        // Remove the "<repo>.switchyard" folder too if this was its last Task.
        val parent = dir.parentFile
        if (parent != null && parent.name.endsWith(".switchyard") && parent.isDirectory && parent.list().isNullOrEmpty()) parent.delete()
        return r.ok || !dir.exists()
    }

    fun deleteBranch(repoPath: String, branch: String): Boolean = git.run(repoPath, "branch", "-D", branch).ok

    fun currentBranch(path: String): String = git.run(path, "rev-parse", "--abbrev-ref", "HEAD").out()

    fun isGitRepo(path: String): Boolean = Files.isDirectory(Path.of(path)) && git.run(path, "rev-parse", "--is-inside-work-tree").out() == "true"

    fun localBranches(path: String): List<String> =
        git.run(path, "for-each-ref", "--format=%(refname:short)", "refs/heads").stdout.lines().filter { it.isNotBlank() }

    /** A short fingerprint of the working state, used by the polling fallback to notice that something changed. */
    fun fingerprint(worktreePath: String): String =
        git.run(worktreePath, "status", "--porcelain").stdout.hashCode().toString() + ":" + git.run(worktreePath, "rev-parse", "HEAD").out()
}
