package switchyard.ide

import com.intellij.openapi.diagnostic.logger
import switchyard.chat.AcpSession
import switchyard.chat.ChatState
import switchyard.chat.ChatStatus
import switchyard.chat.ImagePart
import switchyard.core.Agents
import switchyard.core.Naming
import switchyard.core.SwitchTask
import switchyard.core.Workspace
import java.io.File
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CopyOnWriteArrayList

/**
 * The in-app chat: one `copilot --acp --stdio` process per running Task, talked to with the Agent Client Protocol.
 * Lives for the whole IDE session, not for one tool window, so a Task keeps running when its window closes.
 */
class ChatService(private val app: SwitchyardApp) {
    private val log = logger<ChatService>()

    private class Live(val process: Process, val session: AcpSession, val stderr: StringBuilder, @Volatile var pendingContext: String = "")

    private val live = ConcurrentHashMap<String, Live>()
    private val listeners = CopyOnWriteArrayList<(String) -> Unit>()

    fun addListener(l: (taskId: String) -> Unit): () -> Unit {
        listeners.add(l)
        return { listeners.remove(l) }
    }

    fun isRunning(taskId: String): Boolean = live[taskId]?.session?.transcript?.state?.let { it != ChatState.STOPPED && it != ChatState.ERROR } == true

    fun state(taskId: String): ChatState? = live[taskId]?.session?.transcript?.state

    fun snapshot(taskId: String): Map<String, Any?> =
        live[taskId]?.session?.transcript?.snapshot() ?: linkedMapOf("state" to ChatState.STOPPED.name, "sessionId" to null, "turnStartedAt" to 0, "error" to null, "items" to emptyList<Any?>())

    /** Starts the agent for [task] unless it already runs. [fresh] ignores the saved session and starts a new one. */
    @Synchronized
    fun ensure(task: SwitchTask, workspace: Workspace?, copilotExe: String, claudeAcp: String, fresh: Boolean, ideMcpUrl: String = "") {
        if (isRunning(task.id) && !fresh) return
        stop(task.id)
        val primary = task.primaryWorktree ?: error("This Task has no primary worktree.")
        val readOnly = task.readOnlyRepoIds.mapNotNull { id -> workspace?.repo(id) }
        val designDir = task.designDir.takeIf { it.isNotBlank() && java.io.File(it).isDirectory }
        val extraDirs = task.worktrees.filter { it.repoId != task.primaryRepoId }.map { it.worktreePath } + readOnly.map { it.path } +
            listOfNotNull(designDir) + attachmentsDir(task.id).path
        val windows = System.getProperty("os.name").lowercase().contains("win")
        val pb = ProcessBuilder(Agents.acpCommand(task.agent, copilotExe, claudeAcp, extraDirs, windows)).directory(File(primary.worktreePath))
        pb.environment().putAll(Naming.taskEnvironment(task, workspace))
        val process = try {
            pb.start()
        } catch (e: java.io.IOException) {
            error("Could not start ${Agents.label(task.agent)} (${pb.command().first()}). Check its command in Settings. (${e.message})")
        }
        val stderr = StringBuilder()
        Thread({
            process.errorStream.bufferedReader().useLines { lines -> lines.forEach { synchronized(stderr) { if (stderr.length < 4000) stderr.append(it).append('\n') } } }
        }, "switchyard-acp-stderr").apply { isDaemon = true }.start()

        val session = AcpSession(process.inputStream, process.outputStream, onChange = { changed(task.id) }, readOnlyRoots = readOnly.map { it.path })
        val live1 = Live(process, session, stderr)
        val resume = if (fresh) null else task.agentSessionId
        // Every new agent process hears about all repos in its first message, also when it resumes an earlier session.
        val names = workspace?.repos?.associate { it.id to it.name } ?: emptyMap()
        live1.pendingContext = Agents.contextMessage(task.branch, task.worktrees.map { Triple(names[it.repoId] ?: it.repoId, it.worktreePath, it.repoId == task.primaryRepoId) }, readOnly.map { it.name to it.path }, if (task.ideDatabase && ideMcpUrl.isNotBlank()) task.databaseHint else null,
            designDir?.let { it to designFiles(it) },
            (task.worktrees.mapNotNull { wt -> workspace?.repo(wt.repoId) } + readOnly).filter { it.instructions.isNotBlank() }.map { it.name to it.instructions })
        live[task.id] = live1
        process.onExit().thenAccept { p -> exited(task.id, session, p.exitValue()) }
        session.start(primary.worktreePath, resume, extraDirs = if (Agents.normalize(task.agent) == Agents.CLAUDE) extraDirs else emptyList(),
            mcpServers = if (task.ideDatabase && ideMcpUrl.isNotBlank()) listOf(linkedMapOf<String, Any?>("type" to "http", "name" to "webstorm", "url" to ideMcpUrl.trim(), "headers" to emptyList<Any?>())) else emptyList()) { id ->
            if (task.ideDatabase && ideMcpUrl.isBlank()) session.transcript.notice("Database tools are on for this task, but no WebStorm MCP server URL is set. Add it in Settings.")
            app.registry().task(task.id)?.takeIf { it.agentSessionId != id }?.let { app.replaceTask(it.copy(agentSessionId = id)) }
        }
        changed(task.id)
    }

