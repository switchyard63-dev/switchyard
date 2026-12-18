package switchyard.status

import switchyard.core.Json
import switchyard.core.SwitchTask
import switchyard.core.TaskStatus
import switchyard.core.bool
import switchyard.core.str
import java.nio.file.Paths

/**
 * One event written by the hook script (see [HookScripts]).
 *
 * A file has a one-line JSON header (`event`, `task`, `pwd`), then optionally Copilot's own JSON payload on the next lines.
 * Keeping the payload separate means a payload we cannot parse still leaves us with a usable event.
 */
data class HookEvent(
    val event: String,
    /** Value of SWITCHYARD_TASK in the hook's environment, if it was inherited. */
    val taskId: String?,
    /** The hook process's working directory, used to find the Task when the environment was not inherited. */
    val pwd: String?,
    val payload: Map<String, Any?> = emptyMap(),
) {
    /** Copilot's `cwd` field if present, else the hook process's directory. */
    val cwd: String? get() = payload.str("cwd") ?: pwd
    val sessionId: String? get() = payload.str("sessionId") ?: payload.str("session_id")
}

object HookEventParser {
    fun parse(text: String): HookEvent? {
        val trimmed = text.trimStart('\uFEFF', ' ', '\r', '\n')
        if (trimmed.isEmpty()) return null
        val newline = trimmed.indexOf('\n')
        val header = Json.parseObjectOrNull(if (newline < 0) trimmed else trimmed.substring(0, newline)) ?: return null
        val event = header.str("event") ?: return null
        val payload = if (newline < 0) emptyMap() else Json.parseObjectOrNull(trimmed.substring(newline + 1).trim()) ?: emptyMap()
        return HookEvent(normalizeEventName(event), header.str("task")?.ifBlank { null }, header.str("pwd")?.ifBlank { null }, payload)
    }

    /** Copilot accepts camelCase and PascalCase; we store camelCase. */
    fun normalizeEventName(name: String): String = when (name) {
        "SessionStart" -> "sessionStart"
        "SessionEnd" -> "sessionEnd"
        "UserPromptSubmit", "UserPromptSubmitted" -> "userPromptSubmitted"
        "Stop" -> "agentStop"
        "Notification" -> "notification"
        "ErrorOccurred" -> "errorOccurred"
        "PermissionRequest" -> "permissionRequest"
        "PreToolUse" -> "preToolUse"
        "PostToolUse" -> "postToolUse"
        else -> name
    }
}

/** What a hook event means for a Task's status, or null if it does not change it. */
object HookStatusMapping {
    fun statusFor(e: HookEvent): TaskStatus? = when (e.event) {
        // A fresh session sits at the prompt waiting for the user's first message.
        "sessionStart" -> TaskStatus.WAITING
        "userPromptSubmitted", "preToolUse", "postToolUse" -> TaskStatus.WORKING
        "permissionRequest" -> TaskStatus.WAITING
        "agentStop" -> TaskStatus.WAITING
        "notification" -> when (e.payload.str("notification_type") ?: e.payload.str("notificationType")) {
            "permission_prompt", "elicitation_dialog", "agent_idle", "agent_completed" -> TaskStatus.WAITING
            else -> null
        }
        "sessionEnd" -> TaskStatus.STOPPED
        // A recoverable error is something Copilot handles itself, so only a non-recoverable one is shown.
        "errorOccurred" -> if (e.payload.bool("recoverable", true)) null else TaskStatus.ERROR
        else -> null
    }
}

object TaskMatcher {
    /** Finds the Task an event belongs to: by the inherited task id first, then by the working directory. */
    fun match(tasks: List<SwitchTask>, e: HookEvent): SwitchTask? {
        if (e.taskId != null) tasks.firstOrNull { it.id == e.taskId }?.let { return it }
        val cwd = e.cwd ?: return null
        val normalized = normalize(cwd)
        // The longest matching worktree path wins, so nested folders resolve to the right Task.
        return tasks
            .flatMap { t -> t.worktrees.map { t to normalize(it.worktreePath) } }
            .filter { (_, wt) -> normalized == wt || normalized.startsWith("$wt/") }
            .maxByOrNull { (_, wt) -> wt.length }
            ?.first
    }

    fun normalize(path: String): String {
        val p = try {
            Paths.get(path).toAbsolutePath().normalize().toString()
        } catch (e: java.nio.file.InvalidPathException) {
            path
        }
        return p.replace('\\', '/').trimEnd('/').lowercase()
    }
}
