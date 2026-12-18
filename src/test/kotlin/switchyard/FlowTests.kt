package switchyard

import switchyard.core.BridgeProtocol
import switchyard.core.Json
import switchyard.core.Registry
import switchyard.core.Repo
import switchyard.core.RepoLive
import switchyard.core.RepoWorktree
import switchyard.core.SwitchTask
import switchyard.core.TaskStatus
import switchyard.core.UiState
import switchyard.core.Workspace
import switchyard.git.CompletionRunner
import switchyard.git.CreateResult
import switchyard.git.NewTaskRequest
import switchyard.git.Outcome
import switchyard.git.RepoStatus
import switchyard.git.WorktreeService
import switchyard.review.PickedElement
import switchyard.review.ReviewFormatter
import switchyard.review.ReviewStore
import switchyard.status.StatusSource
import java.io.File

class ReviewFormatTest {
    private val ws = Workspace("w", "Board", listOf(Repo("r1", "web-ui", "/a"), Repo("r2", "orders-api", "/b")))
    private val task = SwitchTask("t", "w", "TB-1", "", "tb-1", "switchyard/tb-1", "r1", emptyList())

    fun testFormatsOneLinePerCommentSortedByFileAndLine() {
        val store = ReviewStore()
        store.add("t", "r1", "src/b.ts", 20, "rename this")
        store.add("t", "r1", "src/a.ts", 9, "missing null check\nplease")
        store.add("t", "r1", "src/a.ts", 3, "typo")
        val text = ReviewFormatter.format(task, ws, store.unsent("t"))
        assertEquals(
            "Please address these review comments on switchyard/tb-1:\n- src/a.ts:3 - typo\n- src/a.ts:9 - missing null check please\n- src/b.ts:20 - rename this",
            text,
        )
    }

    fun testNamesTheRepoWhenCommentsSpanSeveral() {
        val store = ReviewStore()
        store.add("t", "r1", "a.ts", 1, "x")
        store.add("t", "r2", "Orders.cs", 7, "y")
        val text = ReviewFormatter.format(task, ws, store.unsent("t"))
        check(text.contains("- web-ui: a.ts:1 - x"), text)
        check(text.contains("- orders-api: Orders.cs:7 - y"), text)
    }

    fun testNothingToSendGivesEmptyText() {
        assertEquals("", ReviewFormatter.format(task, ws, emptyList()))
    }

    fun testStoreTracksSentAndPerFileComments() {
        val store = ReviewStore()
        val a = store.add("t", "r1", "src\\a.ts", 3, "one")
        store.add("t", "r1", "src/a.ts", 4, "two")
        store.add("other", "r1", "src/a.ts", 5, "not mine")
        assertEquals(2, store.forFile("t", "r1", "src/a.ts").size)
        store.markSent(listOf(a.id))
        assertEquals(1, store.unsent("t").size)
        check(store.remove(store.unsent("t").single().id))
        assertEquals(0, store.unsent("t").size)
        assertEquals(1, store.forTask("other").size)
    }

    fun testFormatsAPickedElementWithAngularChain() {
        val text = ReviewFormatter.format(
            PickedElement("app-root >>> span:nth-of-type(1)", "span", true, "Assign\n to me", "http://localhost:4200/#/", listOf("_Badge <app-badge>", "_HomePage <app-home-page>"), "Make this bigger"),
        )
        assertEquals(
            "About this element on http://localhost:4200/#/:\n- selector: app-root >>> span:nth-of-type(1)\n- tag: span (inside a shadow root)\n" +
                "- Angular components (inner to outer): _Badge <app-badge> > _HomePage <app-home-page>\n- text: \"Assign to me\"\n\nMake this bigger",
            text,
        )
    }
}

class CompletionTest {
    private val service = WorktreeService()
    private val git = Fixtures.git

    private class Setup(val root: File, val repos: List<File>, val remotes: List<File>, val workspace: Workspace, val task: SwitchTask)

    private fun setup(withRemotes: Boolean = true, count: Int = 3): Setup {
        val root = Fixtures.tempDir()
        val repos = (1..count).map { Fixtures.repo(root, "repo$it", mapOf("src/app.txt" to "line1\nline2\n")) }
        val remotes = if (withRemotes) repos.mapIndexed { i, r ->
            val bare = File(root, "remote$i.git")
            check(git.run(root, "init", "--bare", "-b", "main", bare.path).ok)
            check(git.run(r, "remote", "add", "origin", bare.path).ok)
            check(git.run(r, "push", "origin", "main").ok)
            bare
        } else emptyList()
        val ws = Workspace("w", "Board", repos.mapIndexed { i, f -> Repo("r${i + 1}", "repo${i + 1}", f.path) })
        val created = service.create(ws, NewTaskRequest("TB-1", "Add login", ws.repos.map { it.id }, "r1"), "t1", 1L, 100) as CreateResult.Created
        return Setup(root, repos, remotes, ws, created.task)
    }

