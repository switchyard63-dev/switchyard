package switchyard

import java.io.File
import java.nio.file.Files
import switchyard.chat.ReadOnlyGuard
import switchyard.core.Registry
import switchyard.core.RegistryStore
import switchyard.core.RegistryCodec
import switchyard.core.Repo
import switchyard.core.SwitchTask
import switchyard.core.TaskStatus
import switchyard.core.UiState
import switchyard.core.RepoLive
import switchyard.core.Workspace
import switchyard.core.protectedRoots
import switchyard.core.readOnlySources
import switchyard.git.CompletionRunner
import switchyard.git.CreateResult
import switchyard.git.NewTaskRequest
import switchyard.git.ReviewRunner
import switchyard.git.WorktreeService
import switchyard.status.StatusSource

/** A read-only Repo read from a chosen branch: the Task gets its own detached checkout of it. */
class ReadOnlyBranchTests {
    private val service = WorktreeService()
    private val git = Fixtures.git

    private class Env(val root: File, val app: File, val docs: File, val lib: File, val ws: Workspace)

    /**
     * `docs` has an origin whose `release` is ahead of the local `release`, a local-only `draft`, and is checked out on `work`
     * with a changed and an untracked file.
     */
    private fun env(): Env {
        val root = Fixtures.tempDir("read")
        val app = Fixtures.repo(root, "app")
        val origin = File(root, "origin.git").also { it.mkdirs() }
        check(git.run(origin, "init", "--bare", "-b", "main").ok)
        val docs = Fixtures.repo(root, "docs", mapOf("guide.txt" to "main\n"))
        check(git.run(docs, "remote", "add", "origin", origin.path).ok)
        check(git.run(docs, "push", "origin", "main").ok)
        check(git.run(docs, "checkout", "-b", "release").ok)
        Fixtures.commitFile(docs, "guide.txt", "release on origin\n")
        check(git.run(docs, "push", "origin", "release").ok)
        check(git.run(docs, "reset", "--hard", "HEAD~1").ok)
        check(git.run(docs, "checkout", "-b", "draft", "main").ok)
        Fixtures.commitFile(docs, "guide.txt", "local draft\n")
        check(git.run(docs, "checkout", "-b", "work", "main").ok)
        File(docs, "guide.txt").writeText("not committed\n")
        File(docs, "new.txt").writeText("untracked\n")
        val lib = Fixtures.repo(root, "lib")
        val ws = Workspace("w", "Mine", listOf(Repo("app", "app", app.path), Repo("docs", "docs", docs.path), Repo("lib", "lib", lib.path)))
        return Env(root, app, docs, lib, ws)
    }

    private fun request(branches: Map<String, String>, readOnly: List<String> = listOf("docs")) =
        NewTaskRequest("TB-1", "Add login", listOf("app"), "app", readOnlyRepoIds = readOnly, readOnlyBranches = branches)

    private fun created(e: Env, branches: Map<String, String> = mapOf("docs" to "release"), readOnly: List<String> = listOf("docs"), id: String = "t1"): SwitchTask {
        val r = service.create(e.ws, if (id == "t1") request(branches, readOnly) else request(branches, readOnly).copy(ticket = id, title = id), id, 1L, 100)
        check(r is CreateResult.Created, "create failed: $r")
        return (r as CreateResult.Created).task
    }

    private fun state(repo: File) = listOf(
        git.run(repo, "rev-parse", "--abbrev-ref", "HEAD").out(), git.run(repo, "rev-parse", "HEAD").out(),
        git.run(repo, "status", "--porcelain").out(), File(repo, "guide.txt").readText(),
    )

    private fun worktrees(repo: File) = git.run(repo, "worktree", "list").out().lines().size

    private fun assertNothingLeft(e: Env) {
        for (repo in listOf(e.app, e.docs, e.lib)) {
            assertEquals(1, worktrees(repo), "worktrees of ${repo.name}")
            check(!File(e.root, "${repo.name}.switchyard").isDirectory, "folder left for ${repo.name}")
        }
        assertEquals(false, git.run(e.app, "rev-parse", "--verify", "--quiet", "refs/heads/Add-login").ok)
    }

    fun testTheCheckoutHoldsOriginsVersionAndTheRepoFolderIsUntouched() {
        val e = env()
        val before = state(e.docs)
        val task = created(e)
        val checkout = task.readOnlyCheckouts.single()
        assertEquals("release", checkout.branch)
        check(checkout.path != e.docs.path)
        assertEquals("release on origin\n", File(checkout.path, "guide.txt").readText())
        assertEquals(false, File(checkout.path, "new.txt").exists())
        assertEquals("HEAD", git.run(checkout.path, "rev-parse", "--abbrev-ref", "HEAD").out(), "detached")
        assertEquals(before, state(e.docs))
        assertEquals(listOf("app"), task.worktrees.map { it.repoId })
    }

