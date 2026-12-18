package switchyard

import switchyard.core.Repo
import switchyard.core.TaskStatus
import switchyard.core.Workspace
import switchyard.git.ChangedFile
import switchyard.git.CreateResult
import switchyard.git.MergeResult
import switchyard.git.NewTaskRequest
import switchyard.git.PushResult
import switchyard.git.WorktreeService
import java.io.File

class WorktreeServiceTest {
    private val service = WorktreeService()
    private val git = Fixtures.git

    private class Env(val root: File, val repos: List<File>, val workspace: Workspace)

    private fun env(count: Int = 3): Env {
        val root = Fixtures.tempDir()
        val repos = (1..count).map { Fixtures.repo(root, "repo$it", mapOf("src/app.txt" to "line1\nline2\n", "README.md" to "r$it\n")) }
        val ws = Workspace("w", "Board", repos.mapIndexed { i, f -> Repo("r${i + 1}", "repo${i + 1}", f.path, "main") })
        return Env(root, repos, ws)
    }

    private fun request(vararg ids: String, primary: String = ids.first()) = NewTaskRequest("TB-1", "Add login", ids.toList(), primary)

    private fun created(env: Env, vararg ids: String): switchyard.core.SwitchTask {
        val r = service.create(env.workspace, request(*ids), "t1", 1L, 100)
        check(r is CreateResult.Created, "create failed: $r")
        return (r as CreateResult.Created).task
    }

    fun testPlanShowsPathsAndBranchBeforeAnythingIsCreated() {
        val e = env(2)
        val plan = service.plan(e.workspace, request("r1", "r2"))
        assertEquals("tb-1", plan.slug)
        assertEquals("switchyard/tb-1", plan.branch)
        assertEquals(2, plan.worktrees.size)
        check(plan.worktrees[0].path.endsWith("repo1.switchyard${File.separator}tb-1"), plan.worktrees[0].path)
        check(!File(plan.worktrees[0].path).exists(), "plan must not touch the disk")
    }

    fun testCreateMakesOneWorktreePerRepoOnTheSameBranch() {
        val e = env(3)
        val task = created(e, "r1", "r2", "r3")
        assertEquals(3, task.worktrees.size)
        assertEquals(TaskStatus.WAITING, task.status)
        for (wt in task.worktrees) {
            check(File(wt.worktreePath, "src/app.txt").isFile, "worktree missing files: ${wt.worktreePath}")
            assertEquals("switchyard/tb-1", service.currentBranch(wt.worktreePath))
        }
    }

    fun testCreateRollsBackEveryWorktreeWhenALaterRepoFails() {
        val e = env(3)
        // Make repo3 fail at `git worktree add` time: the target path's parent is a file, so it cannot be created.
        val blocker = File(e.repos[2].parentFile, "repo3.switchyard")
        blocker.writeText("i am a file, not a folder")
        val r = service.create(e.workspace, request("r1", "r2", "r3"), "t1", 1L, 100)
        check(r is CreateResult.Failed, "expected failure, got $r")
        for (i in 0..1) {
            check(!File(e.repos[i].parentFile, "repo${i + 1}.switchyard${File.separator}tb-1").exists(), "worktree left behind in repo${i + 1}")
            check(!git.run(e.repos[i], "rev-parse", "--verify", "--quiet", "refs/heads/switchyard/tb-1").ok, "branch left behind in repo${i + 1}")
            check(git.run(e.repos[i], "worktree", "list").out().lines().size == 1, "worktree still registered in repo${i + 1}")
        }
    }

    fun testCreateRefusesAnExistingBranchWithoutTouchingTheDisk() {
        val e = env(2)
        git.run(e.repos[1], "branch", "switchyard/tb-1")
        val r = service.create(e.workspace, request("r1", "r2"), "t1", 1L, 100)
        check(r is CreateResult.Failed, "expected failure")
        check((r as CreateResult.Failed).message.contains("already exists"), r.message)
        check(!File(e.repos[0].parentFile, "repo1.switchyard").exists(), "nothing should have been created in repo1")
    }

    fun testCreateRejectsABadPrimaryAndAnUnknownBaseBranch() {
        val e = env(2)
        check(service.create(e.workspace, request("r1", primary = "r2"), "t", 1L, 100) is CreateResult.Failed)
        val bad = NewTaskRequest("TB-2", "", listOf("r1"), "r1", mapOf("r1" to "nope"))
        val r = service.create(e.workspace, bad, "t", 1L, 100)
        check(r is CreateResult.Failed && r.message.contains("does not exist"), r.toString())
    }

    fun testStatusReportsAheadDirtyAndChangedCounts() {
        val e = env(1)
        val task = created(e, "r1")
        val wt = task.worktrees[0].worktreePath
        var s = service.status(wt, "main")
        assertEquals(0, s.ahead)
        check(!s.uncommitted)
        Fixtures.commitFile(File(wt), "src/app.txt", "line1\nline2\nline3\n")
        File(wt, "src/new.txt").writeText("a\nb\n")
        s = service.status(wt, "main")
        assertEquals(1, s.ahead)
        check(s.uncommitted)
        assertEquals(2, s.changedFiles)
    }

