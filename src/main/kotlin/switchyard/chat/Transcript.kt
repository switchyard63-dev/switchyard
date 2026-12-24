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
    var startedAt: Long = 0
    var doneAt: Long? = null
    /** Sub-agents: a tool call that starts one (Claude's Task tool, or any call carrying a sub-agent type), and calls made inside one. */
    var subagent: Boolean = false
    var agentType: String = ""
    var desc: String = ""
    var parentId: String? = null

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
        "startedAt" to startedAt,
        "subagent" to subagent,
        "agentType" to agentType,
        "desc" to desc,
        "parentId" to parentId,
        "doneAt" to doneAt,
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

    private var stateField: ChatState = ChatState.STOPPED

    /** Changing the state also keeps the timing statistics: turns, time spent waiting for the user, usage samples. */
    var state: ChatState
        @Synchronized get() = stateField
        @Synchronized set(v) { val old = stateField; stateField = v; trackState(old, v) }

    // Statistics for the Stats tab. Kept only for this agent session.
    private class Turn(val n: Int, val startedAt: Long, val tokIn: Long, val tokOut: Long, val tokTotal: Long, val tools: Int) {
        var waitedMs = 0L
        var waitStart = 0L
    }
    private var turn: Turn? = null
    private var turnCount = 0
    private var toolCount = 0
    private var subagentCount = 0
    private val doneTurns = ArrayList<Map<String, Any?>>()
    private val samples = ArrayList<List<Any?>>()

    private fun trackState(old: ChatState, new: ChatState) {
        val now = clock()
        val busy = { s: ChatState -> s == ChatState.WORKING || s == ChatState.WAITING }
        if (!busy(old) && new == ChatState.WORKING) turn = Turn(++turnCount, now, tokIn, tokOut, tokTotal, toolCount)
        val t = turn ?: return
        if (new == ChatState.WAITING && old != ChatState.WAITING) t.waitStart = now
        if (old == ChatState.WAITING && new != ChatState.WAITING && t.waitStart > 0) { t.waitedMs += now - t.waitStart; t.waitStart = 0 }
        if (busy(old) && !busy(new)) {
            doneTurns += linkedMapOf("n" to t.n, "startedAt" to t.startedAt, "endedAt" to now, "waitedMs" to t.waitedMs,
                "inputTokens" to tokIn - t.tokIn, "outputTokens" to tokOut - t.tokOut, "totalTokens" to tokTotal - t.tokTotal,
                "tools" to toolCount - t.tools, "ctxUsed" to ctxUsed)
            if (doneTurns.size > 200) doneTurns.removeAt(0)
            turn = null
            sample(now)
        }
    }

    /** Remembers how big the context and the token total were at [now], thinned out so a long session stays small. */
    private fun sample(now: Long) {
        samples += listOf(now, ctxUsed, tokTotal, cost)
        if (samples.size > 400) { var i = 1; while (i < samples.size) { samples.removeAt(i); i++ } }
    }

    /** Running totals for the project statistics page, kept per agent session and added up across sessions by [switchyard.core.UsageStore]. */
    @Synchronized
    fun totals(): Map<String, Any?> {
        val t = turn
        val now = clock()
        val work = doneTurns.sumOf { maxOf(0L, ((it["endedAt"] as Long) - (it["startedAt"] as Long)) - (it["waitedMs"] as Long)) } +
            (t?.let { maxOf(0L, now - it.startedAt - it.waitedMs - (if (it.waitStart > 0) now - it.waitStart else 0L)) } ?: 0L)
        val wait = doneTurns.sumOf { it["waitedMs"] as Long } + (t?.let { it.waitedMs + (if (it.waitStart > 0) now - it.waitStart else 0L) } ?: 0L)
        val m = linkedMapOf<String, Any?>("inputTokens" to tokIn, "outputTokens" to tokOut, "totalTokens" to tokTotal,
            "workingMs" to work, "waitingMs" to wait, "turns" to turnCount, "toolCalls" to toolCount, "subagents" to subagentCount)
        cost?.let { m["cost"] = it }
        model?.let { m["model"] = it }
        ctxUsed?.let { m["contextUsed"] = it }
        return m
    }

    private fun statsMap(): Map<String, Any?> {
        val t = turn
        val now = clock()
        return linkedMapOf(
            "turns" to doneTurns.toList(),
            "current" to t?.let { linkedMapOf("n" to it.n, "startedAt" to it.startedAt, "waitedMs" to it.waitedMs + (if (it.waitStart > 0) now - it.waitStart else 0L)) },
            "samples" to samples.toList(),
            "toolCalls" to toolCount,
            "subagents" to subagentCount,
        )
    }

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

    // Model and token usage. Only what the agent reports is kept; anything it never sends stays out of the UI.
    private var model: String? = null
    private var modelId: String? = null
    private var effortValue: String? = null
    private var effortOptions: List<Map<String, Any?>> = emptyList()
    /** The config option that holds the effort / thinking level (category "thought_level"), when the agent offers one. */
    @get:Synchronized
    var effortConfigId: String? = null
        private set
    private var modelOptions: List<Map<String, Any?>> = emptyList()
    /** Set when the agent lists its models as a config option instead of `models`; switching then goes through `session/set_config_option`. */
    @get:Synchronized
    var modelConfigId: String? = null
        private set
    private var ctxUsed: Long? = null
    private var ctxSize: Long? = null
    private var tokIn = 0L
    private var tokOut = 0L
    private var tokTotal = 0L
    private var cost: Double? = null
    private var costCurrency: String? = null

    private fun Map<String, Any?>.num(key: String): Long? = (this[key] as? Number)?.toLong()

    /** Reads the model name from a `session/new` or `session/load` result (`models`, or a `configOptions` entry of category "model"). */
    @Synchronized
    fun applySessionInfo(res: Map<String, Any?>) {
        res.obj("models")?.let { models ->
            val cur = models.str("currentModelId")
            val opts = models.list("availableModels").mapNotNull { m ->
                val mm = m as? Map<*, *> ?: return@mapNotNull null
                val id = (mm["modelId"] ?: mm["id"])?.toString() ?: return@mapNotNull null
                linkedMapOf<String, Any?>("id" to id, "name" to (mm["name"]?.toString() ?: id), "description" to mm["description"]?.toString())
            }
            if (opts.isNotEmpty()) { modelOptions = opts; modelConfigId = null }
            cur?.let { modelId = it }
            (opts.firstOrNull { it["id"] == cur }?.get("name")?.toString() ?: cur)?.let { model = it }
        }
        for (o in res.list("configOptions")) {
            val m = o as? Map<*, *> ?: continue
            if (m["category"] == "thought_level" || m["id"] == "effort" || m["id"] == "thought_level" || m["id"] == "reasoning_effort") {
                val opts = flattenOptions(m)
                if (opts.isNotEmpty()) { effortOptions = opts; effortConfigId = m["id"]?.toString() }
                (m["currentValue"] as? Any)?.toString()?.let { effortValue = it }
                continue
            }
            if (m["category"] != "model" && m["id"] != "model") continue
            val cur = m["currentValue"]?.toString()
            val opts = (m["options"] as? List<*>).orEmpty().flatMap { opt ->
                val om = opt as? Map<*, *> ?: return@flatMap emptyList()
                (om["options"] as? List<*>)?.mapNotNull { it as? Map<*, *> } ?: listOf(om) // a group holds its own list
            }.mapNotNull { om ->
                val id = om["value"]?.toString() ?: return@mapNotNull null
                linkedMapOf<String, Any?>("id" to id, "name" to (om["name"]?.toString() ?: id), "description" to om["description"]?.toString())
            }
            if (opts.isNotEmpty() && modelOptions.isEmpty()) { modelOptions = opts; modelConfigId = m["id"]?.toString() }
            cur?.let { modelId = it }
            (opts.firstOrNull { it["id"] == cur }?.get("name")?.toString() ?: cur)?.let { model = it }
        }
    }

    private fun flattenOptions(m: Map<*, *>): List<Map<String, Any?>> =
        (m["options"] as? List<*>).orEmpty().flatMap { opt ->
            val om = opt as? Map<*, *> ?: return@flatMap emptyList()
            (om["options"] as? List<*>)?.mapNotNull { it as? Map<*, *> } ?: listOf(om)
        }.mapNotNull { om ->
            val id = om["value"]?.toString() ?: return@mapNotNull null
            linkedMapOf<String, Any?>("id" to id, "name" to (om["name"]?.toString() ?: id), "description" to om["description"]?.toString())
        }

    @Synchronized
    fun effortChanged(value: String) { effortValue = value }

    /** Records a successful switch so the UI updates before the agent says anything else. */
    @Synchronized
    fun modelChanged(id: String) {
        modelId = id
        model = modelOptions.firstOrNull { it["id"] == id }?.get("name")?.toString() ?: id
        ctxUsed = null // the old figure belonged to the previous model's window
    }

    /** Adds one finished turn's token counts (the `usage` block of a `session/prompt` result) to the session totals. */
    @Synchronized
    fun addTurnUsage(u: Map<String, Any?>?) {
        if (u == null) return
        tokIn += u.num("inputTokens") ?: 0
        tokOut += u.num("outputTokens") ?: 0
        tokTotal += u.num("totalTokens") ?: ((u.num("inputTokens") ?: 0) + (u.num("outputTokens") ?: 0))
    }

    private fun usageMap(): Map<String, Any?> {
        val m = linkedMapOf<String, Any?>()
        model?.let { m["model"] = it }
        modelId?.let { m["modelId"] = it }
        if (modelOptions.isNotEmpty()) m["models"] = modelOptions
        if (effortOptions.isNotEmpty()) { m["efforts"] = effortOptions; effortValue?.let { m["effortId"] = it } }
        ctxUsed?.let { m["contextUsed"] = it }
        ctxSize?.let { m["contextSize"] = it }
        if (tokTotal > 0) { m["inputTokens"] = tokIn; m["outputTokens"] = tokOut; m["totalTokens"] = tokTotal }
        cost?.let { m["cost"] = it; m["currency"] = costCurrency }
        return m
    }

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
            "plan" -> { planFromAgent = true; plan(update) }
            "usage_update" -> {
                update.num("used")?.let { ctxUsed = it }
                update.num("size")?.let { ctxSize = it }
                update.obj("cost")?.let { c -> (c["amount"] as? Number)?.let { cost = it.toDouble(); costCurrency = c.str("currency") } }
                val t = clock()
                if (samples.isEmpty() || t - (samples.last()[0] as Long) >= 3_000) sample(t)
            }
            "config_option_update" -> applySessionInfo(update)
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
        val item = find(id) ?: ChatItem(id, ItemKind.TOOL).also { it.startedAt = clock(); toolCount++; items.add(it) } // an update for an unseen call still shows
        u.str("title")?.let { item.title = it }
        u.str("kind")?.let { item.toolKind = it }
        if (item.title.isBlank()) u.obj("rawInput")?.let { raw ->
            // Some agents send no title: describe the call from its input.
            listOf("command", "file_path", "path", "pattern", "description", "url", "query").firstNotNullOfOrNull { raw.str(it)?.takeIf { v -> v.isNotBlank() } }
                ?.let { item.title = it.lineSequence().first().take(120) }
        }
        noteSubagent(item, u)
        noteTaskTool(id, u)
        u.str("status")?.let { item.status = it; if ((it == "completed" || it == "failed") && item.doneAt == null) item.doneAt = clock() }
        val locs = u.list("locations").mapNotNull { (it as? Map<*, *>)?.get("path")?.toString() }
        if (locs.isNotEmpty()) item.locations = locs
        if (u.containsKey("content")) applyContent(item, u.list("content"))
    }


    private var planFromAgent = false
    private val toolNames = HashMap<String, String>()
    private val seenCreates = HashSet<String>()
    private val taskList = ArrayList<Pair<String, String>>() // id to subject, in creation order
    private val taskStatus = HashMap<String, String>()

    /**
     * Some agents keep their to-do list with tools (Claude's TaskCreate/TaskUpdate, or TodoWrite) and never send an ACP `plan`
     * update. Rebuild the plan from those calls so Progress still works. A real `plan` update always wins.
     */
    private fun noteTaskTool(callId: String, u: Map<String, Any?>) {
        u.obj("_meta")?.obj("claudeCode")?.str("toolName")?.let { toolNames[callId] = it }
        val name = toolNames[callId] ?: return
        val raw = u.obj("rawInput") ?: return
        when (name) {
            "TodoWrite" -> {
                val todos = raw.list("todos").mapNotNull { it as? Map<*, *> }
                if (todos.isEmpty()) return
                taskList.clear(); taskStatus.clear()
                todos.forEachIndexed { i, m ->
                    val id = (i + 1).toString()
                    taskList.add(id to (m["content"]?.toString() ?: ""))
                    taskStatus[id] = m["status"]?.toString() ?: "pending"
                }
            }
            "TaskCreate" -> {
                val subject = raw.str("subject")?.takeIf { it.isNotBlank() } ?: return
                if (!seenCreates.add(callId)) return
                val id = (taskList.size + 1).toString()
                taskList.add(id to subject); taskStatus[id] = "pending"
            }
            "TaskUpdate" -> {
                val id = raw["taskId"]?.toString() ?: return
                val i = taskList.indexOfFirst { it.first == id }
                if (i < 0) return
                raw.str("subject")?.takeIf { it.isNotBlank() }?.let { taskList[i] = id to it }
                when (val st = raw.str("status")) {
                    null -> {}
                    "deleted" -> taskStatus[id] = "deleted"
                    else -> taskStatus[id] = st
                }
            }
            else -> return
        }
        if (planFromAgent) return
        val shown = taskList.filter { taskStatus[it.first] != "deleted" }
        if (shown.isEmpty()) return
        plan(linkedMapOf("entries" to shown.map { linkedMapOf("content" to it.second, "status" to (taskStatus[it.first] ?: "pending")) }))
    }

    /**
     * Spots sub-agents from what the agent sends: Claude's adapter names the tool (`_meta.claudeCode.toolName`, "Task" or "Agent") and
     * tags calls made inside one with `parentToolUseId`; other agents may only give a sub-agent type in the tool input.
     */
    private fun noteSubagent(item: ChatItem, u: Map<String, Any?>) {
        val meta = u.obj("_meta")?.obj("claudeCode")
        meta?.str("parentToolUseId")?.takeIf { it.isNotBlank() }?.let { item.parentId = it }
        val toolName = meta?.str("toolName")
        val raw = u.obj("rawInput")
        val type = raw?.str("subagent_type") ?: raw?.str("agent_type") ?: raw?.str("agentType")
        if (toolName == "Task" || toolName == "Agent" || type != null) {
            if (!item.subagent) subagentCount++
            item.subagent = true
            type?.let { item.agentType = it }
            raw?.str("description")?.let { item.desc = it }
            raw?.str("prompt")?.let { item.text = it.take(4000) }
        }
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
        "usage" to usageMap(),
        "stats" to statsMap(),
    )

    @Synchronized
    fun itemCount(): Int = items.size

    /** The user and agent messages in order, for a side thread to start from. */
    @Synchronized
    fun conversation(): List<switchyard.core.SideThread.Turn> =
        items.filter { (it.kind == ItemKind.USER || it.kind == ItemKind.AGENT) && it.text.isNotBlank() }
            .map { switchyard.core.SideThread.Turn(it.id, if (it.kind == ItemKind.USER) "user" else "agent", it.text) }

    /** Just the messages and notices of this transcript, for a side thread's own small view. */
    @Synchronized
    fun messages(): Map<String, Any?> = linkedMapOf(
        "state" to state.name,
        "error" to error,
        "items" to items.filter { it.kind == ItemKind.USER || it.kind == ItemKind.AGENT || it.kind == ItemKind.NOTICE }
            .map { linkedMapOf("id" to it.id, "kind" to it.kind.name.lowercase(), "text" to it.text) },
    )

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
        return linkedMapOf("path" to path, "added" to (endNew - start), "removed" to (endOld - start), "isNew" to (oldText == null), "line" to start + 1, "lines" to shown)
    }

    private fun line(t: String, text: String): Map<String, Any?> = linkedMapOf("t" to t, "text" to text)

    private const val MAX_LINES = 60
}
