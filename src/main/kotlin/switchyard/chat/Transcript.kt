package switchyard.chat

import switchyard.core.list
import switchyard.core.obj
import switchyard.core.str

enum class ChatState { STOPPED, STARTING, READY, WORKING, WAITING, ERROR }

enum class ItemKind { USER, AGENT, THOUGHT, TOOL, PLAN, NOTICE }

class PendingPermission(val requestId: Any?, val options: List<Map<String, Any?>>)

/** One row in the chat: a message, a tool call, a plan or a notice. */
class ChatItem(val id: String, val kind: ItemKind) {
    var text: String = ""
    var messageId: String? = null

    // Tool calls
    var title: String = ""
    var toolKind: String = "other"
    var status: String = "pending"
    var output: String = ""
    var diffs: List<Map<String, Any?>> = emptyList()
    var locations: List<String> = emptyList()
    var permission: PendingPermission? = null

    // Plans: [{content, status}]
    var entries: List<Map<String, Any?>> = emptyList()

    fun toMap(): Map<String, Any?> = linkedMapOf(
        "id" to id,
        "kind" to kind.name.lowercase(),
        "text" to text,
        "title" to title,
        "toolKind" to toolKind,
        "status" to status,
        "output" to output,
        "diffs" to diffs,
        "locations" to locations,
        "entries" to entries,
        "permission" to permission?.let { p -> linkedMapOf("requestId" to p.requestId, "options" to p.options) },
    )
}

/**
 * The conversation with the agent, built from ACP `session/update` notifications. Pure data, so it is tested without
 * an IDE or a Copilot process.
 */
class Transcript {
    private val items = ArrayList<ChatItem>()
    private var counter = 0
    private var planSeenAt = 0L

    /** Overridable so tests control time. */
    var clock: () -> Long = { System.currentTimeMillis() }

    @get:Synchronized
    @set:Synchronized
    var state: ChatState = ChatState.STOPPED

    @get:Synchronized
    @set:Synchronized
    var sessionId: String? = null

    @get:Synchronized
    @set:Synchronized
    var turnStartedAt: Long = 0

    @get:Synchronized
    @set:Synchronized
    var error: String? = null

    /** Slash commands the agent offers, from `available_commands_update`: {name (no slash), description, hint}. */
    @get:Synchronized
    @set:Synchronized
    var commands: List<Map<String, Any?>> = emptyList()

    private fun nextId() = "i" + (++counter)

    @Synchronized
    fun clear() {
        items.clear()
    }

    @Synchronized
    fun userPrompt(text: String) {
        items.add(ChatItem(nextId(), ItemKind.USER).also { it.text = text })
    }

    @Synchronized
    fun notice(text: String) {
        items.add(ChatItem(nextId(), ItemKind.NOTICE).also { it.text = text })
    }

    /** Applies the `update` object of a `session/update` notification. Unknown kinds are ignored on purpose. */
    @Synchronized
    fun apply(update: Map<String, Any?>) {
        when (update.str("sessionUpdate")) {
            "agent_message_chunk" -> chunk(ItemKind.AGENT, update)
            "agent_thought_chunk" -> chunk(ItemKind.THOUGHT, update)
            "user_message_chunk" -> chunk(ItemKind.USER, update)
            "tool_call", "tool_call_update" -> toolCall(update)
            "plan" -> plan(update)
            "available_commands_update" -> commands = update.list("availableCommands").mapNotNull { c ->
                val m = c as? Map<*, *> ?: return@mapNotNull null
                val name = m["name"]?.toString()?.trimStart('/')?.takeIf { it.isNotBlank() } ?: return@mapNotNull null
                linkedMapOf<String, Any?>("name" to name, "description" to (m["description"]?.toString() ?: ""),
                    "hint" to ((m["input"] as? Map<*, *>)?.get("hint")?.toString() ?: ""))
            }
        }
    }

    private fun chunk(kind: ItemKind, update: Map<String, Any?>) {
        val content = update.obj("content") ?: return
        if (content.str("type") != "text") return
        val text = content.str("text") ?: return
        val messageId = update.str("messageId")
        val last = items.lastOrNull()
        val sameMessage = last != null && last.kind == kind && (messageId == null || last.messageId == null || last.messageId == messageId)
        if (sameMessage) {
            last!!.text += text
            if (last.messageId == null) last.messageId = messageId
        } else {
            items.add(ChatItem(nextId(), kind).also { it.text = text; it.messageId = messageId })
        }
    }

    private fun find(toolCallId: String): ChatItem? = items.firstOrNull { it.kind == ItemKind.TOOL && it.id == toolCallId }

    private fun toolCall(u: Map<String, Any?>) {
        val id = u.str("toolCallId") ?: return
        val item = find(id) ?: ChatItem(id, ItemKind.TOOL).also { items.add(it) } // an update for an unseen call still shows
        u.str("title")?.let { item.title = it }
        u.str("kind")?.let { item.toolKind = it }
        if (item.title.isBlank()) u.obj("rawInput")?.let { raw ->
            // Some agents send no title: describe the call from its input.
            listOf("command", "file_path", "path", "pattern", "description", "url", "query").firstNotNullOfOrNull { raw.str(it)?.takeIf { v -> v.isNotBlank() } }
                ?.let { item.title = it.lineSequence().first().take(120) }
        }
        u.str("status")?.let { item.status = it }
        val locs = u.list("locations").mapNotNull { (it as? Map<*, *>)?.get("path")?.toString() }
        if (locs.isNotEmpty()) item.locations = locs
        if (u.containsKey("content")) applyContent(item, u.list("content"))
    }