    fun testALocalOnlyBranchAndTheBranchCheckedOutInTheRepoCanBeRead() {
        val e = env()
        assertEquals("local draft\n", File(created(e, mapOf("docs" to "draft")).readOnlyCheckouts.single().path, "guide.txt").readText())
        // `work` is checked out in the repo itself, which a detached checkout does not mind; the uncommitted change stays behind.
        assertEquals("main\n", File(created(e, mapOf("docs" to "work"), id = "t2").readOnlyCheckouts.single().path, "guide.txt").readText())
    }

    fun testTwoTasksWithOneNameReadTheirOwnCheckouts() {
        val e = env()
        val first = created(e, readOnly = listOf("docs"))
        val r = service.create(e.ws, request(mapOf("docs" to "release")).copy(title = "Other title"), "t2", 1L, 200)
        // Same ticket, so the same slug: the writable worktree path is taken, which is refused as before.
        check(r is CreateResult.Failed, r.toString())
        val other = service.create(e.ws, NewTaskRequest("TB-1", "Other", listOf("lib"), "lib", readOnlyRepoIds = listOf("docs"), readOnlyBranches = mapOf("docs" to "release")), "t3", 1L, 200)
        check(other is CreateResult.Created, other.toString())
        check((other as CreateResult.Created).task.readOnlyCheckouts.single().path != first.readOnlyCheckouts.single().path)
    }

    fun testCurrentFolderMakesNoCheckout() {
        val e = env()
        val task = created(e, emptyMap())
        assertEquals(emptyList<Any>(), task.readOnlyCheckouts)
        assertEquals(1, worktrees(e.docs))
        assertEquals(e.docs.path, task.readOnlySources(e.ws).single().path)
        // A branch for a Repo that is not read is ignored.
        assertEquals(emptyList<Any>(), created(e, mapOf("lib" to "main"), id = "t2").readOnlyCheckouts)
    }

    fun testAnUnknownBranchFailsBeforeAnythingIsCreated() {
        val e = env()
        val r = service.create(e.ws, request(mapOf("docs" to "nope")), "t1", 1L, 100)
        check(r is CreateResult.Failed && r.message.contains("docs") && r.message.contains("nope"), r.toString())
        assertNothingLeft(e)
    }

    fun testAFailedCheckoutRemovesEverythingAlreadyMade() {
        val e = env()
        File(e.root, "lib.switchyard").writeText("i am a file, not a folder")
        val r = service.create(e.ws, request(mapOf("docs" to "release", "lib" to "main"), listOf("docs", "lib")), "t1", 1L, 100)
        check(r is CreateResult.Failed && r.message.startsWith("lib:"), r.toString())
        assertNothingLeft(e)
        check(File(e.root, "lib.switchyard").isFile, "the user's file was removed")
    }

    fun testACheckoutGitLeftHalfMadeIsRemoved() {
        val e = env()
        // git keeps the worktree when the post-checkout hook fails, but reports failure.
        val hook = File(e.docs, ".git/hooks/post-checkout")
        hook.writeText("#!/bin/sh\nexit 1\n")
        hook.setExecutable(true)
        val r = service.create(e.ws, request(mapOf("docs" to "release")), "t1", 1L, 100)
        check(r is CreateResult.Failed, r.toString())
        assertNothingLeft(e)
    }

    fun testDiscardRemovesTheCheckout() {
        val e = env()
        val before = state(e.docs)
        val task = created(e)
        File(task.readOnlyCheckouts.single().path, "scratch.txt").writeText("left by a command\n")
        service.discard(e.ws, task)
        assertNothingLeft(Env(e.root, e.app, e.docs, e.lib, e.ws))
        assertEquals(before, state(e.docs))
    }

    fun testTheCheckoutIsRemovedEvenIfTheRepoLeftTheWorkspace() {
        val e = env()
        val task = created(e)
        service.discard(e.ws.copy(repos = e.ws.repos.filter { it.id != "docs" }), task)
        check(!File(task.readOnlyCheckouts.single().path).exists())
        assertEquals(1, worktrees(e.docs))
    }

    fun testFinishingByReviewRemovesTheCheckout() {
        val e = env()
        val task = created(e)
        val done = ReviewRunner(service).markMerged(e.ws, task, "app")
        assertEquals(TaskStatus.DONE, done.status)
        check(!File(task.readOnlyCheckouts.single().path).exists())
        assertEquals(1, worktrees(e.docs))
    }

    fun testCompletingRemovesTheCheckout() {
        val e = env()
        val task = created(e)
        Fixtures.commitFile(File(task.worktrees.single().worktreePath), "a.txt", "a\n")
        val result = CompletionRunner(service).run(e.ws, task, emptyList(), "done")
        assertEquals(true, result.completed, result.results.toString())
        check(!File(task.readOnlyCheckouts.single().path).exists())
    }

