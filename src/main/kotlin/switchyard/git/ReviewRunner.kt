package switchyard.git

import switchyard.core.SwitchTask
import switchyard.core.TaskStatus
import switchyard.core.Workspace

enum class PushOutcomeKind { PUSHED, NOTHING_TO_PUSH, NO_REMOTE, FAILED, ALREADY_MERGED }

data class RepoPushResult(val repoId: String, val outcome: PushOutcomeKind, val message: String = "", val url: String = "", val committed: Boolean = false)

data class ReviewPushResult(val results: List<RepoPushResult>, val task: SwitchTask)

/**
 * Finishing a Task by review (ADR 6): push each Repo's branch so GitLab opens a merge request, then follow the merge requests.
 * Nothing here merges into a base branch or touches the user's own checkout.
 */
class ReviewRunner(private val service: WorktreeService) {

    /**
     * Per Repo in [order] (all of the Task's Repos when empty): commit anything uncommitted, optionally squash (never after the first push),
     * push. A failure on one Repo does not stop the others. Repos with no changes are marked done with nothing pushed.
     */
    fun push(
        task: SwitchTask,
        order: List<String>,
        message: String,
        mrTitle: String,
        squash: Boolean,
        onProgress: (RepoPushResult) -> Unit = {},
    ): ReviewPushResult {
        val ids = order.filter { id -> task.worktree(id) != null }.ifEmpty { task.worktrees.map { it.repoId } }
        var current = task
        val results = ArrayList<RepoPushResult>()
        for (repoId in ids) {
            val wt = current.worktree(repoId) ?: continue
            val result = pushOne(current, wt, message, mrTitle, squash)
            results.add(result.also(onProgress))
            current = when (result.outcome) {
                PushOutcomeKind.PUSHED -> current.withWorktree(wt.copy(pushed = true, mrUrl = result.url.ifBlank { wt.mrUrl }))
                PushOutcomeKind.NOTHING_TO_PUSH, PushOutcomeKind.ALREADY_MERGED -> current.withWorktree(wt.copy(merged = true))
                else -> current
            }
        }
        return ReviewPushResult(results, current)
    }

    private fun pushOne(task: SwitchTask, wt: switchyard.core.RepoWorktree, message: String, mrTitle: String, squash: Boolean): RepoPushResult {
        if (wt.merged) return RepoPushResult(wt.repoId, PushOutcomeKind.ALREADY_MERGED)
        val committed = service.commitAll(wt.worktreePath, message).fold(
            onSuccess = { it },
            onFailure = { return RepoPushResult(wt.repoId, PushOutcomeKind.FAILED, "Could not commit the worktree: ${it.message}") },
        )
        if (!wt.pushed && service.status(wt.worktreePath, wt.baseBranch).ahead == 0) return RepoPushResult(wt.repoId, PushOutcomeKind.NOTHING_TO_PUSH, "No changes in this repo.", committed = committed)
        if (squash && !wt.pushed) {
            service.squash(wt.worktreePath, wt.baseBranch, message).onFailure { return RepoPushResult(wt.repoId, PushOutcomeKind.FAILED, "Could not squash: ${it.message}", committed = committed) }
        }
        val pushed = service.pushForReview(wt.worktreePath, task.branch, wt.baseBranch, mrTitle)
        return when {
            pushed.pushed -> RepoPushResult(wt.repoId, PushOutcomeKind.PUSHED, if (pushed.url.isBlank()) "Pushed. No merge request link was printed; open the repo in GitLab." else "", pushed.url, committed)
            pushed.noRemote -> RepoPushResult(wt.repoId, PushOutcomeKind.NO_REMOTE, pushed.message, committed = committed)
            else -> RepoPushResult(wt.repoId, PushOutcomeKind.FAILED, pushed.message, committed = committed)
        }
    }

    /** Looks for pushed Repos whose branch has landed in `origin/<base>`. When every Repo is merged the Task is Done and its worktrees go; branches stay. */
    fun check(workspace: Workspace, task: SwitchTask): SwitchTask {
        var current = task
        for (wt in task.worktrees) {
            if (wt.merged || !wt.pushed) continue
            if (service.landedInBase(wt.worktreePath, task.branch, wt.baseBranch)) current = current.withWorktree(wt.copy(merged = true))
        }
        return finishIfAllMerged(workspace, current)
    }

    /** The user says a Repo is merged (for a merge the check cannot see). */
    fun markMerged(workspace: Workspace, task: SwitchTask, repoId: String): SwitchTask {
        val wt = task.worktree(repoId) ?: return task
        return finishIfAllMerged(workspace, task.withWorktree(wt.copy(merged = true)))
    }

    private fun finishIfAllMerged(workspace: Workspace, task: SwitchTask): SwitchTask {
        if (task.worktrees.isEmpty() || !task.worktrees.all { it.merged }) return task
        for (wt in task.worktrees) {
            val repo = workspace.repo(wt.repoId) ?: continue
            service.removeWorktree(repo.path, wt.worktreePath)
        }
        service.removeReadOnlyCheckouts(task)
        return task.copy(status = TaskStatus.DONE, doneAt = System.currentTimeMillis())
    }
}

private fun SwitchTask.withWorktree(updated: switchyard.core.RepoWorktree): SwitchTask =
    copy(worktrees = worktrees.map { if (it.repoId == updated.repoId) updated else it })
