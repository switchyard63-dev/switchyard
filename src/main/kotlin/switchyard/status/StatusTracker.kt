package switchyard.status

import switchyard.core.SwitchTask
import switchyard.core.TaskStatus

/** Where a Task's current status comes from. Shown in the status bar ("hooks" or "polling"). */
enum class StatusSource { CHAT, HOOKS, POLLING }

/**
 * Keeps the live status of every Task. Hooks are the primary signal (ADR 0002). Until the first hook event of a session arrives,
 * and whenever hooks are off, the polling fallback is used: activity in the last [quietAfterMs] means Working, otherwise Idle.
 */
class StatusTracker(
    private val now: () -> Long = System::currentTimeMillis,
    private val quietAfterMs: Long = 15_000,
) {
    private class Runtime {
        var terminalOpen = false
        var hooksSeen = false
        var hookStatus: TaskStatus = TaskStatus.WAITING
        var lastActivityAt = 0L
        var sessionId: String? = null

        /** Set while the in-app chat (ACP) runs this Task. It knows exactly when the agent works or waits, so it wins. */
        var chatStatus: TaskStatus? = null
    }

    private val runtimes = HashMap<String, Runtime>()

    private fun rt(taskId: String) = runtimes.getOrPut(taskId) { Runtime() }

    /** A new Agent session's terminal was opened for this Task. Hook knowledge from an earlier session is forgotten. */
    @Synchronized
    fun terminalOpened(taskId: String) {
        val r = rt(taskId)
        r.terminalOpen = true
        r.hooksSeen = false
        r.hookStatus = TaskStatus.WAITING
        r.lastActivityAt = now()
    }

    @Synchronized
    fun terminalClosed(taskId: String) {
        rt(taskId).terminalOpen = false
    }

    /** The chat session's status, or null when no chat session is running. */
    @Synchronized
    fun chatStatus(taskId: String, status: TaskStatus?) {
        val r = rt(taskId)
        r.chatStatus = status
        r.lastActivityAt = now()
    }

    /** Something visible happened for this Task (terminal output or a git change), used by the polling fallback. */
    @Synchronized
    fun activity(taskId: String) {
        rt(taskId).lastActivityAt = now()
    }

    /** Applies a hook event. Returns the session id if the event carried one. */
    @Synchronized
    fun hookEvent(taskId: String, e: HookEvent): String? {
        val r = rt(taskId)
        r.hooksSeen = true
        HookStatusMapping.statusFor(e)?.let { r.hookStatus = it }
        e.sessionId?.let { r.sessionId = it }
        r.lastActivityAt = now()
        return e.sessionId
    }

    @Synchronized
    fun source(taskId: String): StatusSource = when {
        rt(taskId).chatStatus != null -> StatusSource.CHAT
        rt(taskId).hooksSeen -> StatusSource.HOOKS
        else -> StatusSource.POLLING
    }

    /** The status to show right now. A completed Task stays Done. */
    @Synchronized
    fun statusOf(task: SwitchTask): TaskStatus {
        if (task.status == TaskStatus.DONE) return TaskStatus.DONE
        val r = runtimes[task.id] ?: return TaskStatus.STOPPED
        r.chatStatus?.let { return it }
        if (!r.terminalOpen) return if (r.hookStatus == TaskStatus.ERROR && r.hooksSeen) TaskStatus.ERROR else TaskStatus.STOPPED
        if (r.hooksSeen) return r.hookStatus
        return if (now() - r.lastActivityAt <= quietAfterMs) TaskStatus.WORKING else TaskStatus.IDLE
    }

    @Synchronized
    fun sessionIdOf(taskId: String): String? = runtimes[taskId]?.sessionId
}
