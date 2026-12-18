package switchyard

import switchyard.chat.AcpLaunch
import switchyard.chat.AcpSession
import switchyard.chat.ChatState
import switchyard.chat.DiffLines
import switchyard.chat.ItemKind
import switchyard.chat.ReadOnlyGuard
import switchyard.chat.Transcript
import switchyard.core.Json
import switchyard.core.obj
import switchyard.core.str
import java.io.BufferedReader
import java.io.InputStreamReader
import java.io.PipedInputStream
import java.io.PipedOutputStream
import java.util.concurrent.CopyOnWriteArrayList

/** A scripted stand-in for `copilot --acp --stdio`, so the protocol client is tested without Copilot. */
class FakeAgent {
    private val toClient = PipedOutputStream()
    val clientInput = PipedInputStream(toClient, 1 shl 16)
    private val fromClient = PipedInputStream(1 shl 16)
    val clientOutput = PipedOutputStream(fromClient)
    val received = CopyOnWriteArrayList<Map<String, Any?>>()
    private val reader = BufferedReader(InputStreamReader(fromClient, Charsets.UTF_8))

    init {
        Thread({ loop() }, "fake-agent").apply { isDaemon = true }.start()
    }

    private fun send(m: Map<String, Any?>) {
        toClient.write((Json.write(m) + "\n").toByteArray())
        toClient.flush()
    }

    private fun update(sid: String, u: Map<String, Any?>) = send(linkedMapOf("jsonrpc" to "2.0", "method" to "session/update", "params" to linkedMapOf("sessionId" to sid, "update" to u)))
    private fun chunk(sid: String, kind: String, text: String) = update(sid, linkedMapOf("sessionUpdate" to kind, "content" to linkedMapOf("type" to "text", "text" to text)))
    private fun reply(id: Any?, result: Map<String, Any?>) = send(linkedMapOf("jsonrpc" to "2.0", "id" to id, "result" to result))
    private fun fail(id: Any?, message: String) = send(linkedMapOf("jsonrpc" to "2.0", "id" to id, "error" to linkedMapOf("code" to -32000, "message" to message)))

    private fun nextMessage(): Map<String, Any?>? {
        val line = reader.readLine() ?: return null
        return Json.parseObjectOrNull(line)?.also { received.add(it) }
    }

    private fun loop() {
        try {
            while (true) {
                val m = nextMessage() ?: break
                val id = m["id"]
                val params = m.obj("params") ?: emptyMap()
                when (m.str("method")) {
                    "initialize" -> reply(id, linkedMapOf("protocolVersion" to 1, "agentCapabilities" to linkedMapOf("loadSession" to true)))
                    "session/new" -> reply(id, linkedMapOf("sessionId" to "s1"))
                    "session/load" -> {
                        val sid = params.str("sessionId")!!
                        if (sid == "bad") fail(id, "no such session") else {
                            chunk(sid, "user_message_chunk", "earlier question")
                            chunk(sid, "agent_message_chunk", "earlier answer")
                            reply(id, emptyMap())
                        }
                    }
                    "session/prompt" -> prompt(id, params)
                }
            }
        } catch (_: Exception) {
        }
    }

    private fun prompt(id: Any?, params: Map<String, Any?>) {
        val sid = params.str("sessionId")!!
        val text = ((params["prompt"] as List<*>)[0] as Map<*, *>)["text"].toString()
        chunk(sid, "agent_message_chunk", "Hel")
        chunk(sid, "agent_message_chunk", "lo")
        update(sid, linkedMapOf("sessionUpdate" to "tool_call", "toolCallId" to "t1", "title" to "Edit a.ts", "kind" to "edit", "status" to "in_progress"))
        if (text.contains("perm")) {
            send(
                linkedMapOf(
                    "jsonrpc" to "2.0", "id" to "p1", "method" to "session/request_permission",
                    "params" to linkedMapOf(
                        "sessionId" to sid,
                        "toolCall" to linkedMapOf("toolCallId" to "t1"),
                        "options" to listOf(linkedMapOf("optionId" to "allow-once", "name" to "Allow", "kind" to "allow_once")),
                    ),
                ),
            )
            while (true) { // wait for the client's answer
                val r = nextMessage() ?: return
                if (r["id"] == "p1") break
            }
        }
        update(
            sid,
            linkedMapOf(
                "sessionUpdate" to "tool_call_update", "toolCallId" to "t1", "status" to "completed",
                "content" to listOf(linkedMapOf("type" to "diff", "path" to "/w/a.ts", "oldText" to "a\nb\nc", "newText" to "a\nB\nc")),
            ),
        )
        reply(id, linkedMapOf("stopReason" to "end_turn"))
    }

