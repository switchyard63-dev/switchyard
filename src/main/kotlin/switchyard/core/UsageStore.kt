package switchyard.core

import java.io.File

/**
 * Usage per Task, kept on disk so the project statistics survive an IDE restart. Each agent session of a Task has its own entry
 * (keyed by session), and a Task's usage is the sum of its sessions. Pure data plus one file, so it is tested without the IDE.
 */
class UsageStore(private val file: File) {
    private val sessions = LinkedHashMap<String, MutableMap<String, Map<String, Any?>>>() // task -> session -> totals
    private var lastWrite = 0L
    /** yyyy-MM-dd -> what the agents used that day, added up as each session's totals grow. */
    private val daily = java.util.TreeMap<String, MutableMap<String, Double>>()

    init {
        runCatching {
            Json.parseObjectOrNull(file.readText())?.obj("daily")?.forEach { (day, v) ->
                (v as? Map<*, *>)?.forEach { (k, n) -> (n as? Number)?.let { daily.getOrPut(day) { LinkedHashMap() }[k.toString()] = it.toDouble() } }
            }
        }
        runCatching {
            Json.parseObjectOrNull(file.readText())?.obj("tasks")?.forEach { (task, v) ->
                (v as? Map<*, *>)?.forEach { (sid, totals) ->
                    @Suppress("UNCHECKED_CAST")
                    (totals as? Map<String, Any?>)?.let { sessions.getOrPut(task) { LinkedHashMap() }[sid.toString()] = it }
                }
            }
        }
    }

    /**
     * Stores the latest totals of one agent session and adds what grew since the last call to [day]'s bucket.
     * A resumed session starts counting from zero again, so a drop in turns or working time starts a new segment instead of overwriting the old one.
     */
    @Synchronized
    fun record(taskId: String, sessionKey: String, totals: Map<String, Any?>, day: String = java.time.LocalDate.now().toString()) {
        val bySession = sessions.getOrPut(taskId) { LinkedHashMap() }
        val keys = bySession.keys.filter { it == sessionKey || it.startsWith("$sessionKey#") }
        var key = keys.lastOrNull() ?: sessionKey
        val prev = bySession[key]
        if (prev != null && (num(totals, "turns") < num(prev, "turns") || num(totals, "workingMs") < num(prev, "workingMs"))) {
            key = "$sessionKey#${keys.size}"
        }
        val before = bySession[key]
        val bucket = daily.getOrPut(day) { LinkedHashMap() }
        for (k in DAILY_KEYS) {
            if (totals[k] !is Number) continue
            val grew = num(totals, k) - (if (before != null) num(before, k) else 0.0)
            if (grew > 0) bucket[k] = (bucket[k] ?: 0.0) + grew
        }
        bySession[key] = totals
    }

    private fun num(m: Map<String, Any?>, k: String): Double = (m[k] as? Number)?.toDouble() ?: 0.0

    /** One map per day that had any activity, oldest first. */
    @Synchronized
    fun daily(): Map<String, Map<String, Any?>> = daily.mapValues { (_, v) -> v.toMap() }

    /** Writes the file when it has been at least [minGapMs] since the last write (or always with 0). */
    @Synchronized
    fun flush(now: Long = System.currentTimeMillis(), minGapMs: Long = 10_000) {
        if (now - lastWrite < minGapMs) return
        lastWrite = now
        runCatching { file.also { it.parentFile?.mkdirs() }.writeText(Json.write(linkedMapOf("version" to 2, "tasks" to sessions, "daily" to daily))) }
    }

    /** One summed map per Task: tokens, cost, working and waiting time, turns, tool calls, sub-agents, and the model of the latest session. */
    @Synchronized
    fun summed(): Map<String, Map<String, Any?>> = sessions.mapValues { (_, bySession) ->
        val out = linkedMapOf<String, Any?>()
        for (k in listOf("inputTokens", "outputTokens", "totalTokens", "workingMs", "waitingMs", "turns", "toolCalls", "subagents"))
            out[k] = bySession.values.sumOf { (it[k] as? Number)?.toLong() ?: 0L }
        val costs = bySession.values.mapNotNull { (it["cost"] as? Number)?.toDouble() }
        if (costs.isNotEmpty()) out["cost"] = costs.sum()
        bySession.values.lastOrNull { it["model"] != null }?.let { out["model"] = it["model"] }
        out["sessions"] = bySession.size
        out
    }

    companion object {
        private val DAILY_KEYS = listOf("inputTokens", "outputTokens", "totalTokens", "workingMs", "waitingMs", "turns", "toolCalls", "subagents", "cost")
    }

    @Synchronized
    fun forget(taskId: String) { sessions.remove(taskId) }
}
