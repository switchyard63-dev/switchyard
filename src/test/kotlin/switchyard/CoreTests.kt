package switchyard

import switchyard.core.CopilotCommand
import switchyard.core.Json
import switchyard.core.Naming
import switchyard.core.Registry
import switchyard.core.RegistryCodec
import switchyard.core.RegistryStore
import switchyard.core.Repo
import switchyard.core.RepoWorktree
import switchyard.core.ShellKind
import switchyard.core.SwitchTask
import switchyard.core.TaskStatus
import switchyard.core.Workspace
import java.io.File

class NamingTest {
    fun testSlugifyLowercasesAndHyphenates() {
        assertEquals("tb-142-add-login", Naming.slugify("TB-142 Add Login!"))
        assertEquals("fix-the-api", Naming.slugify("  Fix   the__API  "))
    }

    fun testSlugifyNeverEmptyAndIsBounded() {
        assertEquals("task", Naming.slugify("!!!"))
        assertEquals("task", Naming.slugify(""))
        val long = Naming.slugify("a".repeat(200))
        check(long.length <= 48, "slug too long: ${long.length}")
    }

    fun testBranchName() {
        assertEquals("switchyard/tb-1", Naming.branchName("tb-1"))
    }

    fun testWorktreePathIsNextToTheMainCheckout() {
        val repo = File(Fixtures.tempDir(), "orders-api")
        val path = Naming.worktreePath(repo.path, "tb-1").toFile()
        assertEquals("tb-1", path.name)
        assertEquals("orders-api.switchyard", path.parentFile.name)
        assertEquals(repo.absoluteFile.parentFile.path, path.parentFile.parentFile.path)
    }

    fun testPortOffsetsAreUniqueMultiplesOfOneHundred() {
        assertEquals(100, Naming.allocatePortOffset(emptyList()))
        assertEquals(200, Naming.allocatePortOffset(listOf(100)))
        assertEquals(100, Naming.allocatePortOffset(listOf(200, 300)))
        val a = Naming.allocatePortOffset(listOf(100, 200, 300))
        assertEquals(400, a)
    }

    fun testTaskEnvironmentExportsEveryWorktree() {
        val ws = Workspace("w", "Board", listOf(Repo("r1", "web-ui", "/x/web-ui"), Repo("r2", "orders api", "/x/orders")))
        val task = SwitchTask(
            "t1", "w", "TB-1", "t", "tb-1", "switchyard/tb-1", "r1",
            listOf(RepoWorktree("r1", "/wt/web-ui", "main"), RepoWorktree("r2", "/wt/orders", "main")),
            portOffset = 300,
        )
        val env = Naming.taskEnvironment(task, ws)
        assertEquals("t1", env["SWITCHYARD_TASK"])
        assertEquals("300", env["SWITCHYARD_PORT_OFFSET"])
        assertEquals("/wt/web-ui", env["SWITCHYARD_REPO_WEB_UI"])
        assertEquals("/wt/orders", env["SWITCHYARD_REPO_ORDERS_API"])
    }

    fun testShellKindFromPath() {
        assertEquals(ShellKind.POWERSHELL, ShellKind.fromPath("C:\\Program Files\\PowerShell\\7\\pwsh.exe"))
        assertEquals(ShellKind.POWERSHELL, ShellKind.fromPath("C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe"))
        assertEquals(ShellKind.CMD, ShellKind.fromPath("C:\\Windows\\System32\\cmd.exe"))
        assertEquals(ShellKind.POSIX, ShellKind.fromPath("/bin/zsh"))
        assertEquals(ShellKind.POSIX, ShellKind.fromPath(null))
    }

    fun testCopilotCommandQuotesPathsPerShell() {
        val dirs = listOf("C:\\code\\orders api.switchyard\\tb-1", "C:\\code\\it's")
        assertEquals(
            "copilot --add-dir 'C:\\code\\orders api.switchyard\\tb-1' --add-dir 'C:\\code\\it''s'",
            CopilotCommand.build("copilot", dirs, ShellKind.POWERSHELL),
        )
        assertEquals(
            "copilot --add-dir 'C:\\code\\orders api.switchyard\\tb-1' --add-dir 'C:\\code\\it'\\''s'",
            CopilotCommand.build("copilot", dirs, ShellKind.POSIX),
        )
        assertEquals(
            "copilot --add-dir \"C:\\code\\orders api.switchyard\\tb-1\" --add-dir \"C:\\code\\it's\"",
            CopilotCommand.build("copilot", dirs, ShellKind.CMD),
        )
    }

    fun testCopilotCommandResumeVariants() {
        assertEquals("copilot", CopilotCommand.build("copilot", emptyList(), ShellKind.POSIX))
        assertEquals("copilot --resume", CopilotCommand.build("copilot", emptyList(), ShellKind.POSIX, ""))
        assertEquals("copilot --resume 'abc-123'", CopilotCommand.build("copilot", emptyList(), ShellKind.POSIX, "abc-123"))
    }

