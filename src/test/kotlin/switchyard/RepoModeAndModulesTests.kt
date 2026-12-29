package switchyard

import switchyard.core.Repo
import switchyard.core.SwitchTask
import switchyard.core.Workspace
import switchyard.git.CreateResult
import switchyard.git.NewTaskRequest
import switchyard.git.NodeModulesShare
import switchyard.git.WorktreeService
import java.io.File
import java.nio.file.Files

/** Bugs: a local branch that was deleted on origin could not be reused; a Task's repos could not change mode; every worktree needed its own npm install. */
class RepoModeAndModulesTests {
    private val service = WorktreeService()
    private val git = Fixtures.git

    private class Env(val root: File, val repos: List<File>, val workspace: Workspace)

    private fun env(count: Int = 2, files: Map<String, String> = mapOf("src/app.txt" to "line1\n")): Env {
        val root = Fixtures.tempDir()
        val repos = (1..count).map { Fixtures.repo(root, "repo$it", files) }
        return Env(root, repos, Workspace("w", "Board", repos.mapIndexed { i, f -> Repo("r${i + 1}", "repo${i + 1}", f.path, "main") }))
    }

    private fun request(vararg ids: String) = NewTaskRequest("TB-1", "Add login", ids.toList(), ids.first())

    private fun created(e: Env, vararg ids: String): SwitchTask {
        val r = service.create(e.workspace, request(*ids), "t1", 1L, 100)
        check(r is CreateResult.Created, "create failed: $r")
        return (r as CreateResult.Created).task
    }

    private fun branchOf(dir: String) = git.run(dir, "rev-parse", "--abbrev-ref", "HEAD").out()

    // ---- marking a Task done ------------------------------------------------------------------------------------------

    /** A Task can be moved to Done without merging: nothing is merged, and the worktrees and branch stay. */
    fun testMarkingATaskDoneMergesAndRemovesNothing() {
        val e = env()
        val task = created(e, "r1", "r2").copy(status = switchyard.core.TaskStatus.WORKING)
        val done = task.markedDone(500L)
        assertEquals(switchyard.core.TaskStatus.DONE, done.status)
        assertEquals(500L, done.doneAt)
        assertEquals(task.worktrees, done.worktrees)
        assertEquals(task.branch, done.branch)
        check(done.worktrees.none { it.merged }, "nothing was merged")
        check(done.worktrees.all { File(it.worktreePath).isDirectory }, "worktrees stay")
    }

    /** Marking a Task that is already Done again keeps the time it finished. */
    fun testMarkingADoneTaskAgainKeepsItsFinishTime() {
        val e = env()
        val once = created(e, "r1").markedDone(500L)
        assertEquals(500L, once.markedDone(900L).doneAt)
    }

    // ---- reusing a local branch --------------------------------------------------------------------------------------

    /** Bug: "branch already exists" stopped a new ticket when the old local branch was still there after its remote copy was deleted. */
    fun testALocalBranchThatIsGoneFromOriginIsReused() {
        val e = env(1)
        val origin = File(e.root, "origin.git")
        check(git.run(e.root, "init", "--bare", "-b", "main", origin.path).ok)
        check(git.run(e.repos[0], "remote", "add", "origin", origin.path).ok)
        check(git.run(e.repos[0], "push", "-u", "origin", "main").ok)
        // The branch was pushed, then merged and deleted on the server, but the local branch stayed.
        check(git.run(e.repos[0], "checkout", "-q", "-b", "Add-login").ok)
        Fixtures.commitFile(e.repos[0], "old.txt", "earlier work\n")
        check(git.run(e.repos[0], "push", "origin", "Add-login").ok)
        check(git.run(e.repos[0], "checkout", "-q", "main").ok)
        check(git.run(origin, "branch", "-D", "Add-login").ok)

        val task = created(e, "r1")
        val wt = task.worktrees.single().worktreePath
        assertEquals("Add-login", branchOf(wt))
        check(File(wt, "old.txt").isFile, "the existing branch's commits must be there")
    }

