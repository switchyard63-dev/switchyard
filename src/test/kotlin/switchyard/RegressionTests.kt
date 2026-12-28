package switchyard

import java.io.File
import switchyard.core.TaskStatus
import switchyard.core.Repo
import switchyard.core.RepoWorktree
import switchyard.core.Registry
import switchyard.core.RegistryCodec
import switchyard.core.RegistryStore
import switchyard.core.SwitchTask
import switchyard.core.Workspace
import switchyard.core.AgentDocs
import switchyard.core.ProgressFiles
import switchyard.core.ProgressRoot
import switchyard.core.RunDetect
import switchyard.core.RunPlanner
import switchyard.core.RunPorts
import switchyard.git.FolderKind
import switchyard.git.RepoSetup

/** Each test here pins a bug that was found by hand once, so it cannot come back unnoticed. */
class RunPlannerTests {
    private fun tmp(): File = java.nio.file.Files.createTempDirectory("rp").toFile()

    /** Bug: "ng serve" ran in a worktree whose Angular app sits in a subfolder, so Angular found no project. */
    fun testSeveralRunCommandsSplitOnLinesAndSemicolonsAndChainInOrder() {
        check(RunPlanner.split("pnpm build; pnpm run dev") == listOf("pnpm build", "pnpm run dev"))
        check(RunPlanner.split("a\n\n# note\nb ; c") == listOf("a", "b", "c"))
        check(RunPlanner.split("echo \"x;y\"") == listOf("echo \"x;y\""))
        val root = java.nio.file.Files.createTempDirectory("sy").toFile()
        java.io.File(root, "package.json").writeText("{}"); java.io.File(root, "node_modules").mkdir()
        val p = RunPlanner.planAll(root, emptyList(), listOf("pnpm build", "pnpm run dev"), windows = false)
        check(p.command == "pnpm build && pnpm run dev") { p.command }
        val w = RunPlanner.planAll(root, emptyList(), listOf("pnpm build", "pnpm run dev"), windows = true)
        check(w.command == "cmd /c \"pnpm build && pnpm run dev\"") { w.command }
        check(RunPlanner.planAll(root, emptyList(), listOf("pnpm run dev"), windows = true).command == "pnpm run dev")
    }

    fun testSetupCommandsComeFirstAndAnInstallIsNotAddedTwice() {
        val root = java.nio.file.Files.createTempDirectory("sy").toFile()
        java.io.File(root, "package.json").writeText("{}"); java.io.File(root, "pnpm-lock.yaml").writeText("")
        // node_modules is missing, so each node command would add its own install; the setup line is that install.
        val p = RunPlanner.planAll(root, listOf("pnpm install"), listOf("pnpm build", "pnpm run dev"), windows = false)
        check(p.command == "pnpm install && pnpm build && pnpm run dev") { p.command }
        // Without setup the automatic install is still added, once.
        val q = RunPlanner.planAll(root, emptyList(), listOf("pnpm build", "pnpm run dev"), windows = false)
        check(q.command == "pnpm install && pnpm build && pnpm run dev") { q.command }
        check(RunPlanner.planAll(root, emptyList(), emptyList(), windows = false).error != null)
    }

    fun testSetupDoneAndSetupCommandSurviveARestart() {
        val repo = Repo("r1", "web", "/w", "main", "", "pnpm run dev", "", "pnpm install")
        val task = SwitchTask("t1", "w1", "T-1", "", "t-1", "switchyard/t-1", "r1", listOf(RepoWorktree("r1", "/wt", "main", setupDone = true)))
        val reg = Registry(workspaces = listOf(Workspace("w1", "ws", listOf(repo))), tasks = listOf(task))
        val back = RegistryCodec.fromJson(RegistryCodec.toJson(reg))
        check(back.workspaces[0].repos[0].setupCommand == "pnpm install")
        check(back.tasks[0].worktrees[0].setupDone)
    }

    fun testAngularAppInASubfolderRunsThereNotInTheRoot() {
        val root = tmp(); val app = File(root, "tiny-app").also { it.mkdirs() }
        File(app, "package.json").writeText("""{"scripts":{"start":"ng serve"}}"""); File(app, "angular.json").writeText("{}"); File(app, "node_modules").mkdirs()
        val p = RunPlanner.plan(root, "npm start", windows = false)
        check(p.error == null && p.cwd == app && p.command == "npm start") { p.toString() }
    }

    fun testDetectFindsTheProjectInASubfolderToo() {
        val root = tmp(); val app = File(root, "web").also { it.mkdirs() }
        File(app, "package.json").writeText("""{"scripts":{"start":"ng serve"},"devDependencies":{"@angular/cli":"21"}}""")
        val g = RunDetect.detect(root)!!
        check(g.command == "npm start" && g.url == "http://localhost:4200") { g.toString() }
    }

    /** Bug: a fresh worktree has no node_modules, so the dev server was not even installed. */
    fun testMissingNodeModulesIsInstalledFirst() {
        val root = tmp(); File(root, "package.json").writeText("""{"scripts":{"start":"ng serve"}}""")
        check(RunPlanner.plan(root, "npm start", windows = false).command == "npm install && npm start")
        File(root, "pnpm-lock.yaml").writeText("")
        check(RunPlanner.plan(root, "npm start", windows = false).command == "pnpm install && npm start")
    }

    /** Windows PowerShell 5 has no &&, so the chain goes through cmd. */
    fun testWindowsChainsThroughCmd() {
        val root = tmp(); File(root, "package.json").writeText("{}")
        val c = RunPlanner.plan(root, "npm start", windows = true).command
        check(c == "cmd /c \"npm install && npm start\"") { c }
    }

    fun testInstalledProjectIsRunAsIs() {
        val root = tmp(); File(root, "package.json").writeText("{}"); File(root, "node_modules").mkdirs()
        check(RunPlanner.plan(root, "npm run dev", windows = false).command == "npm run dev")
    }

    /** "ng" is normally not on the PATH. */
    fun testBareNgGoesThroughNpx() {
        val root = tmp(); File(root, "package.json").writeText("{}"); File(root, "angular.json").writeText("{}"); File(root, "node_modules").mkdirs()
        check(RunPlanner.plan(root, "ng serve", windows = false).command == "npx ng serve")
    }

    /** Bug: the error said nothing useful when the worktree (a clean checkout) lacked the project. */
    fun testNoProjectGivesAnExplanationNotACrash() {
        val p = RunPlanner.plan(tmp(), "npm start", windows = false)
        check(p.cwd == null && p.error!!.contains("package.json") && p.error!!.contains("uncommitted")) { p.toString() }
    }

    fun testNodeModulesAndHiddenFoldersAreNotSearched() {
        val root = tmp()
        File(root, "node_modules/pkg").mkdirs(); File(root, "node_modules/pkg/package.json").writeText("{}")
        File(root, ".git/x").mkdirs(); File(root, ".git/x/package.json").writeText("{}")
        check(RunPlanner.plan(root, "npm start", windows = false).error != null)
    }

    fun testDotnetRunsWhereTheProjectIs() {
        val root = tmp(); val api = File(root, "Api").also { it.mkdirs() }; File(api, "Api.csproj").writeText("<Project/>")
        check(RunPlanner.plan(root, "dotnet run", windows = false).cwd == api)
    }

    fun testOtherCommandsRunInTheWorktreeRoot() {
        val root = tmp()
        check(RunPlanner.plan(root, "python manage.py runserver", windows = false).cwd == root)
    }
}