    fun close() {
        runCatching { toClient.close() }
    }
}

private fun waitFor(what: String, timeoutMs: Long = 5000, cond: () -> Boolean) {
    val end = System.currentTimeMillis() + timeoutMs
    while (System.currentTimeMillis() < end) {
        if (cond()) return
        Thread.sleep(10)
    }
    fail("Timed out waiting for $what")
}

class TranscriptTest {
    private fun chunk(kind: String, text: String, messageId: String? = null) =
        linkedMapOf<String, Any?>("sessionUpdate" to kind, "content" to linkedMapOf("type" to "text", "text" to text)).also { if (messageId != null) it["messageId"] = messageId }

    fun testChunksJoinIntoOneMessage() {
        val t = Transcript()
        t.apply(chunk("agent_message_chunk", "Hel"))
        t.apply(chunk("agent_message_chunk", "lo"))
        t.apply(chunk("agent_thought_chunk", "hmm"))
        val items = t.snapshot()["items"] as List<*>
        assertEquals(2, items.size)
        assertEquals("Hello", (items[0] as Map<*, *>)["text"])
        assertEquals("thought", (items[1] as Map<*, *>)["kind"])
    }

    fun testToolCallUpdatesMergeAndKeepTitle() {
        val t = Transcript()
        t.apply(linkedMapOf("sessionUpdate" to "tool_call", "toolCallId" to "x", "title" to "Run tests", "kind" to "execute", "status" to "pending"))
        t.apply(linkedMapOf("sessionUpdate" to "tool_call_update", "toolCallId" to "x", "status" to "completed", "content" to listOf(linkedMapOf("type" to "content", "content" to linkedMapOf("type" to "text", "text" to "ok")))))
        val item = (t.snapshot()["items"] as List<*>).single() as Map<*, *>
        assertEquals("Run tests", item["title"])
        assertEquals("completed", item["status"])
        assertEquals("ok", item["output"])
    }

    fun testSlashCommandsFromTheAgent() {
        val tr = Transcript()
        tr.apply(linkedMapOf("sessionUpdate" to "available_commands_update", "availableCommands" to listOf(
            linkedMapOf("name" to "/compact", "description" to "Shrink the context"),
            linkedMapOf("name" to "review", "description" to "Review", "input" to linkedMapOf("hint" to "what to review")),
        )))
        val cmds = tr.snapshot()["commands"] as List<*>
        assertEquals(listOf("compact", "review"), cmds.map { (it as Map<*, *>)["name"] })
        assertEquals("what to review", (cmds[1] as Map<*, *>)["hint"])
        tr.clear()
        assertEquals(2, (tr.snapshot()["commands"] as List<*>).size) // clearing history keeps the commands
    }

    fun testContextMessageCarriesRepoInstructions() {
        val m = switchyard.core.Agents.contextMessage("b", listOf(Triple("api", "/w/api", true)), instructions = listOf("api" to "Use the Result pattern.", "web" to "UI uses Angular Material."))
        check(m.contains("[api]\nUse the Result pattern.") && m.contains("[web]\nUI uses Angular Material.")) { m }
        assertEquals("", switchyard.core.Agents.contextMessage("b", listOf(Triple("api", "/w/api", true)), instructions = emptyList()))
    }

    fun testRepoInstructionsSurviveTheRegistryRoundTrip() {
        val ws = switchyard.core.Workspace("w", "Shop", listOf(switchyard.core.Repo("r", "api", "/x/api", "main", "Use the Result pattern.")))
        val back = switchyard.core.RegistryCodec.fromJson(switchyard.core.RegistryCodec.toJson(switchyard.core.Registry(workspaces = listOf(ws))))
        assertEquals("Use the Result pattern.", back.workspaces[0].repos[0].instructions)
    }