    fun testALocalBranchIsReusedWithoutAnyRemote() {
        val e = env(2)
        git.run(e.repos[1], "branch", "Add-login")
        val task = created(e, "r1", "r2")
        assertEquals("Add-login", branchOf(task.worktrees[1].worktreePath))
        assertEquals("Add-login", branchOf(task.worktrees[0].worktreePath))
    }

    fun testABranchStillOnOriginOrCheckedOutElsewhereIsStillRefused() {
        val e = env(1)
        check(git.run(e.repos[0], "checkout", "-q", "-b", "Add-login").ok)
        val r = service.create(e.workspace, request("r1"), "t1", 1L, 100)
        check(r is CreateResult.Failed && r.message.contains("checked out"), "a branch checked out in the repo cannot be used twice: $r")
        check(!File(e.repos[0].parentFile, "repo1.switchyard").exists(), "nothing may be created")
    }

    // ---- changing a repo's mode in a running Task --------------------------------------------------------------------

    fun testARepoCanJoinATaskLaterAndComesBackWithItsCommits() {
        val e = env(2)
        val task = created(e, "r1")
        check(task.worktree("r2") == null)
        val added = service.addWorktree(e.workspace, task, "r2").getOrThrow()
        assertEquals("Add-login", branchOf(added.worktreePath))
        File(added.worktreePath, "new.txt").writeText("work\n")
        // Uncommitted work is protected.
        val refused = service.dropWorktree(e.workspace.repo("r2")!!, added)
        check(refused != null && refused.contains("not committed"), "expected a refusal: $refused")
        check(File(added.worktreePath).isDirectory, "the worktree must still be there")
        // Once committed, it can go, and the branch (with the commit) stays for next time.
        check(service.commitAll(added.worktreePath, "work").getOrThrow())
        assertEquals(null, service.dropWorktree(e.workspace.repo("r2")!!, added))
        check(!File(added.worktreePath).exists(), "the worktree folder should be gone")
        check(git.run(e.repos[1], "rev-parse", "--verify", "--quiet", "refs/heads/Add-login").ok, "the branch must be kept")
        val again = service.addWorktree(e.workspace, task, "r2").getOrThrow()
        check(File(again.worktreePath, "new.txt").isFile, "the earlier commit must be back")
    }

    fun testAddingARepoThatAlreadyHasAWorktreeIsRefused() {
        val e = env(2)
        val task = created(e, "r1", "r2")
        check(service.addWorktree(e.workspace, task, "r2").isFailure)
    }

    // ---- sharing node_modules ----------------------------------------------------------------------------------------

    private val pkg = "{\"name\":\"app\",\"version\":\"1.0.0\"}\n"
    private val lock = "{\"lockfileVersion\":3}\n"

    private fun nodeEnv(): Pair<Env, SwitchTask> {
        val e = env(1, mapOf("package.json" to pkg, "package-lock.json" to lock, ".gitignore" to "node_modules/\n"))
        val modules = File(e.repos[0], "node_modules/left-pad")
        modules.mkdirs(); File(modules, "index.js").writeText("module.exports = 1\n")
        return e to created(e, "r1")
    }

    fun testNodeModulesAreLinkedWhenTheLockfileMatches() {
        val (e, task) = nodeEnv()
        val wt = File(task.worktrees[0].worktreePath)
        assertEquals(listOf(""), service.shareNodeModules(e.repos[0].path, wt.path, false))
        check(NodeModulesShare.isLink(File(wt, "node_modules")), "node_modules should be a link")
        check(File(wt, "node_modules/left-pad/index.js").isFile, "the main checkout's modules should be visible")
    }

    /** The link must never reach a commit: .gitignore's `node_modules/` does not match a link, so it goes in info/exclude. */
    fun testTheLinkIsInvisibleToGitAndNeverCommitted() {
        val (e, task) = nodeEnv()
        val wt = File(task.worktrees[0].worktreePath)
        service.shareNodeModules(e.repos[0].path, wt.path, false)
        assertEquals("", git.run(wt, "status", "--porcelain").out())
        File(wt, "feature.txt").writeText("x\n")
        check(service.commitAll(wt.path, "feature").getOrThrow())
        assertEquals("feature.txt", git.run(wt, "show", "--name-only", "--format=", "HEAD").out())
    }

