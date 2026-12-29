package switchyard.core

import switchyard.git.ChangedFile
import switchyard.git.RepoStatus
import switchyard.review.ReviewComment
import switchyard.status.StatusSource

/** One request from the web UI: `{"id": 7, "type": "createTask", "payload": {...}}`. */
data class BridgeRequest(val id: Long, val type: String, val payload: Map<String, Any?>)

/**
 * The JSON messages between the Angular UI and the plugin (ADR 0001).
 * UI to plugin: requests. Plugin to UI: one response per request, plus pushed `state` events.
 */
object BridgeProtocol {
    fun parseRequest(text: String): BridgeRequest? {
        val root = Json.parseObjectOrNull(text) ?: return null
        val type = root.str("type") ?: return null
        return BridgeRequest(root.long("id", -1), type, root.obj("payload") ?: emptyMap())
    }

    fun ok(id: Long, result: Any? = null): String = Json.write(linkedMapOf("id" to id, "ok" to true, "result" to result))

    fun error(id: Long, message: String): String = Json.write(linkedMapOf("id" to id, "ok" to false, "error" to message))

    fun event(name: String, payload: Any?): String = Json.write(linkedMapOf("event" to name, "payload" to payload))
}

/** Per-Repo live numbers shown on a Task. */
data class RepoLive(val status: RepoStatus?, val error: String? = null)

/** Everything the UI needs to draw, built from the registry and live data. Pure, so it can be tested without an IDE. */
object UiState {
    fun build(
        registry: Registry,
        activeWorkspaceId: String?,
        statusOf: (SwitchTask) -> TaskStatus,
        sourceOf: (SwitchTask) -> StatusSource,
        liveOf: (SwitchTask, RepoWorktree) -> RepoLive,
        unsentComments: (SwitchTask) -> Int,
        hooks: Map<String, Any?>,
        ide: String,
        inTerminal: (SwitchTask) -> Boolean = { false },
        isRunning: (SwitchTask, String) -> Boolean = { _, _ -> false },
        runUrlOf: (SwitchTask, String) -> String? = { _, _ -> null },
        ghosts: () -> List<Map<String, Any?>> = { emptyList() },
    ): Map<String, Any?> = linkedMapOf(
        "ide" to ide,
        "ghosts" to ghosts(),
        "activeWorkspaceId" to (activeWorkspaceId?.takeIf { id -> registry.workspaces.any { it.id == id } } ?: registry.workspaces.firstOrNull()?.id),
        "workspaces" to registry.workspaces.map { w ->
            linkedMapOf(
                "id" to w.id,
                "name" to w.name,
                "repos" to w.repos.map { linkedMapOf("id" to it.id, "name" to it.name, "path" to it.path, "defaultBranch" to it.defaultBranch, "instructions" to it.instructions, "runCommand" to it.runCommand, "setupCommand" to it.setupCommand, "runUrl" to it.runUrl) },
            )
        },
        "tasks" to registry.tasks.map { t ->
            val ws = registry.workspace(t.workspaceId)
            val status = statusOf(t)
            linkedMapOf(
                "id" to t.id,
                "workspaceId" to t.workspaceId,
                "ticket" to t.ticket,
                "title" to t.title,
                "slug" to t.slug,
                "branch" to t.branch,
                "primaryRepoId" to t.primaryRepoId,
                "status" to status.name,
                "statusLabel" to status.label,
                "source" to sourceOf(t).name,
                "createdAt" to t.createdAt,
                "doneAt" to t.doneAt,
                "portOffset" to t.portOffset,
                "agent" to Agents.normalize(t.agent),
                "agentLabel" to Agents.label(t.agent),
                "inTerminal" to inTerminal(t),
                "ideDatabase" to t.ideDatabase,
                "databaseHint" to t.databaseHint,
                "designDir" to t.designDir,
                "readOnlyRepos" to t.readOnlySources(ws).map { linkedMapOf("repoId" to it.repo.id, "name" to it.repo.name, "path" to it.path, "branch" to it.branch) },
                "otherRepos" to (ws?.repos.orEmpty().filter { r -> t.worktree(r.id) == null && r.id !in t.readOnlyRepoIds }.map { linkedMapOf("repoId" to it.id, "name" to it.name, "path" to it.path) }),
                "unsentComments" to unsentComments(t),
                "repos" to t.worktrees.map { wt ->
                    val live = liveOf(t, wt)
                    linkedMapOf(
                        "repoId" to wt.repoId,
                        "name" to (ws?.repo(wt.repoId)?.name ?: wt.repoId),
                        "worktreePath" to wt.worktreePath,
                        "baseBranch" to wt.baseBranch,
                        "merged" to wt.merged,
                        "pushed" to wt.pushed,
                        "setupDone" to wt.setupDone,
                        "mrUrl" to wt.mrUrl,
                        "isPrimary" to (wt.repoId == t.primaryRepoId),
                        "running" to isRunning(t, wt.repoId),
                        "runUrl" to runUrlOf(t, wt.repoId),
                        "changed" to (live.status?.changedFiles ?: 0),
                        "ahead" to (live.status?.ahead ?: 0),
                        "uncommitted" to (live.status?.uncommitted ?: false),
                        "error" to live.error,
                    )
                },
            )
        },
        "hooks" to hooks,
    )

    fun changedFiles(files: List<ChangedFile>): List<Map<String, Any?>> = files.map {
        linkedMapOf("path" to it.path, "kind" to it.kind.toString(), "added" to it.added, "removed" to it.removed, "untracked" to it.untracked, "oldPath" to it.oldPath)
    }

    fun comments(list: List<ReviewComment>): List<Map<String, Any?>> = list.map {
        linkedMapOf("id" to it.id, "taskId" to it.taskId, "repoId" to it.repoId, "filePath" to it.filePath, "line" to it.line, "text" to it.text, "sent" to it.sent)
    }
}
