package switchyard

import switchyard.core.Json
import switchyard.core.RepoWorktree
import switchyard.core.SwitchTask
import switchyard.core.TaskStatus
import switchyard.status.EventInbox
import switchyard.status.HookEvent
import switchyard.status.HookEventParser
import switchyard.status.HookInstaller
import switchyard.status.HookStatusMapping
import switchyard.status.StatusSource
import switchyard.status.StatusTracker
import switchyard.status.TaskMatcher
import java.io.File
import java.util.concurrent.TimeUnit

private fun task(id: String = "t1", vararg worktrees: String, status: TaskStatus = TaskStatus.STOPPED) = SwitchTask(
    id, "w", "TB-1", "", "tb-1", "switchyard/tb-1", "r1",
    worktrees.mapIndexed { i, p -> RepoWorktree("r${i + 1}", p, "main") },
    status = status,
)

private fun ev(event: String, payload: Map<String, Any?> = emptyMap(), task: String? = null, pwd: String? = null) = HookEvent(event, task, pwd, payload)

class StatusEngineTest {
    fun testEventsMapToStatuses() {
        assertEquals(TaskStatus.WAITING, HookStatusMapping.statusFor(ev("sessionStart")))
        assertEquals(TaskStatus.WORKING, HookStatusMapping.statusFor(ev("userPromptSubmitted")))
        assertEquals(TaskStatus.WAITING, HookStatusMapping.statusFor(ev("agentStop")))
        assertEquals(TaskStatus.WAITING, HookStatusMapping.statusFor(ev("permissionRequest")))
        assertEquals(TaskStatus.WAITING, HookStatusMapping.statusFor(ev("notification", mapOf("notification_type" to "permission_prompt"))))
        assertEquals(null, HookStatusMapping.statusFor(ev("notification", mapOf("notification_type" to "shell_completed"))))
        assertEquals(TaskStatus.STOPPED, HookStatusMapping.statusFor(ev("sessionEnd")))
        assertEquals(null, HookStatusMapping.statusFor(ev("somethingNew")))
    }

    fun testOnlyNonRecoverableErrorsShowAsError() {
        assertEquals(null, HookStatusMapping.statusFor(ev("errorOccurred", mapOf("recoverable" to true))))
        assertEquals(null, HookStatusMapping.statusFor(ev("errorOccurred")))
        assertEquals(TaskStatus.ERROR, HookStatusMapping.statusFor(ev("errorOccurred", mapOf("recoverable" to false))))
    }

    fun testParserReadsHeaderAndPayloadAndNormalizesNames() {
        val e = HookEventParser.parse("{\"event\":\"Stop\",\"task\":\"t1\",\"pwd\":\"C:\\\\wt\"}\n{\"sessionId\":\"s-9\",\"cwd\":\"/x\"}\n")!!
        assertEquals("agentStop", e.event)
        assertEquals("t1", e.taskId)
        assertEquals("s-9", e.sessionId)
        assertEquals("/x", e.cwd)
        assertEquals("C:\\wt", e.pwd)
    }

    fun testParserKeepsTheEventWhenThePayloadIsBroken() {
        val e = HookEventParser.parse("{\"event\":\"agentStop\",\"task\":\"\",\"pwd\":\"/p\"}\n{ not json")!!
        assertEquals("agentStop", e.event)
        assertEquals(null, e.taskId)
        assertEquals("/p", e.cwd)
        assertEquals(null, HookEventParser.parse(""))
        assertEquals(null, HookEventParser.parse("garbage"))
    }

    fun testSessionIdFromEitherCasing() {
        assertEquals("a", ev("sessionStart", mapOf("sessionId" to "a")).sessionId)
        assertEquals("b", ev("sessionStart", mapOf("session_id" to "b")).sessionId)
    }