    fun testTheChoiceAndCheckoutSurviveARestart() {
        val e = env()
        val task = created(e)
        val store = RegistryStore(File(e.root, "registry.json").toPath())
        store.save(Registry(workspaces = listOf(e.ws), tasks = listOf(task)))
        val loaded = store.load().tasks.single()
        assertEquals(task.readOnlyCheckouts, loaded.readOnlyCheckouts)
        val source = loaded.readOnlySources(e.ws).single()
        assertEquals("release", source.branch)
        assertEquals("release on origin\n", File(source.path, "guide.txt").readText())
    }

    fun testATaskSavedBeforeThisChangeStillLoadsAndReadsTheRepoFolder() {
        val json = """{"version":1,"workspaces":[],"tasks":[{"id":"t0","slug":"old","readOnlyRepoIds":["docs"],"worktrees":[]}]}"""
        val task = RegistryCodec.fromJson(json).tasks.single()
        assertEquals(listOf("docs"), task.readOnlyRepoIds)
        assertEquals(emptyList<Any>(), task.readOnlyCheckouts)
        val ws = Workspace("w", "W", listOf(Repo("docs", "docs", "/r/docs")))
        assertEquals(listOf("/r/docs" to ""), task.readOnlySources(ws).map { it.path to it.branch })
    }

    fun testTheUiIsToldTheBranchAndWhereItIsRead() {
        val e = env()
        val task = created(e, mapOf("docs" to "release"), listOf("docs", "lib"))
        val state = UiState.build(Registry(workspaces = listOf(e.ws), tasks = listOf(task)), "w", { it.status }, { StatusSource.CHAT }, { _, _ -> RepoLive(null) }, { 0 }, emptyMap(), "IDE")
        val shown = ((state["tasks"] as List<*>).single() as Map<*, *>)["readOnlyRepos"] as List<*>
        assertEquals(
            listOf(listOf("docs", task.readOnlyCheckouts.single().path, "release"), listOf("lib", e.lib.path, "")),
            shown.map { val m = it as Map<*, *>; listOf(m["repoId"], m["path"], m["branch"]) },
        )
    }

    fun testTheAgentMayNotChangeTheCheckoutOrTheRepoFolderBehindIt() {
        val e = env()
        val task = created(e)
        val checkout = task.readOnlyCheckouts.single().path
        val app = task.worktrees.single().worktreePath
        val roots = task.readOnlySources(e.ws).protectedRoots(listOf(app))
        fun blocked(path: String) = ReadOnlyGuard.blockedRoot(mapOf("kind" to "edit", "locations" to listOf(mapOf("path" to path))), roots, windows = false) != null
        assertEquals(true, blocked("$checkout/guide.txt"))
        assertEquals(true, blocked("${e.docs.path}/guide.txt"))
        assertEquals(true, blocked("$app/../../docs.switchyard/${File(checkout).name}/guide.txt"), "a path with .. in it")
        assertEquals(false, blocked("$app/a.txt"))
    }

    fun testADoubledSlashDoesNotHideAPathFromTheGuard() {
        assertEquals(true, ReadOnlyGuard.inside("/r/app//../docs/guide.txt", "/r/docs", windows = false))
        assertEquals(true, ReadOnlyGuard.inside("/r//docs/guide.txt", "/r/docs", windows = false))
        assertEquals(true, ReadOnlyGuard.inside("//server/share/docs/a", "//server/share/docs", windows = true))
        assertEquals(false, ReadOnlyGuard.inside("/server/share/docs/a", "//server/share/docs", windows = true))
    }

    fun testARepoFolderThatHoldsAWritableWorktreeDoesNotBlockIt() {
        val source = switchyard.core.ReadOnlySource(Repo("outer", "outer", "/r/outer"), "/r/outer.switchyard/x.read-1", "main")
        assertEquals(listOf("/r/outer.switchyard/x.read-1"), listOf(source).protectedRoots(listOf("/r/outer/inner.switchyard/x")))
    }

    fun testRemovalNeverDeletesTheRepoFolder() {
        val e = env()
        assertEquals(false, service.removeWorktree(e.docs.path, e.docs.path))
        assertEquals(false, service.removeWorktree(e.docs.path, e.root.path))
        assertEquals(false, service.removeWorktree(e.docs.path, ""))
        check(File(e.docs, "guide.txt").isFile && File(e.docs, ".git").isDirectory)
        // A saved checkout path that is not one of ours is left alone.
        val task = created(e)
        service.discard(e.ws, task.copy(readOnlyCheckouts = listOf(task.readOnlyCheckouts.single().copy(path = e.lib.path))))
        check(File(e.lib, "README.md").isFile)
    }

    fun testRemovalDoesNotFollowLinksOutOfTheCheckout() {
        val e = env()
        val checkout = created(e).readOnlyCheckouts.single().path
        Files.createSymbolicLink(File(checkout, "link").toPath(), e.lib.toPath())
        // With its .git file gone git refuses to remove it, so the folder is deleted by hand.
        File(checkout, ".git").delete()
        service.removeWorktree(e.docs.path, checkout)
        check(!File(checkout).exists())
        check(File(e.lib, "README.md").isFile, "a file outside the checkout was deleted")
    }
}
