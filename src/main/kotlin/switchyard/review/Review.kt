package switchyard.review

import switchyard.core.SwitchTask
import switchyard.core.Workspace

/** A comment on one line of a Task's diff, written in the IDE's diff viewer. */
data class ReviewComment(
    val id: String,
    val taskId: String,
    val repoId: String,
    /** Path relative to the Repo root, with forward slashes. */
    val filePath: String,
    /** 1-based line in the NEW version of the file. */
    val line: Int,
    val text: String,
    val sent: Boolean = false,
)

/** An element picked in Design Mode, to be sent to the agent. */
data class PickedElement(
    val selector: String,
    val tag: String,
    val inShadowDom: Boolean,
    val text: String,
    val url: String,
    /** Angular component chain, innermost first, e.g. "_Badge <app-badge>". Empty in production builds. */
    val components: List<String> = emptyList(),
    val note: String = "",
)

/** Turns comments and picked elements into the text pasted into the Task's agent terminal. The user presses Enter. */
object ReviewFormatter {
    fun format(task: SwitchTask, workspace: Workspace?, comments: List<ReviewComment>): String {
        if (comments.isEmpty()) return ""
        val sb = StringBuilder()
        sb.append("Please address these review comments on ").append(task.branch).append(":\n")
        val byRepo = comments.groupBy { it.repoId }
        val multi = byRepo.size > 1
        for ((repoId, list) in byRepo) {
            val name = workspace?.repo(repoId)?.name ?: repoId
            for (c in list.sortedWith(compareBy({ it.filePath }, { it.line }))) {
                sb.append("- ")
                if (multi) sb.append(name).append(": ")
                sb.append(c.filePath).append(':').append(c.line).append(" - ").append(oneLine(c.text)).append('\n')
            }
        }
        return sb.toString().trimEnd()
    }

    fun format(pick: PickedElement): String {
        val sb = StringBuilder()
        sb.append("About this element on ").append(pick.url).append(":\n")
        sb.append("- selector: ").append(pick.selector).append('\n')
        sb.append("- tag: ").append(pick.tag)
        if (pick.inShadowDom) sb.append(" (inside a shadow root)")
        sb.append('\n')
        if (pick.components.isNotEmpty()) sb.append("- Angular components (inner to outer): ").append(pick.components.joinToString(" > ")).append('\n')
        if (pick.text.isNotBlank()) sb.append("- text: \"").append(oneLine(pick.text).take(120)).append("\"\n")
        if (pick.note.isNotBlank()) sb.append('\n').append(pick.note.trim())
        return sb.toString().trimEnd()
    }

    private fun oneLine(s: String): String = s.trim().replace(Regex("\\s*\\n\\s*"), " ")
}

/** Holds unsent comments per Task. Pure state, so the tray in the UI and the diff markers always agree. */
class ReviewStore {
    private val comments = ArrayList<ReviewComment>()
    private var counter = 0

    @Synchronized
    fun add(taskId: String, repoId: String, filePath: String, line: Int, text: String): ReviewComment {
        val c = ReviewComment("c${++counter}", taskId, repoId, filePath.replace('\\', '/'), line, text.trim())
        comments.add(c)
        return c
    }

    @Synchronized
    fun remove(id: String): Boolean = comments.removeIf { it.id == id }

    @Synchronized
    fun forTask(taskId: String): List<ReviewComment> = comments.filter { it.taskId == taskId }

    @Synchronized
    fun forFile(taskId: String, repoId: String, filePath: String): List<ReviewComment> =
        comments.filter { it.taskId == taskId && it.repoId == repoId && it.filePath == filePath.replace('\\', '/') }

    @Synchronized
    fun unsent(taskId: String): List<ReviewComment> = forTask(taskId).filter { !it.sent }

    @Synchronized
    fun markSent(ids: Collection<String>) {
        val set = ids.toSet()
        for (i in comments.indices) if (comments[i].id in set) comments[i] = comments[i].copy(sent = true)
    }

    @Synchronized
    fun clearTask(taskId: String) {
        comments.removeIf { it.taskId == taskId }
    }
}