    fun testTaskMatchesByInheritedIdFirstThenByWorkingDirectory() {
        val root = Fixtures.tempDir()
        val a = task("a", File(root, "x.switchyard/one").path)
        val b = task("b", File(root, "y.switchyard/two").path, File(root, "z.switchyard/two").path)
        val tasks = listOf(a, b)
        assertEquals("b", TaskMatcher.match(tasks, ev("agentStop", task = "b", pwd = "/nowhere"))!!.id)
        assertEquals("a", TaskMatcher.match(tasks, ev("agentStop", pwd = File(root, "x.switchyard/one").path))!!.id)
        assertEquals("b", TaskMatcher.match(tasks, ev("agentStop", mapOf("cwd" to File(root, "z.switchyard/two/src").path)))!!.id)
        assertEquals(null, TaskMatcher.match(tasks, ev("agentStop", pwd = File(root, "x.switchyard/other").path)))
        assertEquals(null, TaskMatcher.match(tasks, ev("agentStop")))
    }

    fun testPollingFallbackShowsWorkingThenIdle() {
        var now = 1_000_000L
        val tracker = StatusTracker(now = { now }, quietAfterMs = 15_000)
        val t = task("t1")
        assertEquals(TaskStatus.STOPPED, tracker.statusOf(t))
        tracker.terminalOpened("t1")
        assertEquals(StatusSource.POLLING, tracker.source("t1"))
        assertEquals(TaskStatus.WORKING, tracker.statusOf(t))
        now += 16_000
        assertEquals(TaskStatus.IDLE, tracker.statusOf(t))
        tracker.activity("t1")
        assertEquals(TaskStatus.WORKING, tracker.statusOf(t))
    }

    fun testHooksTakeOverFromPollingOnceTheyArrive() {
        var now = 0L
        val tracker = StatusTracker(now = { now })
        val t = task("t1")
        tracker.terminalOpened("t1")
        assertEquals("s1", tracker.hookEvent("t1", ev("sessionStart", mapOf("sessionId" to "s1"))))
        assertEquals(StatusSource.HOOKS, tracker.source("t1"))
        now += 60_000 // quiet for a long time, but hooks say what is happening
        assertEquals(TaskStatus.WAITING, tracker.statusOf(t))
        tracker.hookEvent("t1", ev("userPromptSubmitted"))
        assertEquals(TaskStatus.WORKING, tracker.statusOf(t))
        tracker.hookEvent("t1", ev("agentStop"))
        assertEquals(TaskStatus.WAITING, tracker.statusOf(t))
        assertEquals("s1", tracker.sessionIdOf("t1"))
    }

    fun testClosingTheTerminalStopsTheTaskAndDoneIsSticky() {
        val tracker = StatusTracker()
        val t = task("t1")
        tracker.terminalOpened("t1")
        tracker.hookEvent("t1", ev("userPromptSubmitted"))
        tracker.terminalClosed("t1")
        assertEquals(TaskStatus.STOPPED, tracker.statusOf(t))
        assertEquals(TaskStatus.DONE, tracker.statusOf(task("t1", status = TaskStatus.DONE)))
    }

    fun testANewSessionForgetsTheOldSessionsHooks() {
        val tracker = StatusTracker()
        val t = task("t1")
        tracker.terminalOpened("t1")
        tracker.hookEvent("t1", ev("agentStop"))
        tracker.terminalClosed("t1")
        tracker.terminalOpened("t1")
        assertEquals(StatusSource.POLLING, tracker.source("t1"))
    }

    fun testANonRecoverableErrorSticksUntilNextPrompt() {
        val tracker = StatusTracker()
        val t = task("t1")
        tracker.terminalOpened("t1")
        tracker.hookEvent("t1", ev("errorOccurred", mapOf("recoverable" to false)))
        assertEquals(TaskStatus.ERROR, tracker.statusOf(t))
        tracker.hookEvent("t1", ev("userPromptSubmitted"))
        assertEquals(TaskStatus.WORKING, tracker.statusOf(t))
    }
}

class HookFilesTest {
    private fun installer(): HookInstaller {
        val root = Fixtures.tempDir()
        return HookInstaller(File(root, "copilot").toPath(), File(root, "switchyard").toPath())
    }