    fun testPlanStepsRecordStartAndFinishTimes() {
        val t = Transcript()
        var now = 1_000L
        t.clock = { now }
        fun plan(vararg st: String) = t.apply(linkedMapOf("sessionUpdate" to "plan", "entries" to st.mapIndexed { i, s -> linkedMapOf("content" to "step $i", "status" to s) }))
        plan("in_progress", "pending")
        now = 31_000L
        plan("completed", "in_progress")
        now = 61_000L
        plan("completed", "completed")
        @Suppress("UNCHECKED_CAST")
        val e = (t.snapshot()["items"] as List<Map<String, Any?>>).first { it["kind"] == "plan" }["entries"] as List<Map<String, Any?>>
        check(e[0]["startedAt"] == 1_000L && e[0]["doneAt"] == 31_000L) { "step 0: $e" }
        check(e[1]["startedAt"] == 31_000L && e[1]["doneAt"] == 61_000L) { "step 1: $e" }
    }

    fun testPlanIsReplacedNotDuplicated() {
        val t = Transcript()
        t.apply(linkedMapOf("sessionUpdate" to "plan", "entries" to listOf(linkedMapOf("content" to "one", "status" to "pending"))))
        t.apply(linkedMapOf("sessionUpdate" to "plan", "entries" to listOf(linkedMapOf("content" to "one", "status" to "completed"))))
        val items = t.snapshot()["items"] as List<*>
        assertEquals(1, items.size)
        assertEquals("completed", ((items[0] as Map<*, *>)["entries"] as List<*>).map { (it as Map<*, *>)["status"] }.single())
    }

    fun testUnknownUpdatesAreIgnored() {
        val t = Transcript()
        t.apply(linkedMapOf("sessionUpdate" to "available_commands_update", "availableCommands" to emptyList<Any?>()))
        assertEquals(0, t.itemCount())
    }

    fun testDiffShowsOnlyChangedLinesWithContext() {
        val d = DiffLines.summarize("/a.ts", "1\n2\n3\n4\n5\n6", "1\n2\n3\nFOUR\n5\n6")
        assertEquals(1, d["added"])
        assertEquals(1, d["removed"])
        val lines = (d["lines"] as List<*>).map { (it as Map<*, *>)["t"].toString() + (it as Map<*, *>)["text"] }
        assertEquals(listOf(" 2", " 3", "-4", "+FOUR", " 5", " 6"), lines)
    }

    fun testNewFileDiffIsAllAdded() {
        val d = DiffLines.summarize("/new.ts", null, "a\nb")
        assertEquals(true, d["isNew"])
        assertEquals(2, d["added"])
    }

    fun testLaunchCommandRunsCmdShimOnWindows() {
        assertEquals(listOf("copilot", "--acp", "--stdio", "--add-dir", "/x"), AcpLaunch.command("copilot", listOf("/x"), windows = false))
        assertEquals(listOf("cmd.exe", "/d", "/c", "copilot", "--acp", "--stdio"), AcpLaunch.command("copilot", emptyList(), windows = true))
        assertEquals(listOf("C:\\bin\\copilot.exe", "--acp", "--stdio"), AcpLaunch.command("C:\\bin\\copilot.exe", emptyList(), windows = true))
    }
}

class AcpSessionTest {
    private fun session(agent: FakeAgent, changes: CopyOnWriteArrayList<Long>? = null) =
        AcpSession(agent.clientInput, agent.clientOutput, onChange = { changes?.add(1) })

    fun testStreamsAReplyWithToolCallAndDiff() {
        val agent = FakeAgent()
        val s = session(agent)
        s.start("/w", null)
        waitFor("ready") { s.transcript.state == ChatState.READY }
        assertEquals("s1", s.sessionId)
        assertEquals(null, s.send("hi"))
        waitFor("turn end") { s.transcript.state == ChatState.READY && s.transcript.itemCount() >= 3 }
        val items = s.transcript.snapshot()["items"] as List<*>
        assertEquals(listOf("user", "agent", "tool"), items.map { (it as Map<*, *>)["kind"] })
        assertEquals("Hello", (items[1] as Map<*, *>)["text"])
        val tool = items[2] as Map<*, *>
        assertEquals("completed", tool["status"])
        assertEquals(1, ((tool["diffs"] as List<*>)[0] as Map<*, *>)["added"])
        s.close()
        agent.close()
    }