    fun testChangedFilesIncludeCommittedUncommittedAndUntrackedWithCounts() {
        val e = env(1)
        val wt = created(e, "r1").worktrees[0].worktreePath
        Fixtures.commitFile(File(wt), "src/app.txt", "line1\nline2\nline3\n")
        File(wt, "README.md").writeText("changed\n")
        File(wt, "src/untracked.txt").writeText("x\ny\nz\n")
        val files = service.changedFiles(wt, "main").associateBy { it.path }
        assertEquals(setOf("src/app.txt", "README.md", "src/untracked.txt"), files.keys)
        assertEquals(ChangedFile("src/app.txt", 'M', 1, 0), files["src/app.txt"])
        assertEquals('M', files["README.md"]!!.kind)
        check(files["src/untracked.txt"]!!.untracked)
        assertEquals(3, files["src/untracked.txt"]!!.added)
    }

    fun testFileAtBaseReturnsTheOldTextOrNullForNewFiles() {
        val e = env(1)
        val wt = created(e, "r1").worktrees[0].worktreePath
        Fixtures.commitFile(File(wt), "src/app.txt", "changed\n")
        Fixtures.commitFile(File(wt), "src/brand-new.txt", "n\n")
        assertEquals("line1\nline2\n", service.fileAtBase(wt, "main", "src/app.txt"))
        assertEquals(null, service.fileAtBase(wt, "main", "src/brand-new.txt"))
    }

    fun testCommitAllCommitsOnlyWhenThereIsSomethingToCommit() {
        val e = env(1)
        val wt = created(e, "r1").worktrees[0].worktreePath
        assertEquals(false, service.commitAll(wt, "nothing").getOrThrow())
        File(wt, "a.txt").writeText("a\n")
        assertEquals(true, service.commitAll(wt, "add a").getOrThrow())
        check(!service.status(wt, "main").uncommitted)
    }

    fun testMergeNoFastForwardThenRemoveWorktreeKeepsTheBranch() {
        val e = env(1)
        val task = created(e, "r1")
        val wt = task.worktrees[0].worktreePath
        Fixtures.commitFile(File(wt), "src/app.txt", "line1\nline2\nfeature\n")
        val repo = e.repos[0].path
        assertEquals(MergeResult.Merged, service.merge(repo, task.branch, "main", "Merge TB-1"))
        check(File(repo, "src/app.txt").readText().contains("feature"), "main checkout should have the change")
        check(git.run(repo, "log", "--merges", "--oneline").out().isNotEmpty(), "expected a merge commit (--no-ff)")
        assertEquals(MergeResult.AlreadyMerged, service.merge(repo, task.branch, "main", "again"))
        check(service.removeWorktree(repo, wt), "remove failed")
        check(!File(wt).exists(), "worktree folder should be gone")
        check(!File(e.repos[0].parentFile, "repo1.switchyard").exists(), "empty .switchyard folder should be removed")
        check(git.run(repo, "rev-parse", "--verify", "--quiet", "refs/heads/${task.branch}").ok, "branch must be kept")
    }

    fun testMergeConflictLeavesTheMergeInProgressAndListsTheFiles() {
        val e = env(1)
        val task = created(e, "r1")
        val wt = task.worktrees[0].worktreePath
        Fixtures.commitFile(File(wt), "src/app.txt", "line1\nTASK\n")
        Fixtures.commitFile(e.repos[0], "src/app.txt", "line1\nMAIN\n")
        val r = service.merge(e.repos[0].path, task.branch, "main", "Merge")
        check(r is MergeResult.Conflict, "expected conflict, got $r")
        assertEquals(listOf("src/app.txt"), (r as MergeResult.Conflict).files)
        check(service.mergeInProgress(e.repos[0].path), "merge should be left in progress")
        val again = service.merge(e.repos[0].path, task.branch, "main", "Merge")
        check(again is MergeResult.Failed && again.message.contains("in progress"), again.toString())
    }

    fun testMergeRefusesADirtyOrWrongBranchMainCheckout() {
        val e = env(1)
        val task = created(e, "r1")
        Fixtures.commitFile(File(task.worktrees[0].worktreePath), "x.txt", "x\n")
        File(e.repos[0], "README.md").writeText("dirty\n")
        val dirty = service.merge(e.repos[0].path, task.branch, "main", "m")
        check(dirty is MergeResult.Failed && dirty.message.contains("uncommitted"), dirty.toString())
        git.run(e.repos[0], "checkout", "--", "README.md")
        git.run(e.repos[0], "checkout", "-b", "other")
        val wrong = service.merge(e.repos[0].path, task.branch, "main", "m")
        check(wrong is MergeResult.Failed && wrong.message.contains("not 'main'"), wrong.toString())
    }

    fun testPushToARemoteAndNoRemote() {
        val e = env(2)
        assertEquals(PushResult.NoRemote, service.push(e.repos[0].path, "main"))
        val bare = File(e.root, "remote.git")
        check(git.run(e.root, "init", "--bare", "-b", "main", bare.path).ok)
        check(git.run(e.repos[1], "remote", "add", "origin", bare.path).ok)
        assertEquals(PushResult.Pushed, service.push(e.repos[1].path, "main"))
        check(git.run(bare, "rev-parse", "main").ok, "remote should have main")
    }
}