    private fun shAvailable(): Boolean = try {
        ProcessBuilder("sh", "-c", "exit 0").start().waitFor(5, TimeUnit.SECONDS)
    } catch (e: java.io.IOException) {
        false
    }

    private fun runHook(script: File, event: String, workDir: File, env: Map<String, String>, stdin: String?): Int {
        val pb = ProcessBuilder("sh", script.path, event).directory(workDir)
        pb.environment().remove("SWITCHYARD_TASK")
        pb.environment().putAll(env)
        val p = pb.start()
        if (stdin != null) p.outputStream.use { it.write(stdin.toByteArray()) } else p.outputStream.close()
        check(p.waitFor(20, TimeUnit.SECONDS), "hook timed out")
        return p.exitValue()
    }

    fun testConfigIsValidHookJsonForEveryEventWithBothShells() {
        val i = installer()
        val cfg = Json.parse(i.configJson()) as Map<*, *>
        assertEquals(1L, cfg["version"])
        val hooks = cfg["hooks"] as Map<*, *>
        assertEquals(setOf("sessionStart", "sessionEnd", "userPromptSubmitted", "agentStop", "notification", "errorOccurred", "permissionRequest"), hooks.keys)
        for ((event, list) in hooks) {
            val h = (list as List<*>).single() as Map<*, *>
            assertEquals("command", h["type"])
            check((h["bash"] as String).endsWith(" $event"), "bash command must pass the event name")
            check((h["powershell"] as String).endsWith(" $event"), "powershell command must pass the event name")
            check((h["bash"] as String).contains(i.bashScript.toString()))
            check((h["powershell"] as String).contains("-File"))
        }
    }

    fun testInstallWritesFilesAndUninstallRemovesExactlyThose() {
        val i = installer()
        check(!i.isInstalled())
        val preview = i.files()
        check(preview.none { java.nio.file.Files.exists(it.path) }, "preview must not write anything")
        i.install()
        check(i.isInstalled())
        check(i.bashScript.toFile().canExecute(), "emit.sh should be executable")
        check(java.nio.file.Files.isDirectory(i.eventsDir))
        // a hook file of the user's own must survive
        val other = i.configFile.resolveSibling("mine.json")
        java.nio.file.Files.writeString(other, "{}")
        i.uninstall()
        check(!i.isInstalled())
        check(java.nio.file.Files.exists(other), "uninstall must not touch the user's own hooks")
        check(!java.nio.file.Files.exists(i.configFile) && !java.nio.file.Files.exists(i.bashScript) && !java.nio.file.Files.exists(i.powershellScript))
    }

    fun testReinstallingOverAnOlderVersionCountsAsNotInstalledUntilUpdated() {
        val i = installer()
        i.install()
        java.nio.file.Files.writeString(i.configFile, "{\"version\":1,\"hooks\":{}}")
        check(!i.isInstalled(), "stale content should not count as installed")
        i.install()
        check(i.isInstalled())
    }

    fun testDisableAllHooksIsDetected() {
        val i = installer()
        check(!i.hooksDisabledBySettings())
        java.nio.file.Files.createDirectories(i.copilotHome)
        java.nio.file.Files.writeString(i.copilotHome.resolve("settings.json"), "{\"disableAllHooks\": true}")
        check(i.hooksDisabledBySettings())
    }

    fun testQuoting() {
        assertEquals("'it'\\''s'", HookInstaller.shQuote("it's"))
        assertEquals("'it''s'", HookInstaller.psQuote("it's"))
    }

    fun testShellScriptWritesAnEventForASwitchyardSession() {
        if (!shAvailable()) return println("    (skipped: no sh on PATH)")
        val i = installer()
        i.install()
        val work = Fixtures.tempDir()
        val events = File(work, "events")
        val code = runHook(i.bashScript.toFile(), "agentStop", work, mapOf("SWITCHYARD_TASK" to "t-1", "SWITCHYARD_EVENTS_DIR" to events.path), "{\"sessionId\":\"s1\",\"cwd\":\"/w\",\"stopReason\":\"end_turn\"}")
        assertEquals(0, code)
        val got = EventInbox(events.toPath()).drain()
        assertEquals(1, got.size)
        assertEquals("agentStop", got[0].event)
        assertEquals("t-1", got[0].taskId)
        assertEquals("s1", got[0].sessionId)
        assertEquals(work.canonicalFile.path, File(got[0].pwd!!).canonicalFile.path)
        assertEquals(0, events.listFiles()!!.size, "inbox should delete what it read")
    }