    private fun work(s: Setup) {
        for ((i, wt) in s.task.worktrees.withIndex()) Fixtures.commitFile(File(wt.worktreePath), "src/app.txt", "line1\nline2\nfrom task ${i + 1}\n")
    }

    fun testCompletesEveryRepoInTheChosenOrderThenRemovesWorktrees() {
        val s = setup()
        work(s)
        val seen = ArrayList<String>()
        val result = CompletionRunner(service).run(s.workspace, s.task, listOf("r3", "r1", "r2"), "Switchyard: TB-1") { seen.add(it.repoId) }
        assertEquals(listOf("r3", "r1", "r2"), seen)
        check(result.completed, "should be completed: ${result.results}")
        assertEquals(TaskStatus.DONE, result.task.status)
        check(result.task.worktrees.all { it.merged })
        for ((i, repo) in s.repos.withIndex()) {
            check(File(repo, "src/app.txt").readText().contains("from task ${i + 1}"), "repo${i + 1} main checkout missing change")
            check(git.run(s.remotes[i], "log", "--oneline", "main").out().lines().size >= 2, "repo${i + 1} not pushed")
            check(!File(s.task.worktrees[i].worktreePath).exists(), "worktree for repo${i + 1} should be removed")
            check(git.run(repo, "rev-parse", "--verify", "--quiet", "refs/heads/${s.task.branch}").ok, "branch kept in repo${i + 1}")
        }
        assertEquals(listOf("r3", "r1", "r2"), result.task.mergeOrder)
    }

    fun testStopsAtTheFirstConflictLeavesLaterReposUntouchedAndKeepsEveryWorktree() {
        val s = setup()
        work(s)
        // Make repo2's main branch change the same line, so merging the Task branch conflicts.
        Fixtures.commitFile(s.repos[1], "src/app.txt", "line1\nline2\nMAIN CHANGE\n")
        git.run(s.repos[1], "push", "origin", "main")
        val result = CompletionRunner(service).run(s.workspace, s.task, listOf("r1", "r2", "r3"), "msg")
        assertEquals(listOf(Outcome.PUSHED, Outcome.CONFLICT, Outcome.NOT_ATTEMPTED), result.results.map { it.outcome })
        assertEquals(listOf("src/app.txt"), result.results[1].conflictFiles)
        check(!result.completed)
        check(result.task.status != TaskStatus.DONE)
        assertEquals(listOf(true, false, false), result.task.worktrees.map { it.merged })
        check(s.task.worktrees.all { File(it.worktreePath).exists() }, "no worktree may be removed after a failure")
        check(!File(s.repos[2], "src/app.txt").readText().contains("from task 3"), "repo3 must be untouched")
        check(service.mergeInProgress(s.repos[1].path), "the conflicted merge is left for the IDE")
    }

    fun testRunningAgainAfterResolvingTheConflictContinuesWhereItStopped() {
        val s = setup()
        work(s)
        Fixtures.commitFile(s.repos[1], "src/app.txt", "line1\nline2\nMAIN CHANGE\n")
        git.run(s.repos[1], "push", "origin", "main")
        val runner = CompletionRunner(service)
        val first = runner.run(s.workspace, s.task, listOf("r1", "r2", "r3"), "msg")
        check(first.stoppedAt?.repoId == "r2")
        // The user resolves the conflict in the IDE and commits.
        File(s.repos[1], "src/app.txt").writeText("line1\nline2\nresolved\n")
        check(git.run(s.repos[1], "add", "-A").ok)
        check(git.run(s.repos[1], "commit", "--no-edit").ok)
        val second = runner.run(s.workspace, first.task, listOf("r1", "r2", "r3"), "msg")
        assertEquals(listOf(Outcome.SKIPPED, Outcome.PUSHED, Outcome.PUSHED), second.results.map { it.outcome })
        check(second.completed)
        check(s.task.worktrees.none { File(it.worktreePath).exists() })
    }

    fun testUncommittedWorkIsCommittedBeforeMerging() {
        val s = setup(count = 1)
        File(s.task.worktrees[0].worktreePath, "src/new.txt").writeText("agent left this uncommitted\n")
        val result = CompletionRunner(service).run(s.workspace, s.task, listOf("r1"), "Switchyard: TB-1")
        check(result.results[0].committed, "should report that it committed")
        check(File(s.repos[0], "src/new.txt").exists(), "the file should reach the main checkout")
        check(result.completed)
    }

