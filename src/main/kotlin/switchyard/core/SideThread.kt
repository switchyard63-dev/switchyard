package switchyard.core

/**
 * A side thread is a short conversation about one message of the main chat, run by a separate read-only agent session so the main conversation
 * is not disturbed. That session knows nothing at first, so its first question carries the conversation up to the message that was branched from.
 */
object SideThread {
    /** One message of the main chat: [role] is "user" or "agent". */
    data class Turn(val id: String, val role: String, val text: String)

    private const val ANCHOR_MAX = 3000
    private const val TURN_MAX = 1200

    /** The first prompt of a thread: the rules, the conversation up to [anchorId] (newest turns kept when it is long), the anchor in full, then [question]. */
    fun firstPrompt(history: List<Turn>, anchorId: String, question: String, maxChars: Int = 9000): String {
        val at = history.indexOfFirst { it.id == anchorId }
        val upTo = if (at >= 0) history.subList(0, at + 1) else history
        val anchor = upTo.lastOrNull()
        val before = upTo.dropLast(1)
        val budget = maxChars - (anchor?.text?.take(ANCHOR_MAX)?.length ?: 0)
        var used = 0
        val kept = ArrayList<Turn>()
        for (t in before.asReversed()) {
            val cut = t.text.trim().take(TURN_MAX)
            if (cut.isBlank()) continue
            if (used + cut.length > budget) break
            used += cut.length
            kept.add(t.copy(text = cut))
        }
        kept.reverse()
        return buildString {
            append("You are answering side questions about a conversation between a user and a coding agent. This is a side thread: the main conversation carries on separately and does not see this thread unless the user adds it.\n")
            append("Answer briefly, from the conversation below and by reading files if you need to. Do NOT create, edit, delete or move files, and do NOT run commands that change anything. ")
            append("If the user wants something done, say they should ask for it in the main chat.\n\n")
            if (kept.isNotEmpty()) {
                append("The conversation so far, oldest first:\n")
                for (t in kept) append(if (t.role == "user") "[User] " else "[Agent] ").append(t.text).append("\n\n")
            }
            if (anchor != null) append("The message the user is asking about:\n").append(anchor.text.trim().take(ANCHOR_MAX)).append("\n\n")
            append("Question: ").append(question.trim())
        }
    }

    /** The text added to the main chat for the pinned answers of a thread: each question with its answer, shortened. */
    fun pinned(anchorText: String, qa: List<Pair<String, String>>, maxAnswer: Int = 1500): String = buildString {
        append("Context from a side thread about your earlier message \"").append(anchorText.trim().replace(Regex("\\s+"), " ").take(80)).append("\":\n")
        for ((q, a) in qa) append("Q: ").append(q.trim()).append("\nA: ").append(a.trim().take(maxAnswer)).append('\n')
    }
}
