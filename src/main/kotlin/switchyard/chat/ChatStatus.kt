package switchyard.chat

import switchyard.core.TaskStatus

object ChatStatus {
    /** Chat state to Task status. READY means the agent finished and waits for the user, the same as the agentStop hook. */
    fun toTaskStatus(state: ChatState): TaskStatus? = when (state) {
        ChatState.STARTING, ChatState.WORKING -> TaskStatus.WORKING
        ChatState.WAITING, ChatState.READY -> TaskStatus.WAITING
        ChatState.ERROR -> TaskStatus.ERROR
        ChatState.STOPPED -> null
    }
}