    private fun applyContent(item: ChatItem, content: List<Any?>) {
        val text = StringBuilder()
        val diffs = ArrayList<Map<String, Any?>>()
        for (c in content) {
            val m = (c as? Map<*, *>)?.let { @Suppress("UNCHECKED_CAST") (it as Map<String, Any?>) } ?: continue
            when (m.str("type")) {
                "content" -> m.obj("content")?.takeIf { it.str("type") == "text" }?.str("text")?.let { text.append(it).append('\n') }
                "diff" -> diffs.add(DiffLines.summarize(m.str("path") ?: "", m.str("oldText"), m.str("newText") ?: ""))
            }
        }
        item.output = text.toString().trimEnd().let { if (it.length > MAX_OUTPUT) it.take(MAX_OUTPUT) + "\n…" else it }
        item.diffs = diffs
    }

    /**
     * The agent's plan. Each step also records when it started and finished (epoch ms) so the UI can show progress and a
     * rough time remaining. Timestamps carry over while a step keeps its position and wording.
     */
    private fun plan(u: Map<String, Any?>) {
        val now = clock()
        val existing = items.firstOrNull { it.kind == ItemKind.PLAN }
        val old = existing?.entries ?: emptyList()
        if (existing == null) planSeenAt = now
        val entries = ArrayList<Map<String, Any?>>()
        u.list("entries").forEachIndexed { i, e ->
            val m = e as? Map<*, *> ?: return@forEachIndexed
            val content = m["content"]?.toString() ?: ""
            val status = m["status"]?.toString() ?: "pending"
            val prev = old.getOrNull(i)?.takeIf { it["content"] == content }
            var started = (prev?.get("startedAt") as? Number)?.toLong()
            var done = (prev?.get("doneAt") as? Number)?.toLong()
            if (status == "in_progress" && started == null) started = now
            if (status == "completed") {
                if (done == null) done = now
                // A step that jumped straight to completed began when the one before it ended (or when the plan appeared).
                if (started == null) started = if (i == 0) planSeenAt else (entries.getOrNull(i - 1)?.get("doneAt") as? Long)
            }
            entries.add(linkedMapOf("content" to content, "status" to status, "startedAt" to started, "doneAt" to done))
        }
        if (existing != null) existing.entries = entries else items.add(ChatItem(nextId(), ItemKind.PLAN).also { it.entries = entries })
    }

    /** The agent asked the user to approve a tool call. Attaches the choice to the tool's row (creating it if needed). */
    @Synchronized
    fun permissionRequested(requestId: Any?, toolCall: Map<String, Any?>, options: List<Map<String, Any?>>) {
        val id = toolCall.str("toolCallId") ?: ("perm-" + nextId())
        toolCall(toolCall + ("toolCallId" to id))
        find(id)!!.permission = PendingPermission(requestId, options)
    }

    /** Clears the pending choice for [requestId]. Returns true if there was one. */
    @Synchronized
    fun permissionResolved(requestId: Any?): Boolean {
        val item = items.firstOrNull { it.permission?.requestId == requestId } ?: return false
        item.permission = null
        return true
    }

    @Synchronized
    fun pendingPermissionIds(): List<Any?> = items.mapNotNull { it.permission?.requestId }

    @Synchronized
    fun snapshot(): Map<String, Any?> = linkedMapOf(
        "state" to state.name,
        "sessionId" to sessionId,
        "turnStartedAt" to turnStartedAt,
        "error" to error,
        "items" to items.map { it.toMap() },
        "commands" to commands,
    )

    @Synchronized
    fun itemCount(): Int = items.size

    companion object {
        const val MAX_OUTPUT = 6000
    }
}

/** A small, readable diff: the changed lines with up to two lines of context, so a tool card stays short. */
object DiffLines {
    fun summarize(path: String, oldText: String?, newText: String): Map<String, Any?> {
        val old = if (oldText == null) emptyList() else oldText.split("\n")
        val new = newText.split("\n")
        var start = 0
        while (start < old.size && start < new.size && old[start] == new[start]) start++
        var endOld = old.size
        var endNew = new.size
        while (endOld > start && endNew > start && old[endOld - 1] == new[endNew - 1]) {
            endOld--
            endNew--
        }
        val lines = ArrayList<Map<String, Any?>>()
        for (i in maxOf(0, start - 2) until start) lines.add(line(" ", old[i]))
        for (i in start until endOld) lines.add(line("-", old[i]))
        for (i in start until endNew) lines.add(line("+", new[i]))
        for (i in endNew until minOf(new.size, endNew + 2)) lines.add(line(" ", new[i]))
        val shown = if (lines.size > MAX_LINES) lines.take(MAX_LINES) + line(" ", "…") else lines
        return linkedMapOf("path" to path, "added" to (endNew - start), "removed" to (endOld - start), "isNew" to (oldText == null), "lines" to shown)
    }

    private fun line(t: String, text: String): Map<String, Any?> = linkedMapOf("t" to t, "text" to text)

    private const val MAX_LINES = 60
}