    fun testCopilotCommandQuotedExecutableInPowerShellUsesCallOperator() {
        val cmd = CopilotCommand.build("C:\\Program Files\\nodejs\\copilot.cmd", emptyList(), ShellKind.POWERSHELL)
        assertEquals("& 'C:\\Program Files\\nodejs\\copilot.cmd'", cmd)
    }
}

class JsonTest {
    fun testParsesNestedStructures() {
        val v = Json.parse("""{"a":[1,2.5,true,null,"x\n\u0041"],"b":{"c":"d"}}""") as Map<*, *>
        val a = v["a"] as List<*>
        assertEquals(1L, a[0])
        assertEquals(2.5, a[1])
        assertEquals(true, a[2])
        assertEquals(null, a[3])
        assertEquals("x\nA", a[4])
        assertEquals("d", (v["b"] as Map<*, *>)["c"])
    }

    fun testWriteThenParseRoundTrips() {
        val original = linkedMapOf<String, Any?>("name" to "quote\" back\\slash tab\t", "n" to 3, "list" to listOf(1, "two", null, false), "empty" to emptyMap<String, Any?>())
        val text = Json.write(original, pretty = true)
        val back = Json.parse(text) as Map<*, *>
        assertEquals("quote\" back\\slash tab\t", back["name"])
        assertEquals(3L, back["n"])
        assertEquals(listOf(1L, "two", null, false), back["list"])
    }

    fun testRejectsGarbage() {
        assertThrows<Json.ParseException> { Json.parse("{") }
        assertThrows<Json.ParseException> { Json.parse("{} x") }
        assertEquals(null, Json.parseObjectOrNull("not json"))
        assertEquals(null, Json.parseObjectOrNull("[1,2]"))
    }

    fun testWindowsPathsSurvive() {
        val text = Json.write(mapOf("p" to "C:\\Users\\dev\\repo"))
        assertEquals("C:\\Users\\dev\\repo", (Json.parse(text) as Map<*, *>)["p"])
    }
}

class RegistryTest {
    private fun sample(): Registry {
        val repos = listOf(
            Repo("r1", "web-ui", "C:\\code\\web-ui", "main"),
            Repo("r2", "orders-api", "C:\\code\\orders-api", "develop"),
            Repo("r3", "billing-api", "C:\\code\\billing-api"),
            Repo("r4", "db", "C:\\code\\db"),
        )
        val tasks = listOf(
            SwitchTask(
                "t1", "w1", "TB-142", "Add login", "tb-142", "switchyard/tb-142", "r1",
                listOf(RepoWorktree("r1", "C:\\code\\web-ui.switchyard\\tb-142", "main"), RepoWorktree("r2", "C:\\code\\orders-api.switchyard\\tb-142", "develop", merged = true)),
                status = TaskStatus.WORKING, createdAt = 1700000000000, portOffset = 100, agentSessionId = "sess-1", mergeOrder = listOf("r2", "r1"),
            ),
            SwitchTask("t2", "w1", "TB-150", "", "tb-150", "switchyard/tb-150", "r3", listOf(RepoWorktree("r3", "C:\\code\\billing-api.switchyard\\tb-150", "main")), status = TaskStatus.STOPPED),
        )
        return Registry(workspaces = listOf(Workspace("w1", "Ticket board", repos)), tasks = tasks)
    }

    fun testRoundTripsAWorkspaceWithFourReposAndTwoTasks() {
        val r = sample()
        assertEquals(r, RegistryCodec.fromJson(RegistryCodec.toJson(r)))
    }

    fun testToleratesUnknownAndMissingFields() {
        val text = """{"version":1,"futureThing":{"x":1},"workspaces":[{"id":"w","repos":[{"id":"r","path":"/p","extra":true}]}],"tasks":[{"id":"t","slug":"s","status":"WHATEVER"}]}"""
        val r = RegistryCodec.fromJson(text)
        assertEquals("w", r.workspaces[0].name)
        assertEquals("main", r.workspaces[0].repos[0].defaultBranch)
        assertEquals(TaskStatus.STOPPED, r.tasks[0].status)
        assertEquals("switchyard/s", r.tasks[0].branch)
    }

    fun testCorruptFileGivesAnEmptyRegistry() {
        val dir = Fixtures.tempDir()
        val file = File(dir, "registry.json")
        file.writeText("{ this is not json")
        assertEquals(Registry(), RegistryStore(file.toPath()).load())
    }

    fun testSaveAndLoadSurviveARestart() {
        val dir = Fixtures.tempDir()
        val path = File(dir, "nested/registry.json").toPath()
        RegistryStore(path).save(sample())
        assertEquals(sample(), RegistryStore(path).load())
        check(!File(dir, "nested/registry.json.tmp").exists(), "temp file left behind")
    }
}