    fun testADifferentLockfileOrPackageJsonMeansANormalInstall() {
        val (e, task) = nodeEnv()
        val wt = File(task.worktrees[0].worktreePath)
        File(wt, "package-lock.json").writeText("{\"lockfileVersion\":3,\"x\":1}\n")
        assertEquals(emptyList<String>(), service.shareNodeModules(e.repos[0].path, wt.path, false))
        check(!File(wt, "node_modules").exists(), "nothing may be linked")
        File(wt, "package-lock.json").writeText(lock)
        File(wt, "package.json").writeText("{\"name\":\"app\",\"version\":\"2.0.0\"}\n")
        assertEquals(emptyList<String>(), service.shareNodeModules(e.repos[0].path, wt.path, false))
    }

    fun testNothingIsLinkedWithoutALockfileOrWithoutMainModules() {
        val e = env(1, mapOf("package.json" to pkg))
        File(e.repos[0], "node_modules/a").mkdirs()
        val task = created(e, "r1")
        assertEquals(emptyList<String>(), service.shareNodeModules(e.repos[0].path, task.worktrees[0].worktreePath, false))
        val (e2, task2) = nodeEnv()
        File(e2.repos[0], "node_modules").deleteRecursively()
        assertEquals(emptyList<String>(), service.shareNodeModules(e2.repos[0].path, task2.worktrees[0].worktreePath, false))
    }

    fun testASubfolderProjectIsLinkedToo() {
        val e = env(1, mapOf("ui/package.json" to pkg, "ui/package-lock.json" to lock))
        File(e.repos[0], "ui/node_modules/dep").mkdirs()
        val task = created(e, "r1")
        val wt = File(task.worktrees[0].worktreePath)
        assertEquals(listOf("ui"), service.shareNodeModules(e.repos[0].path, wt.path, false))
        check(NodeModulesShare.isLink(File(wt, "ui/node_modules")))
        assertEquals("", git.run(wt, "status", "--porcelain").out())
    }

    /** Removing a worktree must not delete through the link into the main checkout's modules. */
    fun testRemovingAWorktreeLeavesTheMainModulesAlone() {
        val (e, task) = nodeEnv()
        val wt = task.worktrees[0].worktreePath
        service.shareNodeModules(e.repos[0].path, wt, false)
        check(service.removeWorktree(e.repos[0].path, wt))
        check(!File(wt).exists(), "worktree folder should be gone")
        check(File(e.repos[0], "node_modules/left-pad/index.js").isFile, "the main checkout's node_modules must be untouched")
    }

    fun testDroppingARepoWithLinkedModulesLeavesTheMainModulesAlone() {
        val (e, task) = nodeEnv()
        val wt = task.worktrees[0]
        service.shareNodeModules(e.repos[0].path, wt.worktreePath, false)
        assertEquals(null, service.dropWorktree(e.workspace.repo("r1")!!, wt))
        check(File(e.repos[0], "node_modules/left-pad/index.js").isFile, "the main checkout's node_modules must be untouched")
    }

    fun testRedoSetupCanUnlinkSoTheWorktreeGetsItsOwnInstall() {
        val (e, task) = nodeEnv()
        val wt = File(task.worktrees[0].worktreePath)
        service.shareNodeModules(e.repos[0].path, wt.path, false)
        check(NodeModulesShare.hasLink(wt))
        assertEquals(1, NodeModulesShare.unlinkAll(wt))
        check(!File(wt, "node_modules").exists() && !NodeModulesShare.hasLink(wt))
        check(File(e.repos[0], "node_modules/left-pad/index.js").isFile)
    }

    fun testOnlyPlainInstallLinesAreDroppedWhenModulesAreLinked() {
        for (ok in listOf("npm install", "npm i", "npm ci", "pnpm install", "yarn", "yarn install", "bun install", "npm install --legacy-peer-deps")) check(NodeModulesShare.isInstallCommand(ok), ok)
        for (no in listOf("npm run build", "npm install lodash", "pnpm build", "dotnet restore", "npm install && npm run build")) check(!NodeModulesShare.isInstallCommand(no), no)
    }
}
