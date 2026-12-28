package switchyard.git

import switchyard.core.RepoWorktree
import switchyard.core.SwitchTask
import switchyard.core.TaskStatus
import switchyard.core.Workspace

enum class Outcome {
    /** Merged into the base branch and pushed. */
    PUSHED,

    /** Merged into the base branch; there is no remote to push to. */
    MERGED_NO_REMOTE,

    /** Already merged and pushed in an earlier run. */
    SKIPPED,
    CONFLICT,
    FAILED,
    NOT_ATTEMPTED,
}

data class RepoRunResult(
    val repoId: String,
    val outcome: Outcome,
    val message: String = "",
    val conflictFiles: List<String> = emptyList(),
    /** True if uncommitted work in the worktree was committed before merging. */
    val committed: Boolean = false,
)

data class CompletionResult(
    val results: List<RepoRunResult>,
    val task: SwitchTask,
    /** True only when every Repo is merged and the worktrees were removed. */
    val completed: Boolean,
) {
    val stoppedAt: RepoRunResult? get() = results.firstOrNull { it.outcome == Outcome.CONFLICT || it.outcome == Outcome.FAILED }
}

/**
 * Completes a Task across its Repos (ADR: Complete task). In the user's chosen order, per Repo: commit any uncommitted work, merge the
 * Task branch into the base branch, push. It stops at the first conflict or failure and leaves the later Repos untouched. Worktrees are removed
 * only after every Repo has merged. Branches are kept. Running it again after fixing a problem continues where it stopped.
 */
class CompletionRunner(private val service: WorktreeService) {

    fun run(
        workspace: Workspace,
        task: SwitchTask,
        order: List<String>,
        commitMessage: String,
        onProgress: (RepoRunResult) -> Unit = {},
    ): CompletionResult {
        val sequence = normalizeOrder(task, order)
        var current = task.copy(mergeOrder = sequence)
        val results = ArrayList<RepoRunResult>()
        var stopped = false

        for (repoId in sequence) {
            val wt = current.worktree(repoId) ?: continue
            if (stopped) {
                results.add(RepoRunResult(repoId, Outcome.NOT_ATTEMPTED).also(onProgress))
                continue
            }
            if (wt.merged) {
                results.add(RepoRunResult(repoId, Outcome.SKIPPED).also(onProgress))
                continue
            }
            val repo = workspace.repo(repoId)
            if (repo == null) {
                stopped = true
                results.add(RepoRunResult(repoId, Outcome.FAILED, "This Repo is no longer in the Workspace.").also(onProgress))
                continue
            }
            val result = completeOne(repo.path, wt, current.branch, commitMessage)
            results.add(result.also(onProgress))
            when (result.outcome) {
                Outcome.PUSHED, Outcome.MERGED_NO_REMOTE -> current = current.withMerged(repoId)
                else -> stopped = true
            }
        }

        val allMerged = current.worktrees.all { it.merged }
        if (allMerged) {
            for (wt in current.worktrees) {
                val repo = workspace.repo(wt.repoId) ?: continue
                service.removeWorktree(repo.path, wt.worktreePath)
            }
            service.removeReadOnlyCheckouts(current)
            current = current.copy(status = TaskStatus.DONE, doneAt = System.currentTimeMillis())
        }
        return CompletionResult(results, current, completed = allMerged)
    }

    private fun completeOne(repoPath: String, wt: RepoWorktree, branch: String, commitMessage: String): RepoRunResult {
        val committed = service.commitAll(wt.worktreePath, commitMessage).fold(
            onSuccess = { it },
            onFailure = { return RepoRunResult(wt.repoId, Outcome.FAILED, "Could not commit the worktree: ${it.message}") },
        )
        return when (val merge = service.merge(repoPath, branch, wt.baseBranch, "Merge $branch")) {
            is MergeResult.Conflict -> RepoRunResult(wt.repoId, Outcome.CONFLICT, "Merge conflict. Resolve it in the IDE, then complete the Task again.", merge.files, committed)
            is MergeResult.Failed -> RepoRunResult(wt.repoId, Outcome.FAILED, merge.message, committed = committed)
            MergeResult.Merged, MergeResult.AlreadyMerged -> when (val push = service.push(repoPath, wt.baseBranch)) {
                PushResult.Pushed -> RepoRunResult(wt.repoId, Outcome.PUSHED, committed = committed)
                PushResult.NoRemote -> RepoRunResult(wt.repoId, Outcome.MERGED_NO_REMOTE, "Merged. There is no 'origin' remote, so nothing was pushed.", committed = committed)
                is PushResult.Failed -> RepoRunResult(wt.repoId, Outcome.FAILED, "Merged, but the push failed: ${push.message}", committed = committed)
            }
        }
    }

    /** The user's order, with anything missing appended in the Task's own order and unknown ids dropped. */
    fun normalizeOrder(task: SwitchTask, order: List<String>): List<String> {
        val known = task.worktrees.map { it.repoId }
        val picked = order.filter { it in known }.distinct()
        return picked + known.filter { it !in picked }
    }

    private fun SwitchTask.withMerged(repoId: String): SwitchTask =
        copy(worktrees = worktrees.map { if (it.repoId == repoId) it.copy(merged = true) else it })
}