    fun testWithoutARemoteTheMergeStillCountsAndIsReportedHonestly() {
        val s = setup(withRemotes = false, count = 1)
        work(s)
        val result = CompletionRunner(service).run(s.workspace, s.task, listOf("r1"), "m")
        assertEquals(Outcome.MERGED_NO_REMOTE, result.results[0].outcome)
        check(result.results[0].message.contains("nothing was pushed"))
        check(result.completed)
    }

    fun testAFailedPushStopsAndIsRetriedLater() {
        val s = setup(count = 2)
        work(s)
        // Break repo1's remote so the push fails after a successful merge.
        git.run(s.repos[0], "remote", "set-url", "origin", File(s.root, "does-not-exist.git").path)
        val runner = CompletionRunner(service)
        val first = runner.run(s.workspace, s.task, listOf("r1", "r2"), "m")
        assertEquals(listOf(Outcome.FAILED, Outcome.NOT_ATTEMPTED), first.results.map { it.outcome })
        check(first.results[0].message.startsWith("Merged, but the push failed"), first.results[0].message)
        check(!first.task.worktrees[0].merged, "an unpushed merge is not done")
        git.run(s.repos[0], "remote", "set-url", "origin", s.remotes[0].path)
        val second = runner.run(s.workspace, first.task, listOf("r1", "r2"), "m")
        assertEquals(listOf(Outcome.PUSHED, Outcome.PUSHED), second.results.map { it.outcome })
        check(second.completed)
    }

    fun testOrderIsCompletedWithMissingReposAndUnknownIdsDropped() {
        val s = setup(withRemotes = false, count = 3)
        assertEquals(listOf("r3", "r1", "r2"), CompletionRunner(service).normalizeOrder(s.task, listOf("r3", "nope", "r3")))
    }
}

class BridgeProtocolTest {
    fun testParsesARequest() {
        val r = BridgeProtocol.parseRequest("{\"id\":7,\"type\":\"createTask\",\"payload\":{\"ticket\":\"TB-1\"}}")!!
        assertEquals(7L, r.id)
        assertEquals("createTask", r.type)
        assertEquals("TB-1", r.payload["ticket"])
        assertEquals(null, BridgeProtocol.parseRequest("nope"))
        assertEquals(null, BridgeProtocol.parseRequest("{\"id\":1}"))
        assertEquals(emptyMap<String, Any?>(), BridgeProtocol.parseRequest("{\"id\":1,\"type\":\"getState\"}")!!.payload)
    }

    fun testResponsesAndEvents() {
        val ok = Json.parse(BridgeProtocol.ok(3, mapOf("a" to 1))) as Map<*, *>
        assertEquals(true, ok["ok"])
        assertEquals(3L, ok["id"])
        val err = Json.parse(BridgeProtocol.error(4, "bad \"thing\"")) as Map<*, *>
        assertEquals(false, err["ok"])
        assertEquals("bad \"thing\"", err["error"])
        val ev = Json.parse(BridgeProtocol.event("state", listOf(1, 2))) as Map<*, *>
        assertEquals("state", ev["event"])
    }

    fun testUiStateCarriesLiveStatusAndRepoNumbers() {
        val ws = Workspace("w", "Board", listOf(Repo("r1", "web-ui", "/a"), Repo("r2", "orders", "/b")))
        val task = SwitchTask("t1", "w", "TB-1", "Login", "tb-1", "switchyard/tb-1", "r1", listOf(RepoWorktree("r1", "/wa", "main"), RepoWorktree("r2", "/wb", "develop", merged = true)))
        val state = UiState.build(
            Registry(workspaces = listOf(ws), tasks = listOf(task)), "nope",
            statusOf = { TaskStatus.WAITING },
            sourceOf = { StatusSource.HOOKS },
            liveOf = { _, wt -> if (wt.repoId == "r1") RepoLive(RepoStatus("switchyard/tb-1", 4, true, 2)) else RepoLive(null, "folder missing") },
            unsentComments = { 3 },
            hooks = mapOf("installed" to true),
            ide = "WebStorm",
        )
        val parsed = Json.parse(Json.write(state)) as Map<*, *>
        assertEquals("w", parsed["activeWorkspaceId"], "unknown active workspace falls back to the first")
        val t = (parsed["tasks"] as List<*>).single() as Map<*, *>
        assertEquals("WAITING", t["status"])
        assertEquals("Waiting on you", t["statusLabel"])
        assertEquals("HOOKS", t["source"])
        assertEquals(3L, t["unsentComments"])
        val repos = t["repos"] as List<*>
        val r1 = repos[0] as Map<*, *>
        assertEquals(4L, r1["changed"])
        assertEquals(true, r1["isPrimary"])
        assertEquals("web-ui", r1["name"])
        val r2 = repos[1] as Map<*, *>
        assertEquals("folder missing", r2["error"])
        assertEquals(true, r2["merged"])
    }
}