    fun testShellScriptIgnoresSessionsSwitchyardDidNotStart() {
        if (!shAvailable()) return println("    (skipped: no sh on PATH)")
        val i = installer()
        i.install()
        val work = Fixtures.tempDir()
        val events = File(work, "events")
        runHook(i.bashScript.toFile(), "agentStop", work, mapOf("SWITCHYARD_EVENTS_DIR" to events.path), "{\"sessionId\":\"s1\"}")
        check(!events.exists() || events.listFiles()!!.isEmpty(), "no event expected for a foreign session")
    }

    fun testShellScriptRecognisesASwitchyardWorktreeWithoutTheEnvironmentVariable() {
        if (!shAvailable()) return println("    (skipped: no sh on PATH)")
        val i = installer()
        i.install()
        val work = File(Fixtures.tempDir(), "orders.switchyard/tb-1").also { it.mkdirs() }
        val events = File(Fixtures.tempDir(), "events")
        runHook(i.bashScript.toFile(), "sessionStart", work, mapOf("SWITCHYARD_EVENTS_DIR" to events.path), "{\"sessionId\":\"s2\"}")
        val got = EventInbox(events.toPath()).drain()
        assertEquals(1, got.size)
        assertEquals("s2", got[0].sessionId)
    }

    fun testShellScriptNeverKeepsPromptText() {
        if (!shAvailable()) return println("    (skipped: no sh on PATH)")
        val i = installer()
        i.install()
        val work = Fixtures.tempDir()
        val events = File(work, "events")
        runHook(i.bashScript.toFile(), "userPromptSubmitted", work, mapOf("SWITCHYARD_TASK" to "t", "SWITCHYARD_EVENTS_DIR" to events.path), "{\"prompt\":\"my secret prompt\"}")
        val raw = events.listFiles()!!.single().readText()
        check(!raw.contains("secret"), "prompt text must not be written: $raw")
        assertEquals("userPromptSubmitted", EventInbox(events.toPath()).drain().single().event)
    }

    fun testShellScriptEscapesWindowsStylePathsAndQuotes() {
        if (!shAvailable()) return println("    (skipped: no sh on PATH)")
        val i = installer()
        i.install()
        val work = File(Fixtures.tempDir(), "we\"ird\\dir").also { it.mkdirs() }
        val events = File(Fixtures.tempDir(), "events")
        runHook(i.bashScript.toFile(), "sessionStart", work, mapOf("SWITCHYARD_TASK" to "t", "SWITCHYARD_EVENTS_DIR" to events.path), "{}")
        val e = EventInbox(events.toPath()).drain().single()
        assertEquals(work.canonicalFile.path, File(e.pwd!!).canonicalFile.path)
    }

    fun testInboxDeliversInOrderAndSkipsGarbage() {
        val dir = Fixtures.tempDir()
        File(dir, "1-a.evt").writeText("{\"event\":\"sessionStart\",\"task\":\"t\",\"pwd\":\"\"}\n")
        File(dir, "2-b.evt").writeText("not an event")
        File(dir, "3-c.evt").writeText("{\"event\":\"agentStop\",\"task\":\"t\",\"pwd\":\"\"}\n")
        File(dir, ".4-d.tmp").writeText("half written")
        val got = EventInbox(dir.toPath()).drain()
        assertEquals(listOf("sessionStart", "agentStop"), got.map { it.event })
        check(File(dir, ".4-d.tmp").exists(), "a fresh temp file belongs to a writer still working")
        assertEquals(0, dir.listFiles()!!.count { it.name.endsWith(".evt") })
    }
}
