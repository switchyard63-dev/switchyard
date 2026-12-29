package switchyard.core

import java.io.File

/** Vocabulary follows CONTEXT.md: Workspace, Repo, Task, Primary repo, Agent session. */

enum class TaskStatus(val label: String) {
    WORKING("Working"),
    WAITING("Waiting on you"),
    DONE("Done"),
    ERROR("Error"),
    STOPPED("Stopped"),

    /** Polling fallback only: the agent has been quiet for a while. */
    IDLE("Idle");

    companion object {
        fun parse(value: String?): TaskStatus =
            entries.firstOrNull { it.name.equals(value, ignoreCase = true) } ?: STOPPED
    }
}

/** One git repository inside a Workspace. [path] is the main checkout. */
data class Repo(
    val id: String,
    val name: String,
    val path: String,
    val defaultBranch: String = "main",
    /** Standing instructions for this repo ("use the Result pattern", "UI uses Angular Material"). Sent to the agent on every task that includes it. */
    val instructions: String = "",
    /** Commands that start this repo's app, one per line ("pnpm build", then "pnpm run dev"). Run in order from the Task's worktree by the Run button, every time. */
    val runCommand: String = "",
    /** Commands that prepare a Task's worktree, one per line ("pnpm install"). Run once per Task and Repo, before the first start. */
    val setupCommand: String = "",
    /** Address opened in the browser once it answers ("http://localhost:4200"). Blank: no browser. */
    val runUrl: String = "",
)

/** A named group of Repos that belong together. */
data class Workspace(
    val id: String,
    val name: String,
    val repos: List<Repo> = emptyList(),
) {
    fun repo(id: String): Repo? = repos.firstOrNull { it.id == id }
}

/** The worktree a Task owns for one Repo. */
data class RepoWorktree(
    val repoId: String,
    val worktreePath: String,
    val baseBranch: String,
    /** True once the Task branch has been merged into [baseBranch] and pushed. */
    val merged: Boolean = false,
    /** True once the branch has been pushed for review. */
    val pushed: Boolean = false,
    /** The merge request GitLab created for the branch, when its link was in the push output. */
    val mrUrl: String = "",
    /** True once this Repo's setup commands have been started in this worktree, so they are not repeated on every run. */
    val setupDone: Boolean = false,
)

/** A read-only Repo read from a chosen branch: the Task's own detached checkout of it. [repoPath] is kept so it can be removed even after the Repo left the Workspace. */
data class ReadOnlyCheckout(val repoId: String, val repoPath: String, val path: String, val branch: String)

/** Where the agent reads one of a Task's read-only Repos. [branch] is empty when it is the Repo's own folder. */
data class ReadOnlySource(val repo: Repo, val path: String, val branch: String)

/** One ticket's worth of work: a worktree per Repo on the same branch, and one Agent session. */
data class SwitchTask(
    val id: String,
    val workspaceId: String,
    val ticket: String,
    val title: String,
    val slug: String,
    val branch: String,
    val primaryRepoId: String,
    val worktrees: List<RepoWorktree>,
    val status: TaskStatus = TaskStatus.STOPPED,
    val createdAt: Long = 0,
    /** When the last Repo was merged and the Task became Done; 0 until then. */
    val doneAt: Long = 0,
    val portOffset: Int = 0,
    /** Copilot session id, filled in from hook events when known. Used to resume the right session. */
    val agentSessionId: String? = null,
    /** Order the user chose for merging; empty until the Complete task flow is used. */
    val mergeOrder: List<String> = emptyList(),
    /** Which agent runs this Task: "copilot" or "claude". Chosen when the Task is created. */
    val agent: String = "copilot",
    /** Repos the agent may read for context but must not change. They get no branch: the agent reads the Repo's own folder, or a [readOnlyCheckouts] entry. */
    val readOnlyRepoIds: List<String> = emptyList(),
    /** The read-only Repos that are read from a chosen branch. A Repo left out is read from its own folder. */
    val readOnlyCheckouts: List<ReadOnlyCheckout> = emptyList(),
    /** The agent also gets WebStorm's database tools through the IDE MCP server. [databaseHint] names the data source to use, if the user said. */
    val ideDatabase: Boolean = false,
    val databaseHint: String = "",
    /** A folder of design images/mock-ups the agent should look at. Empty when none. */
    val designDir: String = "",
) {
    /** The Task set to Done as it is: nothing is merged, and the branches and worktrees stay. A Task that is already Done keeps the time it was finished. */
    fun markedDone(now: Long): SwitchTask = if (status == TaskStatus.DONE) this else copy(status = TaskStatus.DONE, doneAt = now)

    fun worktree(repoId: String): RepoWorktree? = worktrees.firstOrNull { it.repoId == repoId }
    val primaryWorktree: RepoWorktree? get() = worktree(primaryRepoId)
}

fun SwitchTask.readOnlySources(workspace: Workspace?): List<ReadOnlySource> = readOnlyRepoIds.mapNotNull { id ->
    val repo = workspace?.repo(id) ?: return@mapNotNull null
    val checkout = readOnlyCheckouts.firstOrNull { it.repoId == id }
    ReadOnlySource(repo, checkout?.path ?: repo.path, checkout?.branch ?: "")
}

/**
 * The folders the agent must not change: what it reads, and the Repo folder behind a checkout, which it can find from there.
 * A Repo folder that holds one of the [writable] worktrees is left out, so that the Task can still do its work.
 */
fun List<ReadOnlySource>.protectedRoots(writable: List<String>): List<String> = flatMap { source ->
    val behind = source.repo.path.takeIf { repo -> writable.none { File(it).toPath().startsWith(File(repo).toPath()) } }
    listOfNotNull(source.path, behind)
}.distinct()

data class Registry(
    val version: Int = CURRENT_VERSION,
    val workspaces: List<Workspace> = emptyList(),
    val tasks: List<SwitchTask> = emptyList(),
) {
    fun workspace(id: String): Workspace? = workspaces.firstOrNull { it.id == id }
    fun task(id: String): SwitchTask? = tasks.firstOrNull { it.id == id }

    companion object {
        const val CURRENT_VERSION = 1
    }
}