    private fun exited(taskId: String, session: AcpSession, code: Int) {
        val l = live[taskId]
        if (l?.session !== session) return // replaced by a newer session
        val t = session.transcript
        if (t.state != ChatState.STOPPED || code != 0) {
            val tail = synchronized(l.stderr) { l.stderr.toString().trim().takeLast(600) }
            if (t.state != ChatState.STOPPED) {
                t.error = "Copilot exited (code $code)." + if (tail.isNotEmpty()) "\n$tail" else ""
                t.notice(t.error!!)
                t.state = ChatState.ERROR
            }
        }
        changed(taskId)
    }

    class Attachment(val name: String, val mime: String, val base64: String)

    /** Where dropped or pasted images are kept so the agent can open them by path. */
    fun attachmentsDir(taskId: String): java.io.File =
        java.io.File(System.getProperty("user.home"), ".switchyard/attachments/$taskId").also { it.mkdirs() }

    private val IMAGE_EXT = setOf("png", "jpg", "jpeg", "gif", "webp", "svg", "bmp", "pdf", "fig", "sketch")

    /** Up to [limit] design file names (relative paths) under [dir], two levels deep. */
    private fun designFiles(dir: String, limit: Int = 40): List<String> {
        val root = java.io.File(dir).takeIf { it.isDirectory } ?: return emptyList()
        return root.walkTopDown().maxDepth(2).filter { it.isFile && it.extension.lowercase() in IMAGE_EXT }
            .map { it.relativeTo(root).path.replace('\\', '/') }.sorted().take(limit).toList()
    }

    fun send(taskId: String, text: String, attachments: List<Attachment> = emptyList()): String? {
        val l = live[taskId] ?: return "The agent is not running for this Task."
        val prefix = l.pendingContext
        val saved = ArrayList<Pair<String, java.io.File>>()
        val parts = ArrayList<ImagePart>()
        if (attachments.size > 6) return "Attach at most 6 images at a time."
        for (a in attachments) {
            val bytes = try { java.util.Base64.getDecoder().decode(a.base64) } catch (e: IllegalArgumentException) { return "${a.name} is not a valid image." }
            if (bytes.size > 8 * 1024 * 1024) return "${a.name} is larger than 8 MB."
            val safe = a.name.replace(Regex("[^\\p{L}\\p{N}._-]"), "_").takeLast(60).ifBlank { "image" }
            val file = java.io.File(attachmentsDir(taskId), "${System.currentTimeMillis()}-$safe").also { it.writeBytes(bytes) }
            saved.add(a.name to file)
            parts.add(ImagePart(a.mime, a.base64))
        }
        val body = text.ifBlank { if (saved.isNotEmpty()) "Please look at the attached image${if (saved.size > 1) "s" else ""}." else "" }
        val full = if (saved.isEmpty()) body else body + "\n\nAttached image files (saved on disk):\n" + saved.joinToString("\n") { "- ${it.second.absolutePath}" }
        val shown = if (saved.isEmpty()) body else body + "\n" + saved.joinToString("\n") { "📎 ${it.first}" }
        val error = l.session.send(full, prefix, parts, shown)
        if (error == null) l.pendingContext = "" // only the first message of a session carries it
        return error
    }

    fun cancel(taskId: String) { live[taskId]?.session?.cancel() }

    fun answer(taskId: String, requestId: Any?, optionId: String?) { live[taskId]?.session?.answer(requestId, optionId) }

    fun stop(taskId: String) {
        val l = live.remove(taskId) ?: return
        runCatching { l.session.close() }
        runCatching { l.process.destroy() }
        app.tracker.chatStatus(taskId, null)
        listeners.forEach { runCatching { it(taskId) } }
        app.fireChanged()
    }

    fun stopAll() = live.keys.toList().forEach(::stop)

    private fun changed(taskId: String) {
        val state = live[taskId]?.session?.transcript?.state
        app.tracker.chatStatus(taskId, state?.let(ChatStatus::toTaskStatus))
        listeners.forEach { runCatching { it(taskId) } }
        app.fireChanged()
    }
}