    fun testCannotSendWhileWorking() {
        val agent = FakeAgent()
        val s = session(agent)
        s.start("/w", null)
        waitFor("ready") { s.transcript.state == ChatState.READY }
        s.transcript.state = ChatState.WORKING
        check(s.send("again") != null, "second message while working should be refused")
        s.close()
        agent.close()
    }

    fun testPermissionRequestWaitsForTheUser() {
        val agent = FakeAgent()
        val s = session(agent)
        s.start("/w", null)
        waitFor("ready") { s.transcript.state == ChatState.READY }
        s.send("please perm")
        waitFor("waiting") { s.transcript.state == ChatState.WAITING }
        val tool = (s.transcript.snapshot()["items"] as List<*>).map { it as Map<*, *> }.first { it["kind"] == "tool" }
        assertEquals("p1", (tool["permission"] as Map<*, *>)["requestId"])
        s.answer("p1", "allow-once")
        waitFor("finish") { s.transcript.state == ChatState.READY }
        val answer = agent.received.first { it["id"] == "p1" }
        assertEquals("selected", answer.obj("result")!!.obj("outcome")!!.str("outcome"))
        assertEquals("allow-once", answer.obj("result")!!.obj("outcome")!!.str("optionId"))
        s.close()
        agent.close()
    }

    fun testCancelAnswersPendingPermissionAsCancelled() {
        val agent = FakeAgent()
        val s = session(agent)
        s.start("/w", null)
        waitFor("ready") { s.transcript.state == ChatState.READY }
        s.send("perm")
        waitFor("waiting") { s.transcript.state == ChatState.WAITING }
        s.cancel()
        waitFor("cancel sent") { agent.received.any { it.str("method") == "session/cancel" } }
        assertEquals("cancelled", agent.received.first { it["id"] == "p1" }.obj("result")!!.obj("outcome")!!.str("outcome"))
        s.close()
        agent.close()
    }

    fun testResumeReplaysHistory() {
        val agent = FakeAgent()
        val s = session(agent)
        s.start("/w", "old-session")
        waitFor("ready") { s.transcript.state == ChatState.READY }
        assertEquals("old-session", s.sessionId)
        val items = s.transcript.snapshot()["items"] as List<*>
        assertEquals(listOf("user", "agent"), items.map { (it as Map<*, *>)["kind"] })
        s.close()
        agent.close()
    }

    fun testFailedResumeFallsBackToNewSession() {
        val agent = FakeAgent()
        val s = session(agent)
        s.start("/w", "bad")
        waitFor("ready") { s.transcript.state == ChatState.READY }
        assertEquals("s1", s.sessionId)
        val items = (s.transcript.snapshot()["items"] as List<*>).map { it as Map<*, *> }
        check(items.any { it["kind"] == "notice" }, "a notice should explain the fresh session")
        assertEquals(0, items.count { it["kind"] == "agent" })
        s.close()
        agent.close()
    }

    fun testAgentExitMarksTheSessionStopped() {
        val agent = FakeAgent()
        val s = session(agent)
        s.start("/w", null)
        waitFor("ready") { s.transcript.state == ChatState.READY }
        agent.close()
        waitFor("stopped") { s.transcript.state == ChatState.STOPPED }
        s.close()
    }
}

class ChatStatusTest {
    private fun task() = switchyard.core.SwitchTask("t1", "w", "T-1", "x", "t-1", "switchyard/t-1", "r", emptyList())

    fun testChatStatesMapToTaskStatuses() {
        assertEquals(switchyard.core.TaskStatus.WORKING, switchyard.chat.ChatStatus.toTaskStatus(ChatState.WORKING))
        assertEquals(switchyard.core.TaskStatus.WAITING, switchyard.chat.ChatStatus.toTaskStatus(ChatState.READY))
        assertEquals(switchyard.core.TaskStatus.WAITING, switchyard.chat.ChatStatus.toTaskStatus(ChatState.WAITING))
        assertEquals(switchyard.core.TaskStatus.ERROR, switchyard.chat.ChatStatus.toTaskStatus(ChatState.ERROR))
        assertEquals(null, switchyard.chat.ChatStatus.toTaskStatus(ChatState.STOPPED))
    }

