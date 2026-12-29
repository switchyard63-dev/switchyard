package switchyard.git

import switchyard.core.Registry
import switchyard.core.Naming
import switchyard.core.ReadOnlyCheckout
import switchyard.core.Repo
import switchyard.core.RepoWorktree
import switchyard.core.SwitchTask
import switchyard.core.TaskStatus
import switchyard.core.Workspace
import java.io.File
import java.io.IOException
import java.nio.file.FileVisitResult
import java.nio.file.Files
import java.nio.file.Path
import java.nio.file.SimpleFileVisitor
import java.nio.file.attribute.BasicFileAttributes
import kotlin.concurrent.thread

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
    /** Branch to read per read-only Repo id. A Repo left out is read from its own folder. */
    val readOnlyBranches: Map<String, String> = emptyMap(),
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
        return TaskPlan(slug, Naming.reviewBranch(request.title, request.ticket), planned)
    }

    /**
     * Creates one worktree per Repo, all on the same new branch, and a detached checkout for each read-only Repo that has a
     * branch chosen. If any of them fails, every worktree, checkout and branch already created is removed again, so a failed
     * attempt leaves nothing behind.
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
        val reads = request.readOnlyRepoIds.distinct().mapNotNull { id ->
            val branch = request.readOnlyBranches[id]?.takeIf { it.isNotBlank() } ?: return@mapNotNull null
            val repo = workspace.repo(id)!!
            ReadOnlyCheckout(id, repo.path, Naming.readOnlyPath(repo.path, plan.slug, taskId).toString(), branch)
        }
        for (c in reads) {
            validateForRead(workspace.repo(c.repoId)!!, c)?.let { return CreateResult.Failed(it) }
        }

        val created = ArrayList<PlannedWorktree>()
        val reused = HashSet<String>()
        for (p in plan.worktrees) {
            val repo = workspace.repo(p.repoId)!!
            val target = File(p.path)
            target.parentFile?.mkdirs()
            // Start from the remote's version of the base so the branch matches what a reviewer will see; fall back to the local branch when there is no remote.
            fetch(repo.path)
            val r = addWorktreeOnBranch(repo, p, plan.branch)
            if (!r.first.ok) {
                rollback(workspace, created, plan.branch, reused)
                return CreateResult.Failed("${repo.name}: ${r.first.message()}")
            }
            if (r.second) reused.add(p.repoId)
            created.add(p)
        }
        val checkedOut = ArrayList<ReadOnlyCheckout>()
        for (c in reads) {
            // Listed before git runs: it can fail and still leave the folder, for example when a post-checkout hook fails.
            checkedOut.add(c)
            File(c.path).parentFile?.mkdirs()
            val r = git.run(c.repoPath, "worktree", "add", "--detach", c.path, readRef(c.repoPath, c.branch))
            if (!r.ok) {
                removeCheckouts(checkedOut)
                rollback(workspace, created, plan.branch)
                return CreateResult.Failed("${workspace.repo(c.repoId)!!.name}: ${r.message()}")
            }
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
            readOnlyCheckouts = checkedOut,
            ideDatabase = request.ideDatabase,
            databaseHint = request.databaseHint.trim(),
            designDir = request.designDir.trim(),
        )
        return CreateResult.Created(task)
    }

    private fun validateForCreate(repo: Repo, p: PlannedWorktree, branch: String, allowRemoteBranch: Boolean = false): String? {
        val dir = File(repo.path)
        if (!dir.isDirectory) return "${repo.name}: folder not found (${repo.path})."
        if (git.run(dir, "rev-parse", "--is-inside-work-tree").out() != "true") return "${repo.name}: not a git repository."
        if (!hasRef(dir, "HEAD")) {
            return "${repo.name}: this repository has no commits yet, so there is nothing to branch from. Make a first commit (Repos tab, or remove and add the repo again)."
        }
        git.run(dir, "worktree", "prune") // a worktree folder deleted by hand would still count as holding its branch
        fetch(repo.path)
        if (!hasRef(dir, "refs/heads/${p.baseBranch}") && !hasRef(dir, "refs/remotes/origin/${p.baseBranch}")) {
            return "${repo.name}: base branch '${p.baseBranch}' does not exist."
        }
        // A local branch of that name is reused (its remote copy may have been deleted after a merge), unless another folder has it checked out.
        if (hasRef(dir, "refs/heads/$branch")) {
            checkedOutAt(dir, branch)?.let { return "${repo.name}: branch '$branch' is already checked out in $it. Switch that folder to another branch, or pick another title." }
        }
        if (!allowRemoteBranch && hasRef(dir, "refs/remotes/origin/$branch")) return "${repo.name}: branch '$branch' already exists on origin. Pick another title."
        if (File(p.path).exists()) return "${repo.name}: ${p.path} already exists."
        return null
    }

    private fun validateForRead(repo: Repo, c: ReadOnlyCheckout): String? {
        val dir = File(repo.path)
        if (!dir.isDirectory) return "${repo.name}: folder not found (${repo.path})."
        if (git.run(dir, "rev-parse", "--is-inside-work-tree").out() != "true") return "${repo.name}: not a git repository."
        fetch(repo.path)
        if (!hasRef(dir, readRef(repo.path, c.branch))) return "${repo.name}: branch '${c.branch}' does not exist."
        if (File(c.path).exists()) return "${repo.name}: ${c.path} already exists."
        return null
    }

    /** The full name of what a read-only checkout shows, so a tag of the same name is never taken for the branch. */
    private fun readRef(path: String, branch: String): String =
        "refs/remotes/origin/$branch".takeIf { hasRef(File(path), it) } ?: "refs/heads/$branch"

    private fun hasRef(dir: File, ref: String) = git.run(dir, "rev-parse", "--verify", "--quiet", ref).ok

    /** The folder that has [branch] checked out (the repo itself or one of its worktrees), or null when none does. */
    private fun checkedOutAt(dir: File, branch: String): String? {
        var path: String? = null
        for (line in git.run(dir, "worktree", "list", "--porcelain").stdout.lines()) {
            when {
                line.startsWith("worktree ") -> path = line.removePrefix("worktree ").trim()
                line.trim() == "branch refs/heads/$branch" -> return path
            }
        }
        return null
    }

    /** Brings `origin` up to date. Quietly does nothing when there is no remote or it cannot be reached. */
    fun fetch(repoPath: String): Boolean =
        git.run(repoPath, "remote", "get-url", "origin").ok && git.run(repoPath, "fetch", "--prune", "origin").ok

    /** What to compare against and branch from: `origin/<base>` when it exists, else the local base branch. */
    fun baseRef(path: String, baseBranch: String): String =
        if (git.run(path, "rev-parse", "--verify", "--quiet", "refs/remotes/origin/$baseBranch").ok) "origin/$baseBranch" else baseBranch

    private fun startPoint(repoPath: String, baseBranch: String) = baseRef(repoPath, baseBranch)

    /** Branches a Task can start from: the remote's first (what reviewers see), then local ones the remote does not have. */
    fun branchChoices(path: String): List<String> = (originBranches(path) + localBranches(path)).distinct()

    /** The branches origin had at the last fetch. */
    fun originBranches(path: String): List<String> =
        git.run(path, "for-each-ref", "--format=%(refname:short)", "refs/remotes/origin").stdout.lines()
            .map { it.trim().removePrefix("origin/") }.filter { it.isNotBlank() && it != "HEAD" && it != "origin" }

    /** The base branch for a Repo being added: the remote's default, else main, else master, else the one checked out. */
    fun defaultBase(path: String): String {
        val remoteDefault = git.run(path, "symbolic-ref", "-q", "refs/remotes/origin/HEAD").out().removePrefix("refs/remotes/origin/")
        val branches = branchChoices(path)
        return listOf(remoteDefault, "main", "master").firstOrNull { it in branches } ?: currentBranch(path).ifBlank { "main" }
    }

    /** [registry] with another base branch saved for a Repo. Only new Tasks read it: a Task keeps the base it was created with. */
    fun withBase(registry: Registry, workspaceId: String, repoId: String, branch: String): Registry {
        val repo = requireNotNull(registry.workspace(workspaceId)?.repo(repoId)) { "Unknown Repo." }
        require(branch in branchChoices(repo.path)) { "${repo.name} has no branch called '$branch'." }
        return registry.copy(workspaces = registry.workspaces.map { w ->
            if (w.id != workspaceId) w else w.copy(repos = w.repos.map { if (it.id == repoId) it.copy(defaultBranch = branch) else it })
        })
    }

    /** [fetch], but the caller waits at most [waitMillis]. A slower fetch carries on by itself (it is not killed, which could leave lock files). */
    fun fetchWithin(repoPath: String, waitMillis: Long) {
        thread(isDaemon = true, name = "switchyard-fetch") { fetch(repoPath) }.join(waitMillis)
    }

    /** Makes the worktree on [branch]: a new branch from the base, or the existing local branch as it is. Second is true when the branch was reused. */
    private fun addWorktreeOnBranch(repo: Repo, p: PlannedWorktree, branch: String): Pair<GitResult, Boolean> {
        val dir = File(repo.path)
        if (hasRef(dir, "refs/heads/$branch")) return git.run(dir, "worktree", "add", p.path, branch) to true
        return git.run(dir, "worktree", "add", "--no-track", "-b", branch, p.path, startPoint(repo.path, p.baseBranch)) to false
    }

    /** Branches that were already there are kept: only the ones this attempt made are deleted. */
    private fun rollback(workspace: Workspace, created: List<PlannedWorktree>, branch: String, keep: Set<String> = emptySet()) {
        for (p in created.asReversed()) {
            val repo = workspace.repo(p.repoId) ?: continue
            removeWorktree(repo.path, p.path)
            if (p.repoId !in keep) git.run(repo.path, "branch", "-D", branch)
        }
    }

    /**
     * Gives a Task that already exists a worktree in [repoId], on the Task's branch (an existing local branch is reused, which is
     * what makes switching a Repo away and back lossless). The base branch is the Repo's default unless [baseBranch] says otherwise.
     */
    fun addWorktree(workspace: Workspace, task: SwitchTask, repoId: String, baseBranch: String? = null): Result<RepoWorktree> {
        val repo = workspace.repo(repoId) ?: return Result.failure(IllegalStateException("That Repo is not in this Workspace."))
        if (task.worktree(repoId) != null) return Result.failure(IllegalStateException("${repo.name} already has a worktree in this Task."))
        val p = PlannedWorktree(repo.id, repo.name, Naming.worktreePath(repo.path, task.slug).toString(), baseBranch ?: repo.defaultBranch)
        validateForCreate(repo, p, task.branch, allowRemoteBranch = true)?.let { return Result.failure(IllegalStateException(it)) }
        File(p.path).parentFile?.mkdirs()
        val r = addWorktreeOnBranch(repo, p, task.branch)
        if (!r.first.ok) return Result.failure(IllegalStateException("${repo.name}: ${r.first.message()}"))
        return Result.success(RepoWorktree(repo.id, p.path, p.baseBranch))
    }

    /**
     * Takes a Repo's worktree away from a Task. The branch is kept, with everything committed on it, so the Repo can come back later.
     * Returns why it was refused (uncommitted changes would be lost), or null when the worktree is gone.
     */
    fun dropWorktree(repo: Repo, wt: RepoWorktree): String? {
        if (File(wt.worktreePath).isDirectory && git.run(wt.worktreePath, "status", "--porcelain").out().isNotEmpty()) {
            return "${repo.name} has changes that are not committed. Commit or discard them first, so nothing is lost."
        }
        if (!removeWorktree(repo.path, wt.worktreePath)) return "${repo.name}: could not remove ${wt.worktreePath}."
        return null
    }

    /** Links the worktree's `node_modules` to the main checkout's when both were installed from the same lockfile. Returns the folders linked. */
    fun shareNodeModules(repoPath: String, worktreePath: String, windows: Boolean): List<String> =
        NodeModulesShare.link(git, File(repoPath), File(worktreePath), windows)

    // ---- Status and changes ----------------------------------------------------------------

    fun status(worktreePath: String, baseBranch: String): RepoStatus {
        val branch = git.run(worktreePath, "rev-parse", "--abbrev-ref", "HEAD").out()
        val uncommitted = git.run(worktreePath, "status", "--porcelain").out().isNotEmpty()
        val ahead = git.run(worktreePath, "rev-list", "--count", "${baseRef(worktreePath, baseBranch)}..HEAD").out().toIntOrNull() ?: 0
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
        val r = git.run(worktreePath, "merge-base", baseRef(worktreePath, baseBranch), "HEAD")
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

    // ---- Review: push for a merge request, follow it, keep the branch current -----------------------------------------------

    /** What pushing a Task's branch for one Repo did. [url] is the merge request link GitLab printed, when there was one. */
    data class PushOutcome(val pushed: Boolean, val url: String = "", val message: String = "", val noRemote: Boolean = false, val usedOptions: Boolean = false)

    /**
     * Pushes [branch] to origin. GitLab creates the merge request from the push options and prints its link; a server that does not
     * take push options gets a plain push, and its "create merge request" link (if it prints one) is kept instead.
     */
    fun pushForReview(worktreePath: String, branch: String, baseBranch: String, mrTitle: String): PushOutcome {
        if (!git.run(worktreePath, "remote", "get-url", "origin").ok) return PushOutcome(false, message = "This repo has no 'origin' remote.", noRemote = true)
        val withOptions = git.run(worktreePath, "push", "-u", "origin", "$branch:$branch",
            "-o", "merge_request.create", "-o", "merge_request.target=$baseBranch", "-o", "merge_request.title=$mrTitle")
        if (withOptions.ok) return PushOutcome(true, mergeRequestUrl(withOptions.stdout + "\n" + withOptions.stderr), usedOptions = true)
        val unsupported = (withOptions.stderr + withOptions.stdout).contains("push options", ignoreCase = true)
        if (!unsupported) return PushOutcome(false, message = withOptions.message())
        val plain = git.run(worktreePath, "push", "-u", "origin", "$branch:$branch")
        return if (plain.ok) PushOutcome(true, mergeRequestUrl(plain.stdout + "\n" + plain.stderr)) else PushOutcome(false, message = plain.message())
    }

    /** The first merge request link in GitLab's push output, or "". */
    fun mergeRequestUrl(output: String): String =
        Regex("""https?://\S*/merge_requests/\S+""").find(output)?.value?.trimEnd('.', ',', ')') ?: ""

    /** Makes everything on the branch since it left the base into one commit. Only for a branch that has not been pushed: it rewrites history. */
    fun squash(worktreePath: String, baseBranch: String, message: String): Result<Boolean> {
        val base = mergeBase(worktreePath, baseBranch) ?: return Result.failure(IllegalStateException("No common ancestor with $baseBranch."))
        if (git.run(worktreePath, "rev-list", "--count", "$base..HEAD").out().toIntOrNull() ?: 0 <= 1) return Result.success(false)
        val reset = git.run(worktreePath, "reset", "--soft", base)
        if (!reset.ok) return Result.failure(IllegalStateException(reset.message()))
        val commit = git.run(worktreePath, "commit", "-m", message)
        return if (commit.ok) Result.success(true) else Result.failure(IllegalStateException(commit.message()))
    }

    /**
     * True when the branch's work is in `origin/<base>`: its tip is an ancestor, or (a squash merge) none of the files it changed
     * still differ from the base. Fetches first.
     */
    fun landedInBase(worktreePath: String, branch: String, baseBranch: String): Boolean {
        fetch(worktreePath)
        val base = baseRef(worktreePath, baseBranch)
        if (git.run(worktreePath, "merge-base", "--is-ancestor", branch, base).ok) return true
        val fork = git.run(worktreePath, "merge-base", base, branch)
        if (!fork.ok) return false
        val files = git.run(worktreePath, "diff", "--name-only", fork.out(), branch).stdout.lines().filter { it.isNotBlank() }
        if (files.isEmpty()) return false
        return git.run(worktreePath, *(listOf("diff", "--quiet", base, branch, "--") + files).toTypedArray()).ok
    }

    /** Merges the newest `origin/<base>` into the Task's branch in its worktree. A conflict is left in progress for the IDE. */
    fun updateFromBase(worktreePath: String, baseBranch: String): MergeResult {
        if (mergeInProgress(worktreePath)) return MergeResult.Failed("A merge is already in progress in this worktree. Resolve or abort it in the IDE, then retry.")
        if (git.run(worktreePath, "status", "--porcelain", "--untracked-files=no").out().isNotEmpty()) return MergeResult.Failed("This worktree has uncommitted changes. Commit them first.")
        fetch(worktreePath)
        val base = baseRef(worktreePath, baseBranch)
        if (git.run(worktreePath, "merge-base", "--is-ancestor", base, "HEAD").ok) return MergeResult.AlreadyMerged
        val r = git.run(worktreePath, "merge", "--no-ff", "-m", "Merge $base", base)
        if (r.ok) return MergeResult.Merged
        val conflicts = git.run(worktreePath, "diff", "--name-only", "--diff-filter=U").stdout.lines().filter { it.isNotBlank() }
        return if (conflicts.isNotEmpty()) MergeResult.Conflict(conflicts) else MergeResult.Failed(r.message())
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

    /** Throws a Task's work away: its worktrees and branch in every Repo that is not merged yet, and its read-only checkouts. */
    fun discard(workspace: Workspace?, task: SwitchTask) {
        for (wt in task.worktrees) {
            if (wt.merged) continue
            val repo = workspace?.repo(wt.repoId) ?: continue
            removeWorktree(repo.path, wt.worktreePath)
            deleteBranch(repo.path, task.branch)
        }
        removeReadOnlyCheckouts(task)
    }

    fun removeReadOnlyCheckouts(task: SwitchTask) = removeCheckouts(task.readOnlyCheckouts)

    private fun removeCheckouts(checkouts: List<ReadOnlyCheckout>) {
        for (c in checkouts) if (Naming.isReadOnlyPath(c.path)) removeWorktree(c.repoPath, c.path)
    }

    /** Removes the worktree folder and its git bookkeeping. The branch is kept. Refuses a folder that is, or holds, the Repo's own. */
    fun removeWorktree(repoPath: String, worktreePath: String): Boolean {
        if (worktreePath.isBlank() || File(repoPath).canonicalFile.toPath().startsWith(File(worktreePath).canonicalFile.toPath())) return false
        // A linked node_modules goes first: deleting the worktree must never follow it into the main checkout.
        NodeModulesShare.unlinkAll(File(worktreePath))
        val r = git.run(repoPath, "worktree", "remove", "--force", worktreePath)
        git.run(repoPath, "worktree", "prune")
        val dir = File(worktreePath)
        if (dir.exists()) deleteTree(dir.toPath())
        // Remove the "<repo>.switchyard" folder too if this was its last Task.
        val parent = dir.parentFile
        if (parent != null && parent.name.endsWith(".switchyard") && parent.isDirectory && parent.list().isNullOrEmpty()) parent.delete()
        return r.ok || !dir.exists()
    }

    /** Deletes a folder without going through links (or Windows junctions, as package managers make): what they point at is not ours. */
    private fun deleteTree(root: Path) {
        fun delete(path: Path) {
            val file = path.toFile()
            if (!file.delete()) {
                file.setWritable(true)
                file.delete()
            }
        }
        Files.walkFileTree(root, object : SimpleFileVisitor<Path>() {
            override fun preVisitDirectory(dir: Path, attrs: BasicFileAttributes): FileVisitResult {
                if (!attrs.isOther) return FileVisitResult.CONTINUE
                delete(dir)
                return FileVisitResult.SKIP_SUBTREE
            }

            override fun visitFile(file: Path, attrs: BasicFileAttributes): FileVisitResult = FileVisitResult.CONTINUE.also { delete(file) }

            override fun visitFileFailed(file: Path, exc: IOException): FileVisitResult = FileVisitResult.CONTINUE

            override fun postVisitDirectory(dir: Path, exc: IOException?): FileVisitResult = FileVisitResult.CONTINUE.also { delete(dir) }
        })
    }

    fun deleteBranch(repoPath: String, branch: String): Boolean = git.run(repoPath, "branch", "-D", branch).ok

    /** The branch HEAD is on. Also right in a repo with no commits yet, where `rev-parse --abbrev-ref HEAD` only says "HEAD". */
    fun currentBranch(path: String): String = RepoSetup(git).branchOf(File(path))

    fun isGitRepo(path: String): Boolean = Files.isDirectory(Path.of(path)) && git.run(path, "rev-parse", "--is-inside-work-tree").out() == "true"

    fun localBranches(path: String): List<String> =
        git.run(path, "for-each-ref", "--format=%(refname:short)", "refs/heads").stdout.lines().filter { it.isNotBlank() }

    /** A short fingerprint of the working state, used by the polling fallback to notice that something changed. */
    fun fingerprint(worktreePath: String): String =
        git.run(worktreePath, "status", "--porcelain").stdout.hashCode().toString() + ":" + git.run(worktreePath, "rev-parse", "HEAD").out()
}
