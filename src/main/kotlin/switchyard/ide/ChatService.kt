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
import switchyard.core.protectedRoots
import switchyard.core.readOnlySources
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
        (live[taskId]?.session?.transcript?.snapshot() ?: linkedMapOf("state" to ChatState.STOPPED.name, "sessionId" to null, "turnStartedAt" to 0, "error" to null, "items" to emptyList<Any?>())) + ("sides" to sidesSnapshot(taskId))

    // ---- Ghost chats: a throwaway chat with no Task, no repos and no context, for quick general questions. In memory only; gone when closed or when the IDE closes. ----
    private class Ghost(val id: String, val agent: String, val createdAt: Long)
    private val ghosts = ConcurrentHashMap<String, Ghost>()

    fun ghostList(): List<Map<String, Any?>> = ghosts.values.sortedBy { it.createdAt }.map { linkedMapOf("id" to it.id, "agent" to it.agent, "agentLabel" to Agents.label(it.agent), "createdAt" to it.createdAt) }

    private fun ghostDir(id: String) = File(System.getProperty("user.home"), ".switchyard/ghost/$id")

    /** Starts a ghost chat in an empty scratch folder and returns its id. The agent hears nothing about Switchyard, repos or Tasks. */
    @Synchronized
    fun ghostOpen(agentName: String, copilotExe: String, claudeAcp: String): String {
        val agent = Agents.normalize(agentName)
        // Scratch folders left behind by a crash are removed the next time a ghost starts.
        File(System.getProperty("user.home"), ".switchyard/ghost").listFiles { f -> f.isDirectory && !ghosts.containsKey(f.name) }?.forEach { it.deleteRecursively() }
        val id = "ghost-" + java.util.UUID.randomUUID().toString().take(8)
        val dir = ghostDir(id).also { it.mkdirs() }
        val windows = System.getProperty("os.name").lowercase().contains("win")
        val pb = ProcessBuilder(Agents.acpCommand(agent, copilotExe, claudeAcp, emptyList(), windows)).directory(dir)
        val process = try { pb.start() } catch (e: java.io.IOException) { dir.deleteRecursively(); error("Could not start ${Agents.label(agent)} (${pb.command().first()}). Check its command in Settings. (${e.message})") }
        Thread({ process.errorStream.bufferedReader().useLines { it.forEach { } } }, "switchyard-ghost-stderr").apply { isDaemon = true }.start()
        val session = AcpSession(process.inputStream, process.outputStream, onChange = { listeners.forEach { runCatching { it(id) } } })
        live[id] = Live(process, session, StringBuilder())
        ghosts[id] = Ghost(id, agent, System.currentTimeMillis())
        process.onExit().thenAccept { p ->
            val t = session.transcript
            if (live[id]?.session === session && t.state != ChatState.STOPPED) { t.error = "${Agents.label(agent)} exited (code ${p.exitValue()})."; t.notice(t.error!!); t.state = ChatState.ERROR }
            listeners.forEach { l -> runCatching { l(id) } }
        }
        session.start(dir.path, null)
        listeners.forEach { runCatching { it(id) } }
        app.fireChanged()
        return id
    }

    /** Ends a ghost chat and deletes everything it left on disk. */
    fun ghostClose(id: String) {
        if (ghosts.remove(id) == null) return
        live.remove(id)?.let { l -> runCatching { l.session.close() }; runCatching { l.process.destroy() } }
        ghostDir(id).deleteRecursively()
        java.io.File(System.getProperty("user.home"), ".switchyard/attachments/$id").deleteRecursively()
        listeners.forEach { runCatching { it(id) } }
        app.fireChanged()
    }

    // ---- Side threads: a separate, read-only agent session per branched message, keyed "taskId/anchorItemId". Kept for this IDE session only. ----
    private val sides = ConcurrentHashMap<String, Live>()

    private fun sidesSnapshot(taskId: String): Map<String, Any?> =
        sides.entries.filter { it.key.startsWith("$taskId/") }.associate { (k, l) -> k.substringAfter('/') to l.session.transcript.messages() }

    /** Asks [question] in the side thread of the main chat message [anchorId], starting the thread's own agent session on the first question. Returns an error message or null. */
    @Synchronized
    fun sideAsk(task: SwitchTask, workspace: Workspace?, anchorId: String, question: String, copilotExe: String, claudeAcp: String): String? {
        val q = question.trim()
        if (q.isEmpty()) return "Write a question first."
        val main = live[task.id] ?: return "Start the agent first: a side thread branches from its conversation."
        val key = "${task.id}/$anchorId"
        sides[key]?.let { l ->
            when (l.session.transcript.state) {
                ChatState.READY -> return l.session.send(q)
                ChatState.STARTING, ChatState.WORKING, ChatState.WAITING -> return "This thread is still answering. Wait for it, then ask again."
                else -> { sides.remove(key); runCatching { l.session.close() }; runCatching { l.process.destroy() } }
            }
        }
        val primary = task.primaryWorktree ?: return "This Task has no primary worktree."
        val first = switchyard.core.SideThread.firstPrompt(main.session.transcript.conversation(), anchorId, q)
        val extraDirs = task.worktrees.filter { it.repoId != task.primaryRepoId }.map { it.worktreePath } + attachmentsDir(task.id).path
        val windows = System.getProperty("os.name").lowercase().contains("win")
        val pb = ProcessBuilder(Agents.acpCommand(task.agent, copilotExe, claudeAcp, extraDirs, windows)).directory(File(primary.worktreePath))
        pb.environment().putAll(Naming.taskEnvironment(task, workspace))
        val process = try { pb.start() } catch (e: java.io.IOException) { return "Could not start ${Agents.label(task.agent)} for the thread. (${e.message})" }
        Thread({ process.errorStream.bufferedReader().useLines { it.forEach { } } }, "switchyard-side-stderr").apply { isDaemon = true }.start()
        val session = AcpSession(process.inputStream, process.outputStream, onChange = { listeners.forEach { runCatching { it(task.id) } } },
            readOnlyRoots = task.worktrees.map { it.worktreePath }, rejectPermissions = true)
        sides[key] = Live(process, session, StringBuilder())
        process.onExit().thenAccept { listeners.forEach { l -> runCatching { l(task.id) } } }
        session.start(primary.worktreePath, null, extraDirs = if (Agents.normalize(task.agent) == Agents.CLAUDE) extraDirs else emptyList()) { session.send(first, "", emptyList(), q) }
        listeners.forEach { runCatching { it(task.id) } }
        return null
    }

    fun sideClose(taskId: String, anchorId: String) {
        val l = sides.remove("$taskId/$anchorId") ?: return
        runCatching { l.session.close() }; runCatching { l.process.destroy() }
        listeners.forEach { runCatching { it(taskId) } }
    }

    private fun closeSides(taskId: String) = sides.keys.filter { it.startsWith("$taskId/") }.forEach { sideClose(taskId, it.substringAfter('/')) }

    /** Starts the agent for [task] unless it already runs. [fresh] ignores the saved session and starts a new one. */
    @Synchronized
    fun ensure(task: SwitchTask, workspace: Workspace?, copilotExe: String, claudeAcp: String, fresh: Boolean, ideMcpUrl: String = "", subagentModel: String = "") {
        if (isRunning(task.id) && !fresh) return
        stop(task.id)
        val primary = task.primaryWorktree ?: error("This Task has no primary worktree.")
        val sources = task.readOnlySources(workspace)
        // A checkout that has gone is not swapped for the Repo folder, which may be on another branch.
        val (readOnly, missing) = sources.partition { it.branch.isEmpty() || File(it.path).isDirectory }
        val designDir = task.designDir.takeIf { it.isNotBlank() && java.io.File(it).isDirectory }
        val extraDirs = task.worktrees.filter { it.repoId != task.primaryRepoId }.map { it.worktreePath } + readOnly.map { it.path } +
            listOfNotNull(designDir) + attachmentsDir(task.id).path
        val windows = System.getProperty("os.name").lowercase().contains("win")
        val pb = ProcessBuilder(Agents.acpCommand(task.agent, copilotExe, claudeAcp, extraDirs, windows)).directory(File(primary.worktreePath))
        pb.environment().putAll(Naming.taskEnvironment(task, workspace))
        // Claude Code reads this to pick the model its sub-agents run on. Copilot CLI has no equivalent.
        if (Agents.normalize(task.agent) == Agents.CLAUDE && subagentModel.isNotBlank()) pb.environment()["CLAUDE_CODE_SUBAGENT_MODEL"] = subagentModel
        val process = try {
            pb.start()
        } catch (e: java.io.IOException) {
            error("Could not start ${Agents.label(task.agent)} (${pb.command().first()}). Check its command in Settings. (${e.message})")
        }
        val stderr = StringBuilder()
        Thread({
            process.errorStream.bufferedReader().useLines { lines -> lines.forEach { synchronized(stderr) { if (stderr.length < 4000) stderr.append(it).append('\n') } } }
        }, "switchyard-acp-stderr").apply { isDaemon = true }.start()

        val session = AcpSession(process.inputStream, process.outputStream, onChange = { changed(task.id) }, readOnlyRoots = sources.protectedRoots(task.worktrees.map { it.worktreePath }))
        val live1 = Live(process, session, stderr)
        val resume = if (fresh) null else task.agentSessionId
        // Every new agent process hears about all repos in its first message, also when it resumes an earlier session.
        val names = workspace?.repos?.associate { it.id to it.name } ?: emptyMap()
        live1.pendingContext = Agents.contextMessage(task.branch, task.worktrees.map { Triple(names[it.repoId] ?: it.repoId, it.worktreePath, it.repoId == task.primaryRepoId) }, readOnly.map { (if (it.branch.isEmpty()) it.repo.name else "${it.repo.name} (branch ${it.branch})") to it.path }, if (task.ideDatabase && ideMcpUrl.isNotBlank()) task.databaseHint else null,
            designDir?.let { it to designFiles(it) },
            (task.worktrees.mapNotNull { wt -> workspace?.repo(wt.repoId) } + readOnly.map { it.repo }).filter { it.instructions.isNotBlank() }.map { it.name to it.instructions })
        live[task.id] = live1
        process.onExit().thenAccept { p -> exited(task.id, session, p.exitValue()) }
        session.start(primary.worktreePath, resume, extraDirs = if (Agents.normalize(task.agent) == Agents.CLAUDE) extraDirs else emptyList(),
            mcpServers = if (task.ideDatabase && ideMcpUrl.isNotBlank()) listOf(linkedMapOf<String, Any?>("type" to "http", "name" to "webstorm", "url" to ideMcpUrl.trim(), "headers" to emptyList<Any?>())) else emptyList()) { id ->
            if (task.ideDatabase && ideMcpUrl.isBlank()) session.transcript.notice("Database tools are on for this task, but no WebStorm MCP server URL is set. Add it in Settings.")
            missing.forEach { session.transcript.notice("The checkout of ${it.repo.name} (branch ${it.branch}) is gone, so the agent was not given that repo.") }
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

    /** Every file sent in this Task's chat, newest first. [file] is the stored name, which starts with the time it was saved. */
    fun listAttachments(taskId: String): List<Map<String, Any?>> =
        (attachmentsDir(taskId).listFiles { x -> x.isFile } ?: emptyArray()).sortedByDescending { it.name }.map { f ->
            val ts = f.name.substringBefore('-').toLongOrNull()
            val ext = f.extension.lowercase()
            linkedMapOf("file" to f.name, "name" to f.name.replace(Regex("^\\d+-"), ""), "path" to f.absolutePath, "size" to f.length(),
                "createdAt" to (ts ?: f.lastModified()), "kind" to when (ext) { "png", "jpg", "jpeg", "gif", "webp", "svg", "bmp" -> "image"; "pdf" -> "pdf"; else -> if (ext in TEXT_EXT) "text" else "file" })
        }

    private val TEXT_EXT = setOf("txt", "md", "json", "yml", "yaml", "xml", "csv", "log", "ts", "tsx", "js", "jsx", "cs", "kt", "java", "py", "html", "css", "sql", "sh", "toml", "ini")

    fun attachmentByStoredName(taskId: String, file: String): java.io.File? =
        attachmentsDir(taskId).listFiles { x -> x.isFile && x.name == file }?.firstOrNull()

    /** A saved image of this Task as a data URL, looked up by the name it was sent with (or exactly by its stored [file] name), so previews survive a reload. */
    fun attachmentDataUrl(taskId: String, name: String, file: String? = null): String? {
        val safe = name.replace(Regex("[^\\p{L}\\p{N}._-]"), "_").takeLast(60).ifBlank { "image" }
        val f = (if (file != null) attachmentByStoredName(taskId, file) else attachmentsDir(taskId).listFiles { x -> x.isFile && x.name.endsWith("-$safe") }?.maxByOrNull { it.name }) ?: return null
        val mime = when (f.extension.lowercase()) { "png" -> "image/png"; "jpg", "jpeg" -> "image/jpeg"; "gif" -> "image/gif"; "webp" -> "image/webp"; "svg" -> "image/svg+xml"; "bmp" -> "image/bmp"; else -> return null }
        if (f.length() > 8 * 1024 * 1024) return null
        return "data:$mime;base64," + java.util.Base64.getEncoder().encodeToString(f.readBytes())
    }

    /** The newest saved file of this Task that was attached under [name]. */
    fun attachmentFile(taskId: String, name: String): java.io.File? {
        val safe = name.replace(Regex("[^\\p{L}\\p{N}._-]"), "_").takeLast(60).ifBlank { "image" }
        return attachmentsDir(taskId).listFiles { x -> x.isFile && x.name.endsWith("-$safe") }?.maxByOrNull { it.name }
    }

    /** [context] is sent to the agent in front of [text] but is not shown as part of the message (pinned side-thread answers). */
    fun send(taskId: String, text: String, attachments: List<Attachment> = emptyList(), context: String = ""): String? {
        val l = live[taskId] ?: return "The agent is not running for this Task."
        val prefix = l.pendingContext + (if (context.isBlank()) "" else context.trim() + "\n\n")
        val saved = ArrayList<Pair<String, java.io.File>>()
        val parts = ArrayList<ImagePart>()
        if (attachments.size > 6) return "Attach at most 6 files at a time."
        for (a in attachments) {
            val bytes = try { java.util.Base64.getDecoder().decode(a.base64) } catch (e: IllegalArgumentException) { return "${a.name} is not a valid file." }
            if (bytes.size > 8 * 1024 * 1024) return "${a.name} is larger than 8 MB."
            val safe = a.name.replace(Regex("[^\\p{L}\\p{N}._-]"), "_").takeLast(60).ifBlank { "image" }
            val file = java.io.File(attachmentsDir(taskId), "${System.currentTimeMillis()}-$safe").also { it.writeBytes(bytes) }
            saved.add(a.name to file)
            if (a.mime.startsWith("image/")) parts.add(ImagePart(a.mime, a.base64))
        }
        val body = text.ifBlank { if (saved.isNotEmpty()) "Please look at the attached file${if (saved.size > 1) "s" else ""}." else "" }
        val full = if (saved.isEmpty()) body else body + "\n\nAttached files (saved on disk):\n" + saved.joinToString("\n") { "- ${it.second.absolutePath}" }
        val shown = if (saved.isEmpty()) body else body + "\n" + saved.joinToString("\n") { "📎 ${it.first}" }
        val error = l.session.send(full, prefix, parts, shown)
        if (error == null) l.pendingContext = "" // only the first message of a session carries it
        return error
    }

    fun setModel(taskId: String, modelId: String): String? { val l = live[taskId] ?: return "The agent is not running. Open the chat first."; return l.session.setModel(modelId) }

    fun setEffort(taskId: String, value: String): String? { val l = live[taskId] ?: return "The agent is not running. Open the chat first."; return l.session.setEffort(value) }

    fun cancel(taskId: String) { live[taskId]?.session?.cancel() }

    fun answer(taskId: String, requestId: Any?, optionId: String?) { live[taskId]?.session?.answer(requestId, optionId) }

    fun stop(taskId: String) {
        closeSides(taskId)
        val l = live.remove(taskId) ?: return
        l.session.transcript.sessionId?.let { app.usage.record(taskId, it, l.session.transcript.totals()); app.usage.flush(minGapMs = 0) }
        runCatching { l.session.close() }
        runCatching { l.process.destroy() }
        app.tracker.chatStatus(taskId, null)
        listeners.forEach { runCatching { it(taskId) } }
        app.fireChanged()
    }

    fun stopAll() { ghosts.keys.toList().forEach(::ghostClose); live.keys.toList().forEach(::stop) }

    private fun changed(taskId: String) {
        live[taskId]?.session?.transcript?.let { t ->
            val sid = t.sessionId
            if (sid != null) { app.usage.record(taskId, sid, t.totals()); app.usage.flush() }
        }
        val state = live[taskId]?.session?.transcript?.state
        app.tracker.chatStatus(taskId, state?.let(ChatStatus::toTaskStatus))
        listeners.forEach { runCatching { it(taskId) } }
        app.fireChanged()
    }
}