    fun testChatStatusBeatsPollingAndReportsItsSource() {
        val tracker = switchyard.status.StatusTracker()
        tracker.chatStatus("t1", switchyard.core.TaskStatus.WORKING)
        assertEquals(switchyard.core.TaskStatus.WORKING, tracker.statusOf(task()))
        assertEquals(switchyard.status.StatusSource.CHAT, tracker.source("t1"))
        tracker.chatStatus("t1", null)
        assertEquals(switchyard.core.TaskStatus.STOPPED, tracker.statusOf(task()))
        assertEquals(switchyard.status.StatusSource.POLLING, tracker.source("t1"))
    }
}

class AgentsTest {
    fun testClaudeAcpCommandIsSplitAndWrappedOnWindows() {
        val unix = switchyard.core.Agents.acpCommand("claude", "copilot", "npx -y @agentclientprotocol/claude-agent-acp", listOf("/x"), windows = false)
        assertEquals(listOf("npx", "-y", "@agentclientprotocol/claude-agent-acp"), unix)
        val win = switchyard.core.Agents.acpCommand("claude", "copilot", "npx -y @agentclientprotocol/claude-agent-acp", emptyList(), windows = true)
        assertEquals(listOf("cmd.exe", "/d", "/c", "npx", "-y", "@agentclientprotocol/claude-agent-acp"), win)
    }

    fun testBlankClaudeCommandFallsBackToDefault() {
        assertEquals(listOf("npx", "-y", "@agentclientprotocol/claude-agent-acp"), switchyard.core.Agents.acpCommand("claude", "copilot", " ", emptyList(), false))
    }

    fun testCopilotStillGetsAddDirArguments() {
        assertEquals(listOf("copilot", "--acp", "--stdio", "--add-dir", "/o"), switchyard.core.Agents.acpCommand("copilot", "copilot", "ignored", listOf("/o"), false))
    }

    fun testUnknownAgentMeansCopilot() {
        assertEquals("copilot", switchyard.core.Agents.normalize(null))
        assertEquals("copilot", switchyard.core.Agents.normalize("gemini"))
        assertEquals("claude", switchyard.core.Agents.normalize("claude"))
    }

    fun testQuotedPartsStayTogether() {
        assertEquals(listOf("C:\\Program Files\\x\\acp.exe", "--flag", "a b"), switchyard.core.Agents.splitCommand("\"C:\\Program Files\\x\\acp.exe\" --flag 'a b'"))
    }

    fun testTerminalExeFollowsTheAgent() {
        assertEquals("copilot", switchyard.core.Agents.terminalExe("copilot", "copilot", "claude"))
        assertEquals("claude", switchyard.core.Agents.terminalExe("claude", "copilot", "claude"))
    }

    fun testContextMessageListsOtherWorktrees() {
        val m = switchyard.core.Agents.contextMessage("switchyard/tb-1", listOf(Triple("shop-web", "/w/web", true), Triple("shop-api", "/w/api", false), Triple("shop-db", "/w/db", false)))
        check(m.contains("- shop-api: /w/api") && m.contains("- shop-db: /w/db") && m.contains("- shop-web: /w/web (your working directory)"), "paths missing: $m")
        check(m.contains("switchyard/tb-1"), "branch missing")
        assertEquals("", switchyard.core.Agents.contextMessage("b", listOf(Triple("only", "/w/only", true))))
    }

    fun testSessionPrefixIsSentButNotShownInTheChat() {
        val agent = FakeAgent()
        val s = AcpSession(agent.clientInput, agent.clientOutput, onChange = {})
        s.start("/w", null)
        waitFor("ready") { s.transcript.state == ChatState.READY }
        s.send("hello", "CONTEXT\n")
        waitFor("turn end") { s.transcript.state == ChatState.READY && s.transcript.itemCount() >= 3 }
        val shown = ((s.transcript.snapshot()["items"] as List<*>)[0] as Map<*, *>)["text"]
        assertEquals("hello", shown)
        val sent = agent.received.first { it.str("method") == "session/prompt" }.obj("params")!!["prompt"] as List<*>
        assertEquals("CONTEXT\nhello", (sent[0] as Map<*, *>)["text"])
        s.close()
        agent.close()
    }