class AgentDocsTests {
    private fun keep(vararg p: String) = AgentDocs.dropHtmlNoise(p.toList()) { it }

    fun testMarkdownAndImagesAreDocumentsCodeIsNot() {
        check(AgentDocs.isDocument("docs/PLAN.md") && AgentDocs.isDocument("a/b.PNG") && AgentDocs.isDocument("x.pdf"))
        check(!AgentDocs.isDocument("src/app.ts") && !AgentDocs.isDocument("Makefile"))
    }

    fun testIndexAndHomeHtmlAreDropped() {
        check(keep("index.html", "NOTES.md") == listOf("NOTES.md"))
        check(keep("src/Home.html") .isEmpty())
    }

    fun testALoneSpecificHtmlFileStays() = check(keep("report.html", "a.md") == listOf("report.html", "a.md"))

    fun testSeveralHtmlFilesAreAllDropped() = check(keep("a.html", "b.html", "c.md") == listOf("c.md"))
}

/** Two Tasks run the same Repo (and each its API) at once, so every run needs its own port. */
class RunPortsTests {
    private fun tmp(): File = java.nio.file.Files.createTempDirectory("rports").toFile()
    private fun pkg(scripts: String): File = tmp().also { File(it, "package.json").writeText("""{"scripts":{$scripts}}""") }

    fun testFirstRunKeepsItsPortAndTheNextOneMovesUp() {
        check(RunPorts.choose(4200, emptySet(), { true }) == 4200)
        check(RunPorts.choose(4200, setOf(4200), { true }) == 4201)
        check(RunPorts.choose(4200, setOf(4200, 4201), { it != 4202 }) == 4203)
    }

    /** Something outside Switchyard (an old dev server) holding the port counts too. */
    fun testAPortSomethingElseHoldsIsSkipped() {
        java.net.ServerSocket(0).use { busy ->
            check(!RunPorts.isFree(busy.localPort))
            check(RunPorts.choose(busy.localPort, emptySet()) != busy.localPort)
        }
    }

    fun testAFreePortIsReportedFree() {
        val p = java.net.ServerSocket(0).use { it.localPort }
        check(RunPorts.isFree(p))
    }

    fun testAddressKeepsItsHostAndTakesTheNewPort() {
        check(RunPorts.withPort("http://localhost:4200", 4203) == "http://localhost:4203")
        check(RunPorts.withPort("http://localhost:5000/swagger", 5002) == "http://localhost:5002/swagger")
        check(RunPorts.withPort("", 4201) == "" && RunPorts.withPort("http://example.com", 4201) == "http://example.com")
    }

    fun testBasePortComesFromTheAddressThenTheCommand() {
        check(RunPorts.basePort("http://localhost:5000", "dotnet run") == 5000)
        check(RunPorts.basePort("", "npx ng serve --port 4300") == 4300)
        check(RunPorts.basePort("", "npx ng serve") == 4200)
        check(RunPorts.basePort("", "make run") == null)
    }

    fun testNgServeGetsAPortFlag() {
        check(RunPorts.apply("npx ng serve", null, 4201) == "npx ng serve --port 4201")
        check(RunPorts.apply("ng serve --open", null, 4201) == "ng serve --open --port 4201")
    }

    fun testAPortAlreadyInTheCommandIsReplacedNotDuplicated() {
        check(RunPorts.apply("npx ng serve --port 4200", null, 4202) == "npx ng serve --port 4202")
        check(RunPorts.apply("ng serve --port=4200", null, 4202) == "ng serve --port=4202")
        check(RunPorts.apply("dotnet run --urls http://localhost:5000", null, 5003) == "dotnet run --urls http://localhost:5003")
    }

    fun testPlaceholderWins() = check(RunPorts.apply("node server.js {port}", null, 3005) == "node server.js 3005")

