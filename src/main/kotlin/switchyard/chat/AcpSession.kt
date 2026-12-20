package switchyard.chat

import switchyard.core.list
import switchyard.core.obj
import switchyard.core.str
import java.io.InputStream
import java.io.OutputStream
import java.util.concurrent.Executors

/**
 * One conversation with Copilot for one Task, over an already-started `copilot --acp --stdio` process.
 * Public methods are safe to call from any thread and never block for long: slow work runs on a worker thread.
 */
class AcpSession(
    input: InputStream,
    output: OutputStream,
    val transcript: Transcript = Transcript(),
    private val now: () -> Long = System::currentTimeMillis,
    private val onChange: () -> Unit,
    /** Roots of reference repos the agent must not change; see [ReadOnlyGuard]. */
    private val readOnlyRoots: List<String> = emptyList(),
    /** A side thread only answers: every permission request is refused, so it cannot run commands or change files. */
    private val rejectPermissions: Boolean = false,
) : AutoCloseable {
    private val worker = Executors.newSingleThreadExecutor { r -> Thread(r, "switchyard-acp-worker").apply { isDaemon = true } }

    /** True when the agent said it takes image blocks in a prompt. Otherwise images are only referenced by file path in the text. */
    @Volatile var acceptsImages: Boolean = false
        private set

    private val client: AcpClient = AcpClient(
        input,
        output,
        object : AcpClient.Handler {
            override fun onNotification(method: String, params: Map<String, Any?>) {
                if (method != "session/update") return
                params.obj("update")?.let { transcript.apply(it) }
                onChange()
            }

            override fun onRequest(id: Any?, method: String, params: Map<String, Any?>) {
                if (method == "session/request_permission") {
                    @Suppress("UNCHECKED_CAST")
                    val options = params.list("options").mapNotNull { it as? Map<String, Any?> }
                    val tool = params.obj("toolCall") ?: emptyMap()
                    if (rejectPermissions) {
                        val reject = options.firstOrNull { it.str("kind") == "reject_once" } ?: options.firstOrNull { it.str("kind") == "reject_always" }
                        if (reject != null) client.respond(id, linkedMapOf("outcome" to linkedMapOf("outcome" to "selected", "optionId" to reject.str("optionId"))))
                        else client.respond(id, linkedMapOf("outcome" to linkedMapOf("outcome" to "cancelled")))
                        transcript.notice("A side thread cannot run commands or change files, so that was refused. Ask for it in the main chat.")
                        onChange()
                        return
                    }
                    ReadOnlyGuard.blockedRoot(tool, readOnlyRoots)?.let { root ->
                        // Refuse without a question: the user marked this repo read-only.
                        val reject = options.firstOrNull { it.str("kind") == "reject_once" } ?: options.firstOrNull { it.str("kind") == "reject_always" }
                        if (reject != null) client.respond(id, linkedMapOf("outcome" to linkedMapOf("outcome" to "selected", "optionId" to reject.str("optionId"))))
                        else client.respond(id, linkedMapOf("outcome" to linkedMapOf("outcome" to "cancelled")))
                        transcript.notice("Blocked a change to a read-only repo (" + ReadOnlyGuard.touchedPaths(tool).firstOrNull { ReadOnlyGuard.inside(it, root, System.getProperty("os.name").lowercase().contains("win")) } + ").")
                        onChange()
                        return
                    }
                    transcript.permissionRequested(id, params.obj("toolCall") ?: emptyMap(), options)
                    transcript.state = ChatState.WAITING
                    onChange()
                } else {
                    client.respondError(id, -32601, "Switchyard does not provide '$method'.")
                }
            }

            override fun onClosed() {
                if (transcript.state != ChatState.ERROR) transcript.state = ChatState.STOPPED
                onChange()
            }
        },
    )

    val sessionId: String? get() = transcript.sessionId

    /** Starts the agent session. [resumeId] tries to continue an earlier session and falls back to a new one. */
    fun start(cwd: String, resumeId: String?, extraDirs: List<String> = emptyList(), mcpServers: List<Map<String, Any?>> = emptyList(), onReady: (sessionId: String) -> Unit = {}) {
        transcript.state = ChatState.STARTING
        onChange()
        client.start()
        worker.execute {
            try {
                val init = client.request("initialize", linkedMapOf("protocolVersion" to 1, "clientCapabilities" to linkedMapOf<String, Any?>()), 30_000)
                val canLoad = init.obj("agentCapabilities")?.get("loadSession") == true
                acceptsImages = init.obj("agentCapabilities")?.obj("promptCapabilities")?.get("image") == true
                val id = openSession(cwd, resumeId, canLoad, extraDirs, usableMcp(init, mcpServers))
                transcript.sessionId = id
                transcript.state = ChatState.READY
                onChange()
                onReady(id)
            } catch (e: Exception) {
                fail(e.message ?: "Could not start the agent.")
            }
        }
    }

    /** HTTP MCP servers only go to agents that say they accept them. */
    private fun usableMcp(init: Map<String, Any?>, servers: List<Map<String, Any?>>): List<Map<String, Any?>> {
        if (servers.isEmpty()) return servers
        val http = init.obj("agentCapabilities")?.obj("mcpCapabilities")?.get("http") == true
        if (!http) transcript.notice("This agent does not accept HTTP MCP servers, so the WebStorm database tools are not available in this chat.")
        return if (http) servers else emptyList()
    }

    private fun openSession(cwd: String, resumeId: String?, canLoad: Boolean, extraDirs: List<String>, mcpServers: List<Map<String, Any?>>): String {
        val params = linkedMapOf<String, Any?>("cwd" to cwd, "mcpServers" to mcpServers)
        // Claude's adapter takes SDK options through _meta; an adapter that does not know it ignores it (the first message names the paths anyway).
        if (extraDirs.isNotEmpty()) params["_meta"] = linkedMapOf("claudeCode" to linkedMapOf("options" to linkedMapOf("additionalDirectories" to extraDirs)))
        if (resumeId != null && canLoad) {
            try {
                transcript.clear()
                transcript.applySessionInfo(client.request("session/load", params + ("sessionId" to resumeId), 60_000))
                return resumeId
            } catch (e: AcpException) {
                transcript.clear()
                transcript.notice("Could not resume the earlier session, so this is a new one.")
            }
        } else if (resumeId != null) {
            transcript.notice("This Copilot version cannot resume sessions, so this is a new one.")
        }
        val res = client.request("session/new", params, 30_000)
        transcript.applySessionInfo(res)
        return res.str("sessionId") ?: throw AcpException("The agent did not return a session id.")
    }

    /** Switches the model for the next message. Returns an error message, or null on success. */
    fun setModel(id: String): String? {
        val sid = transcript.sessionId ?: return "No session."
        if (transcript.state != ChatState.READY) return "Wait for the agent to finish its turn, then pick a model."
        return try {
            val cfg = transcript.modelConfigId
            val res = if (cfg != null) client.request("session/set_config_option", linkedMapOf("sessionId" to sid, "configId" to cfg, "value" to id), 15_000)
                      else client.request("session/set_model", linkedMapOf("sessionId" to sid, "modelId" to id), 15_000)
            transcript.modelChanged(id)
            runCatching { transcript.applySessionInfo(res) }
            onChange()
            null
        } catch (e: AcpException) {
            e.message ?: "The agent refused to switch model."
        }
    }

    /** Sets the effort / thinking level for the next message. Returns an error message, or null on success. */
    fun setEffort(value: String): String? {
        val sid = transcript.sessionId ?: return "No session."
        val cfg = transcript.effortConfigId ?: return "This agent does not offer an effort setting."
        if (transcript.state != ChatState.READY) return "Wait for the agent to finish its turn, then change the effort."
        return try {
            val res = client.request("session/set_config_option", linkedMapOf("sessionId" to sid, "configId" to cfg, "value" to value), 15_000)
            transcript.effortChanged(value)
            runCatching { transcript.applySessionInfo(res) }
            onChange()
            null
        } catch (e: AcpException) {
            e.message ?: "The agent refused to change the effort."
        }
    }

    /** Sends a user message. Returns an error message if the agent is not ready for one. */
    fun send(text: String, contextPrefix: String = "", images: List<ImagePart> = emptyList(), shown: String = text): String? {
        if (text.isBlank()) return "Write a message first."
        synchronized(transcript) {
            if (transcript.state != ChatState.READY) return "The agent is busy or not running."
            transcript.state = ChatState.WORKING
            transcript.turnStartedAt = now()
            transcript.userPrompt(shown)
        }
        onChange()
        val sid = transcript.sessionId ?: return "No session."
        worker.execute {
            try {
                val res = client.request("session/prompt", linkedMapOf("sessionId" to sid, "prompt" to listOf(linkedMapOf<String, Any?>("type" to "text", "text" to contextPrefix + text)) +
                    (if (acceptsImages) images.map { linkedMapOf<String, Any?>("type" to "image", "mimeType" to it.mime, "data" to it.base64) } else emptyList())))
                transcript.addTurnUsage(res.obj("usage"))
                if (transcript.state == ChatState.WORKING || transcript.state == ChatState.WAITING) transcript.state = ChatState.READY
            } catch (e: Exception) {
                if (transcript.state != ChatState.STOPPED) fail(e.message ?: "The agent failed.")
            }
            onChange()
        }
        return null
    }

    /** Answers a permission request. [optionId] null cancels it. */
    fun answer(requestId: Any?, optionId: String?) {
        val outcome = if (optionId == null) linkedMapOf<String, Any?>("outcome" to "cancelled") else linkedMapOf("outcome" to "selected", "optionId" to optionId)
        if (transcript.permissionResolved(requestId)) {
            runCatching { client.respond(requestId, linkedMapOf("outcome" to outcome)) }
            if (transcript.pendingPermissionIds().isEmpty() && transcript.state == ChatState.WAITING) transcript.state = ChatState.WORKING
            onChange()
        }
    }

    /** Stops the current turn. Pending permission questions are cancelled first, as the protocol requires. */
    fun cancel() {
        transcript.pendingPermissionIds().forEach { answer(it, null) }
        val sid = transcript.sessionId ?: return
        val busy = transcript.state == ChatState.WORKING || transcript.state == ChatState.WAITING
        runCatching { client.notify("session/cancel", linkedMapOf("sessionId" to sid)) }
        if (busy) { transcript.notice("[Request interrupted by user]"); onChange() }
    }

    private fun fail(message: String) {
        transcript.error = message
        transcript.state = ChatState.ERROR
        transcript.notice(message)
        onChange()
    }

    override fun close() {
        transcript.state = ChatState.STOPPED
        client.close()
        worker.shutdownNow()
    }
}

object AcpLaunch {
    /** The command that starts Copilot's ACP server. On Windows, `copilot` is a .cmd shim, so it runs through cmd.exe. */
    fun command(copilotExe: String, extraDirs: List<String>, windows: Boolean): List<String> {
        val args = ArrayList<String>()
        args.addAll(listOf("--acp", "--stdio"))
        for (d in extraDirs) args.addAll(listOf("--add-dir", d))
        val direct = !windows || copilotExe.lowercase().endsWith(".exe")
        return if (direct) listOf(copilotExe) + args else listOf("cmd.exe", "/d", "/c", copilotExe) + args
    }
}

/** An image to attach to a prompt: [base64] is the file content. */
data class ImagePart(val mime: String, val base64: String)