    fun testRegistryKeepsTheAgentAndDefaultsOldFilesToCopilot() {
        val t = switchyard.core.SwitchTask("t", "w", "T-1", "x", "t-1", "b", "r", emptyList(), agent = "claude")
        val json = switchyard.core.RegistryCodec.toJson(switchyard.core.Registry(tasks = listOf(t)))
        assertEquals("claude", switchyard.core.RegistryCodec.fromJson(json).tasks.single().agent)
        val old = json.lines().filterNot { it.contains("\"agent\"") }.joinToString("\n")
        assertEquals("copilot", switchyard.core.RegistryCodec.fromJson(old).tasks.single().agent)
    }
}

class ReadOnlyGuardTest {
    private val roots = listOf("C:\\repos\\shop-db")
    private fun edit(path: String, kind: String = "edit") = linkedMapOf<String, Any?>("kind" to kind, "locations" to listOf(linkedMapOf("path" to path)))

    fun testBlocksAnEditInsideAReadOnlyRepo() {
        assertEquals(roots[0], ReadOnlyGuard.blockedRoot(edit("C:\\repos\\shop-db\\migrations\\001.sql"), roots, windows = true))
        assertEquals(roots[0], ReadOnlyGuard.blockedRoot(edit("c:/repos/SHOP-DB/seed.sql", "delete"), roots, windows = true))
    }

    fun testLeavesOtherReposAndReadsAlone() {
        assertEquals(null, ReadOnlyGuard.blockedRoot(edit("C:\\repos\\shop-db-other\\x.sql"), roots, windows = true))
        assertEquals(null, ReadOnlyGuard.blockedRoot(edit("C:\\repos\\shop-api\\x.js"), roots, windows = true))
        assertEquals(null, ReadOnlyGuard.blockedRoot(edit("C:\\repos\\shop-db\\seed.sql", "read"), roots, windows = true))
    }

    fun testFindsPathsInDiffContentAndRawInput() {
        val viaDiff = linkedMapOf<String, Any?>("kind" to "edit", "content" to listOf(linkedMapOf("type" to "diff", "path" to "/r/db/a.sql", "newText" to "x")))
        assertEquals("/r/db", ReadOnlyGuard.blockedRoot(viaDiff, listOf("/r/db"), windows = false))
        val viaInput = linkedMapOf<String, Any?>("rawInput" to linkedMapOf("file_path" to "/r/db/b.sql"))
        assertEquals("/r/db", ReadOnlyGuard.blockedRoot(viaInput, listOf("/r/db"), windows = false))
    }

    fun testContextMessageTellsAboutTheDatabaseOnlyWhenEnabled() {
        val one = listOf(Triple("web", "/w/web", true))
        assertEquals("", switchyard.core.Agents.contextMessage("b", one, emptyList(), null))
        val m = switchyard.core.Agents.contextMessage("b", one, emptyList(), "shop-dev")
        check(m.contains("DATABASE") && m.contains("\"shop-dev\"") && m.contains("SELECT"), "database paragraph missing: $m")
    }

    fun testContextMessageNamesTheDesignFolder() {
        val m = switchyard.core.Agents.contextMessage("b", listOf(Triple("web", "/w/web", true)), emptyList(), null, "/d" to listOf("home.png", "nav/menu.png"))
        check(m.contains("DESIGN REFERENCES") && m.contains("/d") && m.contains("home.png, nav/menu.png"), "design paragraph missing: $m")
    }

    fun testContextMessageMarksReadOnlyRepos() {
        val m = switchyard.core.Agents.contextMessage("b", listOf(Triple("web", "/w/web", true)), listOf("db" to "/r/db"))
        check(m.contains("READ-ONLY") && m.contains("- db: /r/db"), "read-only repo missing: $m")
    }
}