    /** npm start is only "ng serve" inside package.json, so the script has to be read to know a flag is safe. */
    fun testNpmScriptThatStartsNgServeGetsTheFlagAfterTheDoubleDash() {
        val d = pkg(""""start":"ng serve"""")
        check(RunPorts.apply("npm start", d, 4201) == "npm start -- --port 4201")
        check(RunPorts.apply("pnpm run start", d, 4201) == "pnpm run start -- --port 4201")
        check(RunPorts.apply("yarn start", d, 4201) == "yarn start --port 4201")
    }

    fun testViteAndNextScripts() {
        check(RunPorts.apply("npm run dev", pkg(""""dev":"vite""""), 5174) == "npm run dev -- --port 5174")
        check(RunPorts.apply("npm run dev", pkg(""""dev":"next dev""""), 3001) == "npm run dev -- -p 3001")
    }

    /** A script we do not know is left alone rather than given a flag it might reject. */
    fun testUnknownScriptIsNotGivenAFlag() = check(RunPorts.apply("npm start", pkg(""""start":"node server.js""""), 3001) == "npm start")

    fun testDotnetRunGetsUrls() = check(RunPorts.apply("dotnet run --project Api", null, 5001) == "dotnet run --project Api --urls http://localhost:5001")

    fun testDjangoRunserverGetsThePort() {
        check(RunPorts.apply("python manage.py runserver", null, 8001) == "python manage.py runserver 8001")
        check(RunPorts.apply("python manage.py runserver 0.0.0.0:8000", null, 8001) == "python manage.py runserver 0.0.0.0:8000")
    }

    fun testPlanPutsThePortInBeforeTheInstallChain() {
        val root = pkg(""""start":"ng serve"""")
        val p = RunPlanner.plan(root, "npm start", windows = false, port = 4201)
        check(p.command == "npm install && npm start -- --port 4201") { p.command }
        val w = RunPlanner.plan(root, "npm start", windows = true, port = 4201)
        check(w.command == "cmd /c \"npm install && npm start -- --port 4201\"") { w.command }
    }

    fun testPlanLeavesTheCommandAloneWithoutAPort() = check(RunPlanner.plan(pkg(""""start":"ng serve""""), "npm start", windows = false).command == "npm install && npm start")

    /** The same Angular app in two worktrees: the first run keeps 4200, the second asks for 4201. */
    fun testTwoWorktreesOfTheSameAppGetDifferentPorts() {
        val taken = HashSet<Int>()
        val ports = (1..3).map { RunPorts.choose(4200, taken, { true }).also { p -> taken += p } }
        check(ports == listOf(4200, 4201, 4202)) { ports.toString() }
    }
}

/** What the Run tab suggests for a project it has just looked at. */
class RunDetectAngularTests {
    private fun tmp(): File = java.nio.file.Files.createTempDirectory("rdet").toFile()

    /** Bug: an Angular app with no start script got no suggestion at all. */
    fun testAngularJsonWithoutScriptsSuggestsNgServe() {
        val d = tmp(); File(d, "angular.json").writeText("{}")
        val g = RunDetect.detect(d)!!
        check(g.command == "npx ng serve" && g.url == "http://localhost:4200" && g.source == "angular.json") { g.toString() }
    }

    fun testAngularJsonWithOtherScriptsStillSuggestsNgServe() {
        val d = tmp(); File(d, "angular.json").writeText("{}"); File(d, "package.json").writeText("""{"scripts":{"build":"ng build"}}""")
        check(RunDetect.detect(d)!!.command == "npx ng serve")
    }

    fun testStartScriptThatRunsNgServeIsKept() {
        val d = tmp(); File(d, "angular.json").writeText("{}"); File(d, "package.json").writeText("""{"scripts":{"start":"ng serve"}}""")
        val g = RunDetect.detect(d)!!
        check(g.command == "npm start" && g.url == "http://localhost:4200") { g.toString() }
    }

    fun testPortConfiguredInAngularJsonIsUsedForTheAddress() {
        val d = tmp(); File(d, "angular.json").writeText("""{"projects":{"app":{"architect":{"serve":{"options":{"port":4300}}}}}}""")
        check(RunDetect.detect(d)!!.url == "http://localhost:4300")
    }

    fun testPnpmAndYarnProjectsUseTheirOwnTool() {
        val d = tmp(); File(d, "package.json").writeText("""{"scripts":{"dev":"vite"}}"""); File(d, "pnpm-lock.yaml").writeText("")
        check(RunDetect.detect(d)!!.command == "pnpm run dev")
        val y = tmp(); File(y, "package.json").writeText("""{"scripts":{"start":"vite"}}"""); File(y, "yarn.lock").writeText("")
        check(RunDetect.detect(y)!!.command == "yarn start")
    }

    /** The detected command must survive the planner: bare ng goes through npx, in the folder holding angular.json. */
    fun testDetectedAngularCommandPlansAndGetsAPort() {
        val root = tmp(); val app = File(root, "web").also { it.mkdirs() }; File(app, "angular.json").writeText("{}"); File(app, "package.json").writeText("{}"); File(app, "node_modules").mkdirs()
        val g = RunDetect.detect(root)!!
        val port = RunPorts.basePort(g.url, g.command)!!
        val p = RunPlanner.plan(root, g.command, windows = false, port = port + 1)
        check(p.error == null && p.cwd == app && p.command == "npx ng serve --port 4201") { p.toString() }
    }
}

/** The Run tab should suggest something for any common kind of project, not just Node and .NET. */
class RunDetectAnyProjectTests {
    private fun dir(vararg files: Pair<String, String>): File {
        val d = java.nio.file.Files.createTempDirectory("rany").toFile()
        files.forEach { (n, c) -> File(d, n).also { it.parentFile.mkdirs() }.writeText(c) }
        return d
    }
    private fun guess(vararg files: Pair<String, String>) = RunDetect.detect(dir(*files))

    fun testGo() { val g = guess("go.mod" to "module x", "main.go" to "http.ListenAndServe(\":8081\", nil)")!!; check(g.command == "go run ." && g.url == "http://localhost:8081") { g.toString() } }
    fun testRust() = check(guess("Cargo.toml" to "[package]")!!.command == "cargo run")
    fun testRails() = check(guess("Gemfile" to "", "bin/rails" to "")!!.let { it.command == "bin/rails server" && it.url == "http://localhost:3000" })
    fun testLaravel() = check(guess("artisan" to "")!!.command == "php artisan serve")
    fun testPhoenix() = check(guess("mix.exs" to "{:phoenix, \"~> 1.7\"}")!!.command == "mix phx.server")
    fun testDjango() = check(guess("manage.py" to "")!!.command == "python manage.py runserver")
    fun testFastApi() { val g = guess("main.py" to "", "requirements.txt" to "fastapi\nuvicorn")!!; check(g.command == "uvicorn main:app --reload" && g.url == "http://localhost:8000") { g.toString() } }
    fun testFlask() { val g = guess("app.py" to "", "requirements.txt" to "Flask==3")!!; check(g.command == "flask run" && g.url == "http://localhost:5000") { g.toString() } }
    fun testPlainPythonScript() = check(guess("main.py" to "print(1)")!!.command == "python main.py")
    fun testSpringBootGradle() = check(guess("gradlew" to "", "build.gradle" to "id 'org.springframework.boot'")!!.command == "./gradlew bootRun")
    fun testGradleApplication() = check(guess("gradlew" to "", "build.gradle.kts" to "plugins { application }\napplication { mainClass.set(\"A\") }")!!.command == "./gradlew run")
    fun testGradleLibraryIsNotRunnable() = check(guess("gradlew" to "", "build.gradle" to "plugins { id 'java-library' }") == null)
    fun testDenoTask() = check(guess("deno.json" to "{\"tasks\":{\"dev\":\"deno run main.ts\"}}")!!.command == "deno task dev")
    fun testHugo() = check(guess("hugo.toml" to "")!!.command == "hugo server")
    fun testDockerCompose() { val g = guess("compose.yaml" to "services:\n  web:\n    ports:\n      - \"8085:80\"")!!; check(g.command == "docker compose up" && g.url == "http://localhost:8085") { g.toString() } }
    fun testMakefileRunTarget() = check(guess("Makefile" to "build:\n\tcc\nrun:\n\t./a")!!.command == "make run")
    fun testStaticSite() = check(guess("index.html" to "<html/>")!!.command == "python -m http.server 8000")
    fun testEmptyFolderGivesNothing() = check(guess() == null)

    /** An API in a subfolder of a repo is found too. */
    fun testProjectInASubfolder() = check(guess("api/go.mod" to "module x")!!.command == "go run .")

    /** The suggestion has to be runnable where the project lives, and get its own port. */
    fun testSuggestedCommandsPlanInTheProjectFolderWithAPort() {
        val root = dir("api/go.mod" to "module x")
        val p = RunPlanner.plan(root, "go run .", windows = false, port = 8082)
        check(p.cwd == File(root, "api") && p.command == "go run .") { p.toString() }
        val py = RunPlanner.plan(dir("svc/main.py" to ""), "uvicorn main:app --reload", windows = false, port = 8001)
        check(py.command == "uvicorn main:app --reload --port 8001" && py.cwd!!.name == "svc") { py.toString() }
        check(RunPorts.apply("bin/rails server", null, 3001) == "bin/rails server -p 3001")
        check(RunPorts.apply("php artisan serve", null, 8001) == "php artisan serve --port 8001")
        check(RunPorts.apply("python -m http.server 8000", null, 8003) == "python -m http.server 8003")
        check(RunPorts.addressFor("", 4201) == "http://localhost:4201") { "an empty address becomes localhost on the chosen port" }
        check(RunPorts.addressFor("http://localhost:4200", 4201) == "http://localhost:4201")
        check(RunPorts.apply("php -S localhost:8000 -t public", null, 8004) == "php -S localhost:8004 -t public")
    }
}

/** Side threads: a short read-only conversation about one chat message. */
class SideThreadTests {
    private fun hist() = listOf(
        switchyard.core.SideThread.Turn("i1", "user", "Add CSV export."),
        switchyard.core.SideThread.Turn("i2", "agent", "Done, exportOrders() streams rows."),
        switchyard.core.SideThread.Turn("i3", "user", "Now tests."),
        switchyard.core.SideThread.Turn("i4", "agent", "Tests added. Dates are UTC."),
        switchyard.core.SideThread.Turn("i5", "user", "Open a PR."),
    )

    fun testPromptHasTheConversationUpToTheAnchorAndTheQuestionLast() {
        val p = switchyard.core.SideThread.firstPrompt(hist(), "i2", "Why stream?")
        check(p.contains("Add CSV export.") && p.contains("The message the user is asking about:\nDone, exportOrders() streams rows."))
        check(!p.contains("Now tests.") && !p.contains("Open a PR.")) { "later turns must not leak into the thread" }
        check(p.trimEnd().endsWith("Question: Why stream?"))
    }

    fun testPromptForbidsChangesAndPointsToTheMainChat() {
        val p = switchyard.core.SideThread.firstPrompt(hist(), "i4", "q")
        check(p.contains("Do NOT create, edit, delete or move files") && p.contains("main chat"))
    }

    fun testLongHistoryKeepsTheNewestTurnsAndTheWholeAnchor() {
        val long = (1..40).map { switchyard.core.SideThread.Turn("t$it", if (it % 2 == 1) "user" else "agent", "turn$it " + "x".repeat(900)) } +
            switchyard.core.SideThread.Turn("anchor", "agent", "THE ANCHOR " + "y".repeat(2000))
        val p = switchyard.core.SideThread.firstPrompt(long, "anchor", "q", maxChars = 9000)
        check(p.contains("THE ANCHOR " + "y".repeat(2000)))
        check(p.contains("turn40") && !p.contains("turn1 ")) { "oldest turns are dropped first" }
        check(p.length < 11_000) { p.length.toString() }
    }

    fun testUnknownAnchorFallsBackToTheWholeConversation() {
        val p = switchyard.core.SideThread.firstPrompt(hist(), "gone", "q")
        check(p.contains("Open a PR."))
    }

    fun testPinnedTextListsEachQuestionWithItsAnswerAndCutsLongAnswers() {
        val t = switchyard.core.SideThread.pinned("Tests added.\nDates are UTC.", listOf("why?" to "because", "more?" to "z".repeat(5000)), maxAnswer = 100)
        check(t.startsWith("Context from a side thread about your earlier message \"Tests added. Dates are UTC.\""))
        check(t.contains("Q: why?\nA: because") && t.contains("A: " + "z".repeat(100)) && !t.contains("z".repeat(101)))
    }

    fun testConversationHelperSkipsToolsAndThoughts() {
        val t = switchyard.chat.Transcript()
        t.userPrompt("hi")
        t.apply(linkedMapOf("sessionUpdate" to "agent_thought_chunk", "content" to linkedMapOf("type" to "text", "text" to "hmm")))
        t.apply(linkedMapOf("sessionUpdate" to "agent_message_chunk", "content" to linkedMapOf("type" to "text", "text" to "hello")))
        check(t.conversation().map { it.role } == listOf("user", "agent"))
    }

    /** A side thread must not be able to run commands or change files: every permission request is refused, without a question to the user. */
    fun testASideSessionRefusesEveryPermissionRequest() {
        val agent = FakeAgent()
        val s = switchyard.chat.AcpSession(agent.clientInput, agent.clientOutput, onChange = {}, rejectPermissions = true)
        s.start("/w", null)
        val end = System.currentTimeMillis() + 5000
        while (s.transcript.state != switchyard.chat.ChatState.READY && System.currentTimeMillis() < end) Thread.sleep(10)
        check(s.send("please perm") == null)
        val end2 = System.currentTimeMillis() + 5000
        while (System.currentTimeMillis() < end2 && !(s.transcript.state == switchyard.chat.ChatState.READY && s.transcript.itemCount() >= 4)) Thread.sleep(10)
        check(s.transcript.state == switchyard.chat.ChatState.READY) { "must not stop to ask: ${s.transcript.state}" }
        val answer = agent.received.firstOrNull { it["id"] == "p1" }
        check(answer != null && answer.toString().contains("cancelled")) { "the request was answered with a refusal: $answer" }
        check(s.transcript.messages().toString().contains("cannot run commands"))
        s.close(); agent.close()
    }
}

/** Ghost chats: open ghosts reach the UI as their own list and never as Tasks. */
class GhostChatTests {
    private fun state(ghosts: List<Map<String, Any?>>): Map<*, *> {
        val s = switchyard.core.UiState.build(
            switchyard.core.Registry(), null,
            statusOf = { switchyard.core.TaskStatus.IDLE }, sourceOf = { switchyard.status.StatusSource.HOOKS },
            liveOf = { _, _ -> switchyard.core.RepoLive(null) }, unsentComments = { 0 },
            hooks = emptyMap<String, Any?>(), ide = "WebStorm", ghosts = { ghosts },
        )
        return switchyard.core.Json.parse(switchyard.core.Json.write(s)) as Map<*, *>
    }

    fun testGhostsAreListedSeparatelyFromTasks() {
        val p = state(listOf(mapOf("id" to "ghost-ab12", "agent" to "claude", "agentLabel" to "Claude Code", "createdAt" to 5L)))
        val g = (p["ghosts"] as List<*>).single() as Map<*, *>
        check(g["id"] == "ghost-ab12" && g["agent"] == "claude")
        check((p["tasks"] as List<*>).isEmpty()) { "a ghost chat is not a Task" }
    }

    fun testNoGhostsMeansAnEmptyList() {
        check((state(emptyList())["ghosts"] as List<*>).isEmpty())
    }
}

/** Review by merge request (ADR 6): title-named branch from origin, push for review, follow the merge, update from base. */
class ReviewFlowTests {
    private val service = switchyard.git.WorktreeService()
    private val git = Fixtures.git

    private class Env(val root: File, val repo: File, val origin: File, val ws: switchyard.core.Workspace)

    /** A repo with `main` and `develop`, both pushed to a bare `origin`. */
    private fun env(): Env {
        val root = Fixtures.tempDir()
        val repo = Fixtures.repo(root, "app", mapOf("src/app.txt" to "line1\nline2\n"))
        val origin = File(root, "origin.git").also { it.mkdirs() }
        check(git.run(origin, "init", "--bare", "-b", "main").ok)
        check(git.run(repo, "remote", "add", "origin", origin.path).ok)
        check(git.run(repo, "branch", "develop").ok)
        check(git.run(repo, "push", "-u", "origin", "main", "develop").ok)
        return Env(root, repo, origin, switchyard.core.Workspace("w", "W", listOf(switchyard.core.Repo("r1", "app", repo.path, "develop"))))
    }

    private fun task(e: Env, title: String = "Add CSV export", ticket: String = "PROJ-1"): switchyard.core.SwitchTask {
        val r = service.create(e.ws, switchyard.git.NewTaskRequest(ticket, title, listOf("r1"), "r1"), "t1", 1L, 100)
        check(r is switchyard.git.CreateResult.Created, "create failed: $r")
        return (r as switchyard.git.CreateResult.Created).task
    }

    /** Something lands on origin/develop from outside (a teammate's merge). */
    private fun upstream(e: Env, path: String, text: String) {
        val other = File(e.root, "other-" + System.nanoTime())
        check(git.run(e.root, "clone", "-q", "-b", "develop", e.origin.path, other.path).ok)
        for (cfg in listOf("user.name" to "T", "user.email" to "t@e.com", "commit.gpgsign" to "false")) git.run(other, "config", cfg.first, cfg.second)
        Fixtures.commitFile(other, path, text)
        check(git.run(other, "push", "origin", "develop").ok)
    }

    fun testBranchNameIsTheTitleMadeSafeForGit() {
        check(switchyard.core.Naming.reviewBranch("Add CSV export") == "Add-CSV-export")
        check(switchyard.core.Naming.reviewBranch("Fix: login?? [urgent]") == "Fix-login-urgent")
        check(switchyard.core.Naming.reviewBranch("feature/Add login") == "feature/Add-login")
        check(switchyard.core.Naming.reviewBranch("a..b") == "a.b")
        check(switchyard.core.Naming.reviewBranch("", "PROJ-9") == "PROJ-9") { "the ticket is used when there is no title" }
        check(switchyard.core.Naming.reviewBranch("!!!") == "task")
        check(switchyard.core.Naming.reviewBranch("x".repeat(300)).length <= 100)
    }

    fun testTaskBranchStartsFromOriginsBaseNotAStaleLocalOne() {
        val e = env()
        upstream(e, "src/new.txt", "from a teammate\n")
        val t = task(e)
        check(File(t.worktrees[0].worktreePath, "src/new.txt").isFile) { "the branch should start from the fetched origin/develop" }
        assertEquals("Add-CSV-export", service.currentBranch(t.worktrees[0].worktreePath))
        check(git.run(t.worktrees[0].worktreePath, "config", "--get", "branch.Add-CSV-export.merge").stdout.isBlank()) { "must not track develop" }
    }

    fun testABranchAlreadyOnOriginIsRefused() {
        val e = env()
        check(git.run(e.repo, "push", "origin", "develop:Add-CSV-export").ok)
        val r = service.create(e.ws, switchyard.git.NewTaskRequest("P-1", "Add CSV export", listOf("r1"), "r1"), "t1", 1L, 100)
        check(r is switchyard.git.CreateResult.Failed && r.message.contains("origin"), r.toString())
    }

    fun testPickingAnotherBaseBranchWorks() {
        val e = env()
        check(git.run(e.repo, "branch", "release/2.4").ok); check(git.run(e.repo, "push", "origin", "release/2.4").ok)
        check("release/2.4" in service.branchChoices(e.repo.path) && "develop" in service.branchChoices(e.repo.path))
        val r = service.create(e.ws, switchyard.git.NewTaskRequest("P-1", "X", listOf("r1"), "r1", mapOf("r1" to "release/2.4")), "t1", 1L, 100)
        check(r is switchyard.git.CreateResult.Created, r.toString())
    }

    fun testPushWithoutServerSupportForPushOptionsStillPushes() {
        val e = env(); val t = task(e); val wt = t.worktrees[0].worktreePath
        Fixtures.commitFile(File(wt), "src/csv.txt", "csv\n")
        val out = service.pushForReview(wt, t.branch, "develop", "PROJ-1 Add CSV export")
        check(out.pushed, out.message)
        check(git.run(e.origin, "rev-parse", "--verify", "refs/heads/Add-CSV-export").ok) { "the branch should be on origin" }
    }

    fun testPushOptionsAreSentWhenTheServerTakesThem() {
        val e = env(); check(git.run(e.origin, "config", "receive.advertisePushOptions", "true").ok)
        val t = task(e); val wt = t.worktrees[0].worktreePath
        Fixtures.commitFile(File(wt), "src/csv.txt", "csv\n")
        val out = service.pushForReview(wt, t.branch, "develop", "PROJ-1 Add CSV export")
        check(out.pushed && out.usedOptions, out.message)
    }

    fun testMergeRequestLinkIsTakenFromGitLabsOutput() {
        val gl = "remote: \nremote: View merge request for Add-CSV-export:\nremote:   https://gitlab.example.com/team/app/-/merge_requests/482\nremote: \n"
        assertEquals("https://gitlab.example.com/team/app/-/merge_requests/482", service.mergeRequestUrl(gl))
        val create = "remote:   https://gitlab.example.com/team/app/-/merge_requests/new?merge_request%5Bsource_branch%5D=Add-CSV-export\n"
        check(service.mergeRequestUrl(create).contains("/merge_requests/new?"))
        assertEquals("", service.mergeRequestUrl("Everything up-to-date"))
    }

    fun testSquashMakesOneCommitButOnlyWhenThereIsMoreThanOne() {
        val e = env(); val t = task(e); val wt = t.worktrees[0].worktreePath
        Fixtures.commitFile(File(wt), "a.txt", "1\n"); Fixtures.commitFile(File(wt), "b.txt", "2\n"); Fixtures.commitFile(File(wt), "c.txt", "3\n")
        check(service.squash(wt, "develop", "PROJ-1 Add CSV export").getOrThrow())
        assertEquals("1", git.run(wt, "rev-list", "--count", "origin/develop..HEAD").out())
        check(File(wt, "c.txt").isFile)
        check(!service.squash(wt, "develop", "again").getOrThrow()) { "one commit is left alone" }
    }

    fun testLandedInBaseSeesAMergeCommitAndASquashMergeButNotUnmergedWork() {
        val e = env(); val t = task(e); val wt = t.worktrees[0].worktreePath
        Fixtures.commitFile(File(wt), "src/csv.txt", "csv\n"); Fixtures.commitFile(File(wt), "src/csv2.txt", "csv2\n")
        check(service.pushForReview(wt, t.branch, "develop", "t").pushed)
        check(!service.landedInBase(wt, t.branch, "develop")) { "not merged yet" }
        // GitLab squash-merges it into develop.
        check(git.run(e.repo, "checkout", "-q", "develop").ok)
        check(git.run(e.repo, "merge", "--squash", t.branch).ok); check(git.run(e.repo, "commit", "-m", "squash").ok); check(git.run(e.repo, "push", "origin", "develop").ok)
        check(service.landedInBase(wt, t.branch, "develop")) { "a squash merge counts" }
    }

    fun testLandedInBaseSeesAPlainMerge() {
        val e = env(); val t = task(e); val wt = t.worktrees[0].worktreePath
        Fixtures.commitFile(File(wt), "src/csv.txt", "csv\n")
        check(service.pushForReview(wt, t.branch, "develop", "t").pushed)
        check(git.run(e.repo, "checkout", "-q", "develop").ok); check(git.run(e.repo, "merge", "--no-ff", "-m", "m", t.branch).ok); check(git.run(e.repo, "push", "origin", "develop").ok)
        check(service.landedInBase(wt, t.branch, "develop"))
    }

    fun testUpdateFromBaseBringsInNewWorkAndStopsOnAConflict() {
        val e = env(); val t = task(e); val wt = t.worktrees[0].worktreePath
        upstream(e, "src/other.txt", "from upstream\n")
        check(service.updateFromBase(wt, "develop") == switchyard.git.MergeResult.Merged)
        check(File(wt, "src/other.txt").isFile)
        check(service.updateFromBase(wt, "develop") == switchyard.git.MergeResult.AlreadyMerged)
        Fixtures.commitFile(File(wt), "src/app.txt", "mine\n")
        upstream(e, "src/app.txt", "theirs\n")
        val r = service.updateFromBase(wt, "develop")
        check(r is switchyard.git.MergeResult.Conflict && "src/app.txt" in r.files, r.toString())
    }

    fun testReviewPushSkipsARepoWithNoChangesAndTheTaskIsDoneOnceMerged() {
        val e = env(); val t = task(e); val wt = t.worktrees[0].worktreePath
        val runner = switchyard.git.ReviewRunner(service)
        val none = runner.push(t, emptyList(), "msg", "msg", false)
        assertEquals(switchyard.git.PushOutcomeKind.NOTHING_TO_PUSH, none.results[0].outcome)
        check(none.task.worktrees[0].merged) { "nothing to push counts as finished" }

        val t2 = task(e, "Second thing", "P-2").let { it }
        File(t2.worktrees[0].worktreePath, "src/x.txt").writeText("x\n")
        val pushed = runner.push(t2, emptyList(), "P-2 Second thing", "P-2 Second thing", true)
        assertEquals(switchyard.git.PushOutcomeKind.PUSHED, pushed.results[0].outcome)
        check(pushed.results[0].committed) { "uncommitted work is committed first" }
        check(pushed.task.worktrees[0].pushed && !pushed.task.worktrees[0].merged)
        val before = runner.check(e.ws, pushed.task)
        check(before.status != TaskStatus.DONE) { "not merged yet" }
        val w2 = t2.worktrees[0].worktreePath
        check(git.run(e.repo, "checkout", "-q", "develop").ok); check(git.run(e.repo, "merge", "--no-ff", "-m", "m", t2.branch).ok); check(git.run(e.repo, "push", "origin", "develop").ok)
        val after = runner.check(e.ws, pushed.task)
        assertEquals(TaskStatus.DONE, after.status)
        check(!File(w2).exists()) { "worktree removed once merged" }
        check(git.run(e.repo, "rev-parse", "--verify", "--quiet", "refs/heads/${t2.branch}").ok) { "branch kept" }
    }
}

/** Bug: the Progress tab stayed empty when the agent sent no plan, though the repos held markdown tickets and checklists saying what was left. */
class ProgressFilesTests {
    private fun tmp(): File = java.nio.file.Files.createTempDirectory("pf").toFile()
    private fun put(root: File, path: String, text: String, age: Long = 0): File {
        val f = File(root, path); f.parentFile.mkdirs(); f.writeText(text); f.setLastModified(System.currentTimeMillis() - age); return f
    }
    private fun scan(root: File, touched: Set<String> = emptySet()) = ProgressFiles.scan(listOf(ProgressRoot("r", root, touched)))

    fun testFilesWithAStatusLineBecomeTicketsInNumberOrderWhateverTheFolderIsCalled() {
        val root = tmp()
        put(root, "work/login/2-add-form.md", "# Add the form\n\nStatus: done\n")
        put(root, "work/login/10-polish.md", "---\ntitle: Polish\nstatus: in-progress\n---\nbody\n")
        put(root, "work/login/1-schema.md", "# Create the schema\n**Status:** Closed\n")
        put(root, "work/login/3-docs.md", "# Write docs\nStatus: open\n")
        val p = scan(root)!!
        assertEquals("tickets", p.kind)
        assertEquals("work/login", p.source)
        assertEquals(listOf("Create the schema", "Add the form", "Write docs", "Polish"), p.steps.map { it.content })
        assertEquals(listOf("completed", "completed", "pending", "in_progress"), p.steps.map { it.status })
        assertEquals("work/login/1-schema.md", p.steps[0].path)
    }

    fun testHiddenFoldersAreSearchedToo() {
        val root = tmp()
        put(root, ".scratch/x/a.md", "# A\nStatus: done\n"); put(root, ".scratch/x/b.md", "# B\nStatus: todo\n")
        assertEquals(".scratch/x", scan(root)!!.source)
    }

    fun testStatusWordsAreReadSensibly() {
        assertEquals("completed", ProgressFiles.statusOf("Done"))
        assertEquals("completed", ProgressFiles.statusOf("**closed**"))
        assertEquals("in_progress", ProgressFiles.statusOf("In Progress"))
        assertEquals("in_progress", ProgressFiles.statusOf("wip"))
        assertEquals("pending", ProgressFiles.statusOf("not done"))
        assertEquals("pending", ProgressFiles.statusOf("needs-triage"))
        assertEquals("pending", ProgressFiles.statusOf(""))
    }

    fun testAnyMarkdownFileWithCheckboxesIsAChecklist() {
        val root = tmp()
        put(root, "notes/whats-left.md", "# Spec\n- [x] Step 0: scaffold\n- [x] Step 1: store\n  - [ ] Step 2: **worktrees**\n- [~] Step 3: chat\nplain line\n")
        val p = scan(root)!!
        assertEquals("checklist", p.kind)
        assertEquals("notes/whats-left.md", p.source)
        assertEquals(listOf("Step 0: scaffold", "Step 1: store", "Step 2: worktrees", "Step 3: chat"), p.steps.map { it.content })
        assertEquals(listOf("completed", "completed", "pending", "in_progress"), p.steps.map { it.status })
        assertEquals(4, p.steps[2].line)
    }

    fun testSeveralChecklistsInOneFolderAreNotMistakenForTickets() {
        val root = tmp()
        put(root, "docs/a.md", "- [ ] one\n- [x] two\n"); put(root, "docs/b.md", "- [ ] three\n- [ ] four\n", age = 60_000)
        val p = scan(root)!!
        assertEquals("checklist", p.kind)
        assertEquals("docs/a.md", p.source)
    }

    fun testTicketsNeedAtLeastTwoFilesWithAStatusInTheSameFolder() {
        val root = tmp()
        put(root, "a/one.md", "# One\nStatus: done\n"); put(root, "b/two.md", "# Two\nStatus: done\n"); put(root, "a/readme.md", "# no status here\n")
        check(scan(root) == null)
    }

    fun testFilesTheAgentChangedBeatNewerUntouchedOnes() {
        val root = tmp()
        put(root, "old-mine.md", "- [ ] mine a\n- [ ] mine b\n", age = 3 * 86_400_000L)
        put(root, "newer-theirs.md", "- [ ] theirs a\n- [ ] theirs b\n")
        assertEquals("newer-theirs.md", scan(root)!!.source)
        assertEquals("old-mine.md", scan(root, setOf("old-mine.md"))!!.source)
    }

    fun testWithNothingTouchedTheMostRecentSourceWins() {
        val root = tmp()
        put(root, "old/1.md", "# Old one\nStatus: done\n", age = 5 * 86_400_000L); put(root, "old/2.md", "# Old two\nStatus: done\n", age = 5 * 86_400_000L)
        put(root, "fresh.md", "- [ ] fresh a\n- [ ] fresh b\n")
        assertEquals("fresh.md", scan(root)!!.source)
    }

    fun testDependencyAndBuildFoldersAreNeverSearched() {
        val root = tmp()
        put(root, "node_modules/pkg/1.md", "# x\nStatus: done\n"); put(root, "node_modules/pkg/2.md", "# y\nStatus: done\n")
        put(root, "node_modules/pkg/TODO.md", "- [ ] a\n- [ ] b\n"); put(root, "dist/PLAN.md", "- [ ] a\n- [ ] b\n")
        check(scan(root) == null, "nothing outside the project's own files should count")
    }

    fun testNothingUsefulGivesNoPlanNotAnEmptyOne() {
        val root = tmp()
        put(root, "README.md", "- [ ] only one box\n")
        check(scan(root) == null)
        check(scan(File(root, "missing")) == null)
    }

    fun testTheWorktreeThatHoldsThePlanIsReported() {
        val a = tmp(); val b = tmp()
        put(b, "notes.md", "- [ ] one\n- [x] two\n")
        assertEquals("b", ProgressFiles.scan(listOf(ProgressRoot("a", a), ProgressRoot("b", b)))!!.rootId)
    }

    fun testAnEditedFileIsReadAgainNotServedFromTheCache() {
        val root = tmp()
        val f = put(root, "t.md", "- [ ] one\n- [ ] two\n")
        assertEquals(listOf("pending", "pending"), scan(root)!!.steps.map { it.status })
        f.writeText("- [x] one\n- [x] two\n- [ ] three\n"); f.setLastModified(System.currentTimeMillis() + 5000)
        assertEquals(listOf("completed", "completed", "pending"), scan(root)!!.steps.map { it.status })
    }
}


/** Adding a folder that has no git yet, or a git repo with no commits, used to fail with "base branch 'HEAD' does not exist". */
class RepoSetupTests {
    private val setup = RepoSetup()
    private val git = Fixtures.git
    private fun dir(): File = Fixtures.tempDir("rs")
    private fun emptyRepo(branch: String = "main"): File {
        val d = dir()
        check(git.run(d, "init", "-b", branch).ok)
        for (c in listOf("user.name" to "T", "user.email" to "t@example.com", "commit.gpgsign" to "false")) git.run(d, "config", c.first, c.second)
        return d
    }
    private fun tracked(d: File): List<String> = git.run(d, "ls-files").stdout.lines().filter { it.isNotBlank() }

    /** Bug: an empty repo was saved with base branch "HEAD" (what rev-parse says when there are no commits). */
    fun testAnEmptyRepoReportsItsRealBranchNotHEAD() {
        val d = emptyRepo("main")
        assertEquals("main", WorktreeServiceTest2.service.currentBranch(d.path))
        assertEquals("main", setup.inspect(d.path).branch)
        val d2 = emptyRepo("trunk")
        assertEquals("trunk", WorktreeServiceTest2.service.currentBranch(d2.path))
    }

    fun testFoldersAreToldApart() {
        val none = dir(); File(none, "a.txt").writeText("x")
        val i = setup.inspect(none.path)
        assertEquals(FolderKind.NOT_GIT, i.kind); assertEquals(1, i.files)
        assertEquals(FolderKind.EMPTY, setup.inspect(emptyRepo().path).kind)
        assertEquals(FolderKind.READY, setup.inspect(Fixtures.repo(dir(), "r").path).kind)
        assertEquals(FolderKind.MISSING, setup.inspect(File(none, "nope").path).kind)
    }

    fun testCreatingTheFirstCommitMakesAnEmptyRepoUsable() {
        val d = emptyRepo(); File(d, "a.txt").writeText("hello")
        val r = setup.prepare(d.path, includeFiles = true)
        check(r.ok, r.error ?: "")
        assertEquals("main", r.branch)
        assertEquals(FolderKind.READY, setup.inspect(d.path).kind)
        check("a.txt" in tracked(d), "the existing file should be in the first commit")
    }

    fun testANonGitFolderGetsARepoOnMainWithItsFiles() {
        val d = dir(); File(d, "src").mkdirs(); File(d, "src/app.ts").writeText("x"); File(d, "node_modules/lib").mkdirs(); File(d, "node_modules/lib/i.js").writeText("y"); File(d, ".env").writeText("SECRET=1")
        val r = setup.prepare(d.path, includeFiles = true)
        check(r.ok, r.error ?: "")
        assertEquals(FolderKind.READY, setup.inspect(d.path).kind)
        val t = tracked(d)
        check("src/app.ts" in t, t.toString())
        check(t.none { it.startsWith("node_modules") }, "dependencies must not be committed: $t")
        check(".env" !in t, "secrets must not be committed: $t")
        check(".gitignore" in t, "a starter .gitignore should be added when there is none")
        check(r.branch.isNotBlank() && r.branch != "HEAD", r.branch)
    }

    fun testAnExistingGitignoreIsKeptAsItIs() {
        val d = dir(); File(d, ".gitignore").writeText("secret.txt\n"); File(d, "secret.txt").writeText("s"); File(d, "a.txt").writeText("a")
        check(setup.prepare(d.path, true).ok)
        assertEquals("secret.txt\n", File(d, ".gitignore").readText())
        check("secret.txt" !in tracked(d) && "a.txt" in tracked(d), tracked(d).toString())
    }

    fun testWithoutIncludingFilesTheCommitIsEmptyAndTheFilesStayPut() {
        val d = dir(); File(d, "a.txt").writeText("a")
        check(setup.prepare(d.path, includeFiles = false).ok)
        check(tracked(d).isEmpty(), "nothing should be committed")
        check(File(d, "a.txt").readText() == "a" && !File(d, ".gitignore").exists(), "the folder's files are left alone and no .gitignore is added")
        assertEquals(FolderKind.READY, setup.inspect(d.path).kind)
    }

    fun testARepoThatAlreadyHasHistoryIsLeftAlone() {
        val d = Fixtures.repo(dir(), "r")
        val before = git.run(d, "rev-parse", "HEAD").out()
        File(d, "new.txt").writeText("n")
        val r = setup.prepare(d.path, true)
        check(r.ok)
        assertEquals(before, git.run(d, "rev-parse", "HEAD").out())
        check("new.txt" !in tracked(d), "an existing repo must not get commits it did not ask for")
    }

    /** The actual path people take: pick an empty repo, make the first commit, start a task. */
    fun testATaskCanStartAfterTheFirstCommitAndSaysWhyBeforeIt() {
        val d = emptyRepo()
        val service = WorktreeServiceTest2.service
        val repo = Repo("r1", "web", d.path, service.currentBranch(d.path))
        val ws = Workspace("w", "Board", listOf(repo))
        val req = switchyard.git.NewTaskRequest("TB-1", "Add login", listOf("r1"), "r1")
        val before = service.create(ws, req, "t1", 1L, 100)
        check(before is switchyard.git.CreateResult.Failed, "should not create: $before")
        val msg = before.toString()
        check("no commits yet" in msg && "does not exist" !in msg, msg)
        check(setup.prepare(d.path, false).ok)
        val after = service.create(ws, req, "t1", 1L, 100)
        check(after is switchyard.git.CreateResult.Created, "create failed: $after")
    }

    fun testNewProjectsAreCreatedInsideTheChosenFolderWithAFirstCommit() {
        val parent = dir()
        val (d, r) = setup.createProject(parent.path, "  my-app ")
        check(r.ok && d != null, r.error ?: "")
        assertEquals(File(parent, "my-app").canonicalPath, d!!.canonicalPath)
        assertEquals(FolderKind.READY, setup.inspect(d.path).kind)
        // `main` unless the machine's git already names a default branch (Git for Windows often sets `master`), in which case that wins.
        val chosen = git.run(parent, "config", "--get", "init.defaultBranch").out().trim()
        assertEquals(chosen.ifBlank { "main" }, r.branch)
        check(r.branch != "HEAD", "the real branch name must be reported, not HEAD")
    }

    fun testBadProjectNamesAndExistingFoldersAreRefused() {
        val parent = dir(); File(parent, "taken").mkdirs(); File(File(parent, "taken"), "f").writeText("x"); File(parent, "empty-ok").mkdirs()
        for (bad in listOf("", "  ", "a/b", "a\\b", "con", "CON.txt", "..", "x:y", "name.")) {
            val (d, r) = setup.createProject(parent.path, bad)
            check(d == null && !r.ok, "'$bad' should be refused")
        }
        check(!setup.createProject(parent.path, "taken").second.ok, "a folder that already has files is refused")
        check(setup.createProject(parent.path, "empty-ok").second.ok, "an existing empty folder is fine")
        check(!setup.createProject(File(parent, "missing").path, "x").second.ok, "a missing parent is refused")
    }

    /** Bug: a repo added while it had no commits stayed saved with base branch "HEAD", so tasks kept failing even after the first commit. */
    fun testARepoSavedWithHEADGetsItsRealBranchOnceItHasACommit() {
        val d = emptyRepo("main")
        assertEquals("main", setup.healedBase("HEAD", setup.inspect(d.path)))
        assertEquals("main", setup.healedBase("", setup.inspect(d.path)))
        check(setup.prepare(d.path, false).ok)
        assertEquals("main", setup.healedBase("HEAD", setup.inspect(d.path)))
        assertEquals(null, setup.healedBase("develop", setup.inspect(d.path)), "a branch the person chose is kept")
        assertEquals(null, setup.healedBase("main", setup.inspect(d.path)))
        assertEquals(null, setup.healedBase("HEAD", setup.inspect(File(d, "nope").path)), "a missing folder cannot say")
        assertEquals(null, setup.healedBase("HEAD", setup.inspect(dir().path)), "a folder with no git cannot say")
    }

    fun testMissingGitIdentityGivesAnActionableMessage() {
        if (File.separatorChar != '/') return // uses a small shell wrapper
        val wrapper = File(Fixtures.tempDir("rs-git"), "git-noident").apply {
            writeText("#!/bin/sh\nexec git -c user.useConfigOnly=true -c user.name= -c user.email= \"$@\"\n"); setExecutable(true)
        }
        val d = dir()
        val r = RepoSetup(switchyard.git.GitCli(wrapper.path)).prepare(d.path, false)
        check(!r.ok && "git config --global user.name" in (r.error ?: ""), r.error ?: "no error")
    }
}

/** One shared service for the setup tests. */
private object WorktreeServiceTest2 { val service = switchyard.git.WorktreeService() }

/** Bug: New task seemed to offer only the branch that was checked out when the repo was added. */
class BaseBranchTests {
    private val service = switchyard.git.WorktreeService()
    private val git = Fixtures.git

    /** Origin has only main; the checkout is on the local-only ui-quality, and origin/HEAD was never set. */
    private fun reportedShape(): File {
        val parent = Fixtures.tempDir("base")
        val origin = File(parent, "origin.git").also { it.mkdirs() }
        check(git.run(origin, "init", "--bare", "-b", "main").ok)
        val repo = Fixtures.repo(parent, "switchyard")
        check(git.run(repo, "remote", "add", "origin", origin.path).ok)
        check(git.run(repo, "push", "origin", "main").ok)
        check(git.run(repo, "branch", "Check-over").ok)
        check(git.run(repo, "checkout", "-b", "ui-quality").ok)
        check(git.run(repo, "worktree", "add", File(parent, "beside").path, "Check-over").ok)
        return repo
    }

    fun testMainIsOfferedAndOnlyWhatOriginHasCountsAsOnOrigin() {
        val repo = reportedShape()
        assertEquals(listOf("main", "Check-over", "ui-quality"), service.branchChoices(repo.path))
        assertEquals(listOf("main"), service.originBranches(repo.path))
        // With origin/HEAD set, its short name is not a branch.
        check(git.run(repo, "remote", "set-head", "origin", "main").ok)
        assertEquals(listOf("main"), service.originBranches(repo.path))
    }

    fun testANewRepoTakesTheRemotesDefaultBranch() {
        val repo = reportedShape()
        check(git.run(repo, "push", "origin", "main:trunk").ok)
        check(git.run(repo, "remote", "set-head", "origin", "trunk").ok)
        assertEquals("trunk", service.defaultBase(repo.path))
    }

    fun testWithoutARemoteDefaultANewRepoTakesMain() {
        assertEquals("main", service.defaultBase(reportedShape().path))
    }

    fun testWithoutMainANewRepoTakesMaster() {
        val repo = reportedShape()
        check(git.run(repo, "branch", "-m", "main", "master").ok)
        check(git.run(repo, "update-ref", "-d", "refs/remotes/origin/main").ok)
        assertEquals("master", service.defaultBase(repo.path))
    }

    fun testWithNeitherANewRepoTakesTheCurrentBranch() {
        val repo = reportedShape()
        check(git.run(repo, "branch", "-D", "main").ok)
        check(git.run(repo, "update-ref", "-d", "refs/remotes/origin/main").ok)
        // A remote default that points at nothing is not used.
        check(git.run(repo, "symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/gone").ok)
        assertEquals("ui-quality", service.defaultBase(repo.path))
    }

    /** A Repo saved while ui-quality was checked out, which is ahead of main, with a Task already started from it. */
    private fun savedOnTheWrongBranch(): Pair<Registry, SwitchTask> {
        val dir = reportedShape()
        Fixtures.commitFile(dir, "ui.txt", "ui only\n")
        val ws = Workspace("w1", "Mine", listOf(Repo("r1", "switchyard", dir.path, "ui-quality")))
        return Registry(workspaces = listOf(ws)) to startTask(ws, "OLD-1")
    }

    private fun startTask(ws: Workspace, ticket: String): SwitchTask {
        val request = switchyard.git.NewTaskRequest(ticket, "", listOf("r1"), "r1")
        return (service.create(ws, request, ticket, 1L, 100) as switchyard.git.CreateResult.Created).task
    }

    private fun head(path: String, ref: String = "HEAD") = git.run(path, "rev-parse", ref).out()

    fun testAChangedBaseBranchSurvivesARestart() {
        val (before, _) = savedOnTheWrongBranch()
        val file = File(Fixtures.tempDir("registry"), "registry.json").toPath()
        RegistryStore(file).save(service.withBase(before, "w1", "r1", "main"))
        assertEquals("main", RegistryStore(file).load().workspace("w1")!!.repo("r1")!!.defaultBranch)
    }

    fun testANewTaskStartsFromTheNewBaseAndAnExistingOneKeepsItsOwn() {
        val (before, old) = savedOnTheWrongBranch()
        val oldHead = head(old.worktrees.single().worktreePath)
        val after = service.withBase(before.copy(tasks = listOf(old)), "w1", "r1", "main")
        assertEquals(listOf(old), after.tasks)
        assertEquals("ui-quality", after.tasks.single().worktrees.single().baseBranch)
        assertEquals(oldHead, head(old.worktrees.single().worktreePath))

        val new = startTask(after.workspace("w1")!!, "NEW-1").worktrees.single()
        assertEquals("main", new.baseBranch)
        assertEquals(head(after.workspace("w1")!!.repo("r1")!!.path, "origin/main"), head(new.worktreePath))
    }

    fun testABaseBranchTheRepoDoesNotHaveIsRefused() {
        val (before, _) = savedOnTheWrongBranch()
        for (branch in listOf("nope", "", "HEAD", "origin/main")) {
            val refused = runCatching { service.withBase(before, "w1", "r1", branch) }.exceptionOrNull()
            check(refused is IllegalArgumentException) { "took '$branch'" }
        }
        check(runCatching { service.withBase(before, "w1", "gone", "main") }.isFailure) { "took an unknown Repo" }
    }

    /** A fetch that waits for ever (a password window nobody sees, a dead network) must not hold up the list. */
    fun testASlowFetchIsNotWaitedForButStillFinishes() {
        if (File.separatorChar != '/') return // uses a small shell wrapper
        val repo = reportedShape()
        val done = File(Fixtures.tempDir("slow"), "fetched")
        val wrapper = File(done.parentFile, "git-slow").apply {
            writeText("#!/bin/sh\nfor a in \"\$@\"; do if [ \"\$a\" = fetch ]; then sleep 2; touch '${done.path}'; exit 0; fi; done\nexec git \"\$@\"\n")
            setExecutable(true)
        }
        val slow = switchyard.git.WorktreeService(switchyard.git.GitCli(wrapper.path))
        val started = System.currentTimeMillis()
        slow.fetchWithin(repo.path, 200)
        check(System.currentTimeMillis() - started < 1500) { "waited for the fetch" }
        check("main" in slow.branchChoices(repo.path))
        while (!done.exists() && System.currentTimeMillis() - started < 10_000) Thread.sleep(50)
        check(done.exists()) { "the fetch was cut off" }
    }
}
