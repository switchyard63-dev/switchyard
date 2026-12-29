package switchyard.ide

import com.intellij.ide.util.PropertiesComponent
import com.intellij.openapi.application.ApplicationInfo
import com.intellij.openapi.application.EDT
import com.intellij.openapi.fileChooser.FileChooser
import com.intellij.openapi.fileChooser.FileChooserDescriptorFactory
import com.intellij.openapi.project.Project
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import switchyard.core.Agents
import switchyard.core.BridgeRequest
import switchyard.core.Naming
import switchyard.core.RunDetect
import switchyard.core.RunPlanner
import switchyard.core.RunPorts
import switchyard.core.Repo
import switchyard.core.TaskStatus
import switchyard.core.UiState
import switchyard.core.Workspace
import switchyard.git.CompletionRunner
import switchyard.git.CreateResult
import switchyard.git.MergeResult
import switchyard.git.NewTaskRequest
import switchyard.git.ReviewRunner
import switchyard.core.SwitchTask
import switchyard.review.PickedElement
import switchyard.review.ReviewFormatter
import java.io.File
import java.util.UUID

/** Executes the requests the web UI sends. Every method returns plain maps/lists that [switchyard.core.Json] can write. */
class BridgeHandler(
    private val project: Project,
    private val terminal: TerminalAdapter,
    private val diff: DiffReview,
    private val designMode: (taskId: String, url: String) -> Unit,
    private val progress: (event: String, payload: Any?) -> Unit,
) {
    private val app get() = SwitchyardApp.get()
    private val props get() = PropertiesComponent.getInstance()

    suspend fun handle(req: BridgeRequest): Any? {
        val p = req.payload
        return when (req.type) {
            "getState" -> state()
            "setActiveWorkspace" -> { props.setValue(ACTIVE_WS, p.s("id")); state() }
            "createWorkspace" -> createWorkspace(p.s("name"))
            "deleteWorkspace" -> deleteWorkspace(p.s("id"))
            "pickFolder" -> pickFolder()
            "inspectFolder" -> inspectFolder(p.sOrNull("workspaceId"), p.s("path"))
            "addRepo" -> addRepo(p.s("workspaceId"), p.s("path"), p.sOrNull("name"), p.bool("prepare", false), p.bool("includeFiles", true))
            "createProject" -> createProject(p.s("workspaceId"), p.s("parent"), p.s("name"))
            "makeFirstCommit" -> makeFirstCommit(p.s("workspaceId"), p.s("repoId"), p.bool("includeFiles", false))
            "removeRepo" -> removeRepo(p.s("workspaceId"), p.s("repoId"))
            "setRepoBase" -> setRepoBase(p.s("workspaceId"), p.s("repoId"), p.s("branch"))
            "setRepoInstructions" -> setRepoInstructions(p.s("workspaceId"), p.s("repoId"), p.sOrNull("text") ?: "")
            "planTask" -> planTask(p)
            "createTask" -> createTask(p)
            "setRepoRun" -> setRepoRun(p.s("workspaceId"), p.s("repoId"), p.sOrNull("command") ?: "", p.sOrNull("url") ?: "", p.sOrNull("setup") ?: "")
            "runRepo" -> runRepo(p.s("taskId"), p.s("repoId"), p["redoSetup"] == true)
            "chatRestart" -> { withContext(Dispatchers.IO) { app.chat.stop(p.s("taskId")) }; chatOpen(p.s("taskId"), false) }
            "detectRun" -> detectRun(p.s("taskId"), p.s("repoId"))
            "attachmentData" -> app.chat.attachmentDataUrl(p.s("taskId"), p.sOrNull("name").orEmpty(), p.sOrNull("file"))
            "agentDocs" -> agentDocs(p.s("taskId"))
            "fileOpen" -> fileOpen(p.s("taskId"), p.s("repoId"), p.s("path"), p.sOrNull("mode") ?: "system")
            "attachments" -> app.chat.listAttachments(p.s("taskId"))
            "attachmentOpen" -> attachmentOpen(p.s("taskId"), p.s("file"), p.sOrNull("mode") ?: "system")
            "openAttachment" -> { val f = app.chat.attachmentFile(p.s("taskId"), p.s("name")) ?: error("That attachment is no longer on disk."); com.intellij.openapi.application.ApplicationManager.getApplication().invokeLater { com.intellij.ide.actions.RevealFileAction.openFile(f) }; null }
            "openFile" -> openFile(p.s("taskId"), p.s("path"), (p.sOrNull("line")?.toDoubleOrNull()?.toInt() ?: 1))
            "openFolder" -> openFolder(p.s("taskId"), p.s("repoId"), p.sOrNull("which") ?: "worktree")
            "restartRun" -> { terminal.stopRun(p.s("taskId"), p.s("repoId")); runRepo(p.s("taskId"), p.s("repoId")) }
            "openRunUrl" -> openRunUrl(p.s("taskId"), p.s("repoId"))
            "stopRun" -> { terminal.stopRun(p.s("taskId"), p.s("repoId")); null }
            "openTask" -> openTask(p.s("taskId"), p.sOrNull("mode") ?: "auto")
            "stopTask" -> { terminal.close(p.s("taskId")); app.chat.stop(p.s("taskId")); null }
            "chatOpen" -> chatOpen(p.s("taskId"), p.bool("fresh", false))
            "chatGet" -> app.chat.snapshot(p.s("taskId"))
            "chatSend" -> { app.chat.send(p.s("taskId"), p.sOrNull("text").orEmpty(), attachments(p), p.sOrNull("context").orEmpty())?.let { error(it) }; null }
            "ghostOpen" -> withContext(Dispatchers.IO) { mapOf("id" to app.chat.ghostOpen(p.sOrNull("agent").orEmpty(), copilotExe(), claudeAcp())) }
            "ghostClose" -> { app.chat.ghostClose(p.s("id")); null }
            "sideAsk" -> sideAsk(p.s("taskId"), p.s("anchorId"), p.sOrNull("text").orEmpty())
            "sideClose" -> { app.chat.sideClose(p.s("taskId"), p.s("anchorId")); null }
            "setDesignDir" -> setDesignDir(p.s("taskId"), p.sOrNull("path").orEmpty())
            "markTaskDone" -> markTaskDone(p.s("taskId"))
            "setTaskRepoMode" -> setTaskRepoMode(p.s("taskId"), p.s("repoId"), p.s("mode"))
            "chatCancel" -> { app.chat.cancel(p.s("taskId")); null }
            "chatAnswer" -> { app.chat.answer(p.s("taskId"), p["requestId"], p.sOrNull("optionId")); null }
            "chatSetModel" -> { withContext(Dispatchers.IO) { ensureChatReady(p.s("taskId")); app.chat.setModel(p.s("taskId"), p.s("modelId")) }?.let { error(it) }; null }
            "chatSetEffort" -> { withContext(Dispatchers.IO) { ensureChatReady(p.s("taskId")); app.chat.setEffort(p.s("taskId"), p.s("value")) }?.let { error(it) }; null }
            "projectStats" -> app.usage.summed()
            "dailyStats" -> app.usage.daily()
            "modelCatalog" -> withContext(Dispatchers.IO) { ModelCatalog.load(p.bool("refresh", false)) }
            "chatStop" -> { app.chat.stop(p.s("taskId")); null }
            "discardTask" -> discardTask(p.s("taskId"))
            "getChanges" -> changes(p.s("taskId"))
            "fileProgress" -> fileProgress(p.s("taskId"))
            "openDiff" -> { diff.open(p.s("taskId"), p.s("repoId"), p.s("path")); null }
            "addComment" -> addComment(p)
            "removeComment" -> { app.review.remove(p.s("id")); app.fireCommentsChanged(); null }
            "getComments" -> UiState.comments(app.review.forTask(p.s("taskId")))
            "sendReview" -> sendReview(p.s("taskId"))
            "repoBranches" -> repoBranches(p.s("workspaceId"), p.s("repoId"))
            "openLink" -> openLink(p.s("url"))
            "openMergeRequest" -> openMergeRequest(p.s("taskId"), p.s("repoId"))
            "reviewPush" -> reviewPush(p)
            "reviewCheck" -> reviewCheck(p.s("taskId"))
            "reviewUpdate" -> reviewUpdate(p.s("taskId"), p.s("repoId"))
            "reviewMarkMerged" -> reviewMarkMerged(p.s("taskId"), p.s("repoId"))
            "completePlan" -> completePlan(p.s("taskId"))
            "completeTask" -> completeTask(p)
            "hooksStatus" -> hooks()
            "hooksPreview" -> app.hookInstaller().files().map { mapOf("path" to it.path.toString(), "content" to it.content) }
            "hooksInstall" -> { app.hookInstaller().install(); app.fireChanged(); hooks() }
            "hooksUninstall" -> { app.hookInstaller().uninstall(); app.fireChanged(); hooks() }
            "getSettings" -> settings()
            "setSettings" -> {
                p.sOrNull("copilotExe")?.let { props.setValue(COPILOT_EXE, it.trim().ifEmpty { "copilot" }) }
                p.sOrNull("claudeAcp")?.let { props.setValue(CLAUDE_ACP, it.trim().ifEmpty { Agents.DEFAULT_CLAUDE_ACP }) }
                p.sOrNull("ideMcpUrl")?.let { props.setValue(IDE_MCP_URL, it.trim()) }
                p.sOrNull("claudeExe")?.let { props.setValue(CLAUDE_EXE, it.trim().ifEmpty { Agents.DEFAULT_CLAUDE_EXE }) }
                p.sOrNull("subagentModel")?.let { props.setValue(SUBAGENT_MODEL, it.trim().take(100)) }
                settings()
            }
            "designOpen" -> { designMode(p.s("taskId"), p.s("url")); null }
            else -> error("Unknown request '${req.type}'")
        }
    }

    // ---- state ---------------------------------------------------------------------------------------------------

    fun state(): Map<String, Any?> = UiState.build(
        app.registry(),
        props.getValue(ACTIVE_WS),
        statusOf = app::statusOf,
        sourceOf = app::sourceOf,
        liveOf = app::liveOf,
        unsentComments = { app.review.unsent(it.id).size },
        hooks = hooks() + settings(),
        ide = ApplicationInfo.getInstance().versionName,
        inTerminal = { terminal.isOpen(it.id) },
        isRunning = { t, repoId -> terminal.isRunning(t.id, repoId) },
        runUrlOf = { t, repoId -> terminal.urlOf(t.id, repoId) },
        ghosts = { app.chat.ghostList() },
    )

    private fun hooks(): Map<String, Any?> {
        val h = app.hookInstaller()
        return mapOf(
            "installed" to h.isInstalled(),
            "disabledBySettings" to h.hooksDisabledBySettings(),
            "configFile" to h.configFile.toString(),
        )
    }

    private fun settings(): Map<String, Any?> = mapOf("copilotExe" to copilotExe(), "claudeAcp" to claudeAcp(), "claudeExe" to claudeExe(), "ideMcpUrl" to ideMcpUrl(), "subagentModel" to subagentModel())

    private fun copilotExe(): String = props.getValue(COPILOT_EXE, "copilot")
    private fun claudeAcp(): String = props.getValue(CLAUDE_ACP, Agents.DEFAULT_CLAUDE_ACP)
    @Suppress("UNCHECKED_CAST")
    private fun attachments(p: Map<String, Any?>): List<ChatService.Attachment> =
        (p["images"] as? List<Map<String, Any?>>).orEmpty().mapNotNull { m ->
            val data = m["data"] as? String ?: return@mapNotNull null
            ChatService.Attachment((m["name"] as? String).orEmpty().ifBlank { "image" }, (m["mime"] as? String).orEmpty().ifBlank { "image/png" }, data)
        }

    private fun setDesignDir(taskId: String, path: String): Any? {
        val task = app.registry().task(taskId) ?: error("Unknown Task.")
        val dir = path.trim()
        if (dir.isNotEmpty()) require(File(dir).isDirectory) { "$dir is not a folder." }
        app.replaceTask(task.copy(designDir = dir))
        return state()
    }

    /**
     * Changes how one Repo takes part in a Task: "edit" (a worktree on the Task's branch), "read" (the agent may read it, no worktree) or
     * "skip" (not part of the Task). Going from edit to anything else keeps the branch, so going back loses nothing.
     */
    /** Moves a Task to Done without merging or deleting anything: the agent, terminal and runs stop, and the branches and worktrees stay as they are. */
    private suspend fun markTaskDone(taskId: String): Any? = withContext(Dispatchers.IO) {
        val task = app.registry().task(taskId) ?: error("Unknown Task.")
        if (task.status != TaskStatus.DONE) {
            terminal.close(task.id)
            app.chat.stop(task.id)
            task.worktrees.forEach { terminal.stopRun(task.id, it.repoId) }
            app.replaceTask(task.markedDone(System.currentTimeMillis()))
        }
        state()
    }

    private suspend fun setTaskRepoMode(taskId: String, repoId: String, mode: String): Any? = withContext(Dispatchers.IO) {
        require(mode == "edit" || mode == "read" || mode == "skip") { "Unknown mode." }
        val task = app.registry().task(taskId) ?: error("Unknown Task.")
        val ws = app.registry().workspace(task.workspaceId) ?: error("Unknown Workspace.")
        val repo = ws.repo(repoId) ?: error("Unknown Repo.")
        val current = if (task.worktree(repoId) != null) "edit" else if (repoId in task.readOnlyRepoIds) "read" else "skip"
        if (mode == current) return@withContext state()
        require(repoId != task.primaryRepoId) { "${repo.name} is this Task's primary repo, so it has to stay editable." }
        var next = task
        if (current == "read") {
            // A read-only repo that was given its own branch has a checkout folder, which goes when the repo stops being read-only.
            val gone = task.readOnlyCheckouts.filter { it.repoId == repoId }
            if (gone.isNotEmpty()) app.worktrees.removeReadOnlyCheckouts(task.copy(readOnlyCheckouts = gone))
            next = next.copy(readOnlyCheckouts = next.readOnlyCheckouts.filter { it.repoId != repoId })
        }
        if (current == "edit") {
            val wt = task.worktree(repoId)!!
            require(!wt.merged) { "${repo.name} is already merged in this Task." }
            terminal.stopRun(taskId, repoId)
            app.worktrees.dropWorktree(repo, wt)?.let { error(it) }
            next = next.copy(worktrees = next.worktrees.filter { it.repoId != repoId })
        }
        if (mode == "edit") {
            val wt = app.worktrees.addWorktree(ws, next, repoId).getOrElse { error(it.message ?: "Could not make the worktree.") }
            next = next.copy(worktrees = next.worktrees + wt)
        }
        val readOnly = next.readOnlyRepoIds.filter { it != repoId } + if (mode == "read") listOf(repoId) else emptyList()
        app.replaceTask(next.copy(readOnlyRepoIds = readOnly))
        state()
    }

    private fun ideMcpUrl(): String = props.getValue(IDE_MCP_URL, "")
    private fun subagentModel(): String = props.getValue(SUBAGENT_MODEL, "")
    private fun claudeExe(): String = props.getValue(CLAUDE_EXE, Agents.DEFAULT_CLAUDE_EXE)

    // ---- workspaces and repos --------------------------------------------------------------------------------------

    private fun createWorkspace(name: String): Any? {
        require(name.isNotBlank()) { "Give the Workspace a name." }
        val ws = Workspace(newId(), name.trim())
        app.update { it.copy(workspaces = it.workspaces + ws) }
        props.setValue(ACTIVE_WS, ws.id)
        return state()
    }

    private fun deleteWorkspace(id: String): Any? {
        require(app.registry().tasks.none { it.workspaceId == id }) { "Remove or complete this Workspace's Tasks first." }
        app.update { r -> r.copy(workspaces = r.workspaces.filterNot { it.id == id }) }
        return state()
    }

    private suspend fun pickFolder(): Any? = withContext(Dispatchers.EDT) {
        // Modal chooser; returns null when the user cancels.
        FileChooser.chooseFile(FileChooserDescriptorFactory.createSingleFolderDescriptor(), project, null)?.let { mapOf("path" to it.path) }
    }

    /** What a folder is, so the Add repo dialog can offer to create the repository or make a first commit before adding it. */
    private suspend fun inspectFolder(workspaceId: String?, path: String): Any? = withContext(Dispatchers.IO) {
        val dir = File(path).absoluteFile
        val i = app.repoSetup.inspect(dir.path)
        val added = workspaceId?.let { app.registry().workspace(it) }?.repos?.firstOrNull { sameFolder(it.path, dir) }
        mapOf("kind" to i.kind.name.lowercase(), "branch" to i.branch, "files" to i.files, "hasGitignore" to i.hasGitignore, "added" to added?.name)
    }

    private fun sameFolder(a: String, b: File) = runCatching { File(a).canonicalFile == b.canonicalFile }.getOrDefault(false)

    /** Repos saved with "HEAD" as their base branch (older versions did that for a repo with no commits) get their real branch. Returns the fresh Workspace. */
    private fun healBases(workspaceId: String): Workspace? {
        val ws = app.registry().workspace(workspaceId) ?: return null
        val fixes = ws.repos.filter { it.defaultBranch.isBlank() || it.defaultBranch == "HEAD" }
            .mapNotNull { r -> app.repoSetup.healedBase(r.defaultBranch, app.repoSetup.inspect(r.path))?.let { r.id to it } }.toMap()
        if (fixes.isEmpty()) return ws
        app.update { reg -> reg.copy(workspaces = reg.workspaces.map { w -> if (w.id == workspaceId) w.copy(repos = w.repos.map { x -> fixes[x.id]?.let { x.copy(defaultBranch = it) } ?: x }) else w }) }
        return app.registry().workspace(workspaceId)
    }

    private suspend fun addRepo(workspaceId: String, path: String, name: String?, prepare: Boolean, includeFiles: Boolean): Any? = withContext(Dispatchers.IO) {
        val ws = healBases(workspaceId) ?: error("Unknown Workspace.")
        val dir = File(path).canonicalFile
        require(dir.isDirectory) { "Folder not found: ${dir.path}" }
        val info = app.repoSetup.inspect(dir.path)
        val existing = ws.repos.firstOrNull { sameFolder(it.path, dir) }
        if (info.kind != switchyard.git.FolderKind.READY) {
            // Never change a folder unless the person said to.
            require(prepare) { if (info.kind == switchyard.git.FolderKind.NOT_GIT) "${dir.path} is not a git repository yet." else "${dir.path} has no commits yet." }
            val r = app.repoSetup.prepare(dir.path, includeFiles)
            require(r.ok) { r.error ?: "Could not set up the repository." }
            // Already in the Workspace (added before it had commits): it is repaired, not added twice.
            if (existing != null) { healBases(workspaceId); return@withContext state() }
        }
        require(existing == null) { "That Repo is already in this Workspace." }
        registerRepo(workspaceId, dir, name)
        state()
    }

    private fun registerRepo(workspaceId: String, dir: File, name: String?) {
        val branch = app.worktrees.defaultBase(dir.path)
        val repo = Repo(newId(), name?.takeIf { it.isNotBlank() } ?: dir.name, dir.path, branch)
        app.update { r -> r.copy(workspaces = r.workspaces.map { if (it.id == workspaceId) it.copy(repos = it.repos + repo) else it }) }
    }

    /** A new folder with git set up, added as a Repo. */
    private suspend fun createProject(workspaceId: String, parent: String, name: String): Any? = withContext(Dispatchers.IO) {
        require(app.registry().workspace(workspaceId) != null) { "Unknown Workspace." }
        val (dir, r) = app.repoSetup.createProject(parent, name)
        require(r.ok && dir != null) { r.error ?: "Could not create the project." }
        registerRepo(workspaceId, dir.canonicalFile, name.trim())
        state()
    }

    /** For a Repo that was added with no commits: makes the first commit and fixes the base branch that was saved as "HEAD". */
    private suspend fun makeFirstCommit(workspaceId: String, repoId: String, includeFiles: Boolean): Any? = withContext(Dispatchers.IO) {
        val repo = app.registry().workspace(workspaceId)?.repo(repoId) ?: error("Unknown Repo.")
        val r = app.repoSetup.prepare(repo.path, includeFiles)
        require(r.ok) { r.error ?: "Could not make the first commit." }
        if (r.branch.isNotBlank() && r.branch != repo.defaultBranch) {
            app.update { reg -> reg.copy(workspaces = reg.workspaces.map { w -> if (w.id == workspaceId) w.copy(repos = w.repos.map { x -> if (x.id == repoId) x.copy(defaultBranch = r.branch) else x }) else w }) }
        }
        state()
    }

    private fun setRepoInstructions(workspaceId: String, repoId: String, text: String): Any? {
        require(app.registry().workspace(workspaceId)?.repo(repoId) != null) { "Unknown Repo." }
        val clean = text.replace("\r\n", "\n").trim().take(Agents.MAX_INSTRUCTIONS)
        app.update { r -> r.copy(workspaces = r.workspaces.map { w -> if (w.id == workspaceId) w.copy(repos = w.repos.map { x -> if (x.id == repoId) x.copy(instructions = clean) else x }) else w }) }
        return state()
    }

    private suspend fun setRepoBase(workspaceId: String, repoId: String, branch: String): Any? = withContext(Dispatchers.IO) {
        app.update { app.worktrees.withBase(it, workspaceId, repoId, branch) }
        state()
    }

    private fun setRepoRun(workspaceId: String, repoId: String, command: String, url: String, setup: String = ""): Any? {
        require(app.registry().workspace(workspaceId)?.repo(repoId) != null) { "Unknown Repo." }
        // One command per line; a ';' also separates them, so both are stored as lines.
        fun lines(t: String) = RunPlanner.split(t.replace("\r", "")).take(20).joinToString("\n") { it.take(300) }
        val cmd = lines(command)
        val setupCmd = lines(setup)
        val u = url.trim().take(300)
        require(u.isEmpty() || u.startsWith("http://") || u.startsWith("https://")) { "The address must start with http:// or https://." }
        app.update { r -> r.copy(workspaces = r.workspaces.map { w -> if (w.id == workspaceId) w.copy(repos = w.repos.map { x -> if (x.id == repoId) x.copy(runCommand = cmd, runUrl = u, setupCommand = setupCmd) else x }) else w }) }
        return state()
    }

    /** Held while a run picks its port and opens its tab, so "Run all" cannot hand two runs the same port. */
    private val runLock = kotlinx.coroutines.sync.Mutex()

    /** Starts the Repo's run command in a terminal tab in this Task's worktree, then opens the browser once the address answers. */
    private suspend fun runRepo(taskId: String, repoId: String, redoSetup: Boolean = false): Any? {
        val task = app.registry().task(taskId) ?: error("Unknown Task.")
        val repo = app.registry().workspace(task.workspaceId)?.repo(repoId) ?: error("Unknown Repo.")
        val wt = task.worktree(repoId) ?: error("This Task has no worktree for that Repo.")
        require(repo.runCommand.isNotBlank()) { "Set a run command for this Repo first." }
        runLock.withLock {
            // Each run gets its own port, so another Task running the same Repo (or its API) does not clash with this one.
            val alreadyUp = terminal.isRunning(taskId, repoId)
            val port = if (alreadyUp) terminal.portOf(taskId, repoId)
            else RunPorts.basePort(repo.runUrl, repo.runCommand)?.let { base -> withContext(Dispatchers.IO) { RunPorts.choose(base, terminal.portsInUse()) } }
            // Setup commands run once per Task and Repo (again on request), and only when a new run tab is being opened.
            var setupLines = if (!alreadyUp && (!wt.setupDone || redoSetup)) RunPlanner.split(repo.setupCommand) else emptyList()
            // A package install is slow, so the worktree borrows the main checkout's node_modules when both come from the same lockfile.
            // "Redo setup" unlinks first, so it gives the worktree its own real install.
            if (!alreadyUp) {
                val windows = System.getProperty("os.name").startsWith("Windows", ignoreCase = true)
                if (redoSetup) withContext(Dispatchers.IO) { switchyard.git.NodeModulesShare.unlinkAll(java.io.File(wt.worktreePath)) }
                else if (withContext(Dispatchers.IO) { app.worktrees.shareNodeModules(repo.path, wt.worktreePath, windows) }.isNotEmpty()) {
                    setupLines = setupLines.filterNot { switchyard.git.NodeModulesShare.isInstallCommand(it) }
                }
            }
            val plan = RunPlanner.planAll(java.io.File(wt.worktreePath), setupLines, RunPlanner.split(repo.runCommand), System.getProperty("os.name").startsWith("Windows", ignoreCase = true), port)
            plan.error?.let { error(it) }
            val url = if (port != null) RunPorts.addressFor(repo.runUrl, port) else repo.runUrl
            terminal.openRun(task, app.registry().workspace(task.workspaceId), repo.name, repoId, plan.cwd!!.path, plan.command, url, port)
            if (setupLines.isNotEmpty()) app.update { r -> r.copy(tasks = r.tasks.map { t -> if (t.id == taskId) t.copy(worktrees = t.worktrees.map { x -> if (x.repoId == repoId) x.copy(setupDone = true) else x }) else t }) }
        }
        return null
    }

    /** A suggested run command and address for the Repo's worktree, from its own files. Null when nothing is recognised. */
    private suspend fun detectRun(taskId: String, repoId: String): Any? = withContext(Dispatchers.IO) {
        val wt = app.registry().task(taskId)?.worktree(repoId) ?: return@withContext null
        RunDetect.detect(java.io.File(wt.worktreePath))?.let { mapOf("command" to it.command, "url" to it.url, "source" to it.source) }
    }

    /** A plan read from the worktrees' ticket folders or spec checklists, for the Progress tab when the agent sends none. Null when there is nothing to show. */
    private suspend fun fileProgress(taskId: String): Any? = withContext(Dispatchers.IO) {
        val task = app.registry().task(taskId) ?: return@withContext null
        val roots = task.worktrees.filter { !it.merged }.mapNotNull { wt ->
            val dir = wt.worktreePath ?: return@mapNotNull null
            // Files the agent changed or added are looked at first, since a plan it wrote itself is the likeliest to be the live one.
            val touched = runCatching { app.worktrees.changedFiles(dir, wt.baseBranch).filter { it.path.endsWith(".md", true) }.map { it.path.replace('\\', '/') }.toSet() }.getOrDefault(emptySet())
            switchyard.core.ProgressRoot(wt.repoId, java.io.File(dir), touched)
        }
        switchyard.core.ProgressFiles.scan(roots)?.let { pl ->
            mapOf("repoId" to pl.rootId, "source" to pl.source, "kind" to pl.kind,
                "steps" to pl.steps.map { mapOf("content" to it.content, "status" to it.status, "path" to it.path, "line" to it.line) })
        }
    }

    /** Documents and images the agent added to this Task's worktrees (new files only, git-ignored ones left out), oldest listed last. */
    private suspend fun agentDocs(taskId: String): Any? = withContext(Dispatchers.IO) {
        val task = app.registry().task(taskId) ?: error("Unknown Task.")
        val ws = app.registry().workspace(task.workspaceId)
        val all = task.worktrees.filter { !it.merged }.flatMap { wt ->
            app.worktrees.changedFiles(wt.worktreePath, wt.baseBranch).filter { it.kind == 'A' && switchyard.core.AgentDocs.isDocument(it.path) }.mapNotNull { cf ->
                val f = java.io.File(wt.worktreePath, cf.path).takeIf { it.isFile } ?: return@mapNotNull null
                val created = runCatching { java.nio.file.Files.readAttributes(f.toPath(), java.nio.file.attribute.BasicFileAttributes::class.java).creationTime().toMillis() }.getOrDefault(f.lastModified())
                val ext = f.extension.lowercase()
                linkedMapOf<String, Any?>("source" to "agent", "repoId" to wt.repoId, "repoName" to (ws?.repo(wt.repoId)?.name ?: ""), "file" to cf.path, "name" to f.name, "path" to cf.path, "size" to f.length(),
                    "createdAt" to created, "kind" to when (ext) { "png", "jpg", "jpeg", "gif", "webp", "svg" -> "image"; "pdf" -> "pdf"; else -> "text" })
            }
        }
        switchyard.core.AgentDocs.dropHtmlNoise(all) { it["file"].toString() }.sortedByDescending { it["createdAt"] as Long }
    }

    private fun fileOpen(taskId: String, repoId: String, path: String, mode: String): Any? {
        val task = app.registry().task(taskId) ?: error("Unknown Task.")
        val wt = task.worktree(repoId) ?: error("Unknown Repo.")
        val f = java.io.File(wt.worktreePath, path).takeIf { it.isFile } ?: error("That file no longer exists: $path")
        openLocal(f, mode)
        return null
    }

    private fun attachmentOpen(taskId: String, file: String, mode: String): Any? {
        openLocal(app.chat.attachmentByStoredName(taskId, file) ?: error("That file is no longer on disk."), mode)
        return null
    }

    /** mode: "ide" opens it in an editor tab, "folder" shows it in the file manager, anything else opens it with the system's app. */
    private fun openLocal(f: java.io.File, mode: String) {
        com.intellij.openapi.application.ApplicationManager.getApplication().invokeLater {
            when (mode) {
                "folder" -> com.intellij.ide.actions.RevealFileAction.openFile(f)
                "ide" -> {
                    val vf = com.intellij.openapi.vfs.LocalFileSystem.getInstance().refreshAndFindFileByIoFile(f)
                    if (vf != null) com.intellij.openapi.fileEditor.FileEditorManager.getInstance(project).openFile(vf, true)
                }
                else -> com.intellij.ide.BrowserUtil.browse(f)
            }
        }
    }

    /** Opens a file an agent changed in the editor at [line]. Relative paths are looked up in the Task's worktrees. */
    private fun openFile(taskId: String, path: String, line: Int): Any? {
        val task = app.registry().task(taskId) ?: error("Unknown Task.")
        val roots = task.worktrees.mapNotNull { it.worktreePath }
        val f = java.io.File(path).takeIf { it.isAbsolute && it.isFile }
            ?: roots.map { java.io.File(it, path) }.firstOrNull { it.isFile }
            ?: error("That file no longer exists: $path")
        com.intellij.openapi.application.ApplicationManager.getApplication().invokeLater {
            val vf = com.intellij.openapi.vfs.LocalFileSystem.getInstance().refreshAndFindFileByIoFile(f) ?: return@invokeLater
            com.intellij.openapi.fileEditor.OpenFileDescriptor(project, vf, maxOf(0, line - 1), 0).navigate(true)
        }
        return null
    }

    /** Shows a folder in the system file manager: the Task's worktree, or the original Repo folder. */
    private fun openFolder(taskId: String, repoId: String, which: String): Any? {
        val task = app.registry().task(taskId) ?: error("Unknown Task.")
        val path = if (which == "repo") app.registry().workspace(task.workspaceId)?.repo(repoId)?.path else task.worktree(repoId)?.worktreePath
        val dir = java.io.File(path ?: error("Unknown Repo."))
        require(dir.isDirectory) { "That folder no longer exists: ${dir.path}" }
        com.intellij.openapi.application.ApplicationManager.getApplication().invokeLater { com.intellij.ide.actions.RevealFileAction.openDirectory(dir) }
        return null
    }

    private fun openRunUrl(taskId: String, repoId: String): Any? {
        val task = app.registry().task(taskId) ?: error("Unknown Task.")
        val url = terminal.urlOf(taskId, repoId) ?: app.registry().workspace(task.workspaceId)?.repo(repoId)?.runUrl.orEmpty()
        require(url.isNotBlank()) { "Set a browser address for this Repo first." }
        com.intellij.openapi.application.ApplicationManager.getApplication().invokeLater { com.intellij.ide.BrowserUtil.browse(url) }
        return null
    }

    private fun removeRepo(workspaceId: String, repoId: String): Any? {
        require(app.registry().tasks.none { t -> t.workspaceId == workspaceId && t.worktree(repoId) != null && t.status != TaskStatus.DONE }) {
            "A Task still uses this Repo."
        }
        app.update { r -> r.copy(workspaces = r.workspaces.map { if (it.id == workspaceId) it.copy(repos = it.repos.filterNot { x -> x.id == repoId }) else it }) }
        return state()
    }

    // ---- tasks -----------------------------------------------------------------------------------------------------

    private fun request(p: Map<String, Any?>): Pair<Workspace, NewTaskRequest> {
        val ws = healBases(p.s("workspaceId")) ?: error("Unknown Workspace.")
        @Suppress("UNCHECKED_CAST")
        val bases = (p["baseBranches"] as? Map<String, Any?>)?.mapValues { it.value.toString() } ?: emptyMap()
        val ids = (p["repoIds"] as? List<*>)?.map { it.toString() } ?: emptyList()
        val readBranches = (p["readOnlyBranches"] as? Map<String, Any?>)?.mapValues { it.value.toString() } ?: emptyMap()
        return ws to NewTaskRequest(p.s("ticket"), p.sOrNull("title") ?: "", ids, p.sOrNull("primaryRepoId") ?: ids.firstOrNull().orEmpty(), bases, Agents.normalize(p.sOrNull("agent")),
            (p["readOnlyRepoIds"] as? List<*>)?.map { it.toString() }?.filter { it !in ids }.orEmpty(),
            p["ideDatabase"] == true, p.sOrNull("databaseHint").orEmpty(), p.sOrNull("designDir").orEmpty(), readBranches)
    }

    private fun planTask(p: Map<String, Any?>): Any? {
        val (ws, req) = request(p)
        val plan = app.worktrees.plan(ws, req)
        return mapOf(
            "slug" to plan.slug,
            "branch" to plan.branch,
            "worktrees" to plan.worktrees.map { mapOf("repoId" to it.repoId, "repoName" to it.repoName, "path" to it.path, "baseBranch" to it.baseBranch) },
        )
    }

    private suspend fun createTask(p: Map<String, Any?>): Any? {
        val (ws, req) = request(p)
        require(req.ticket.isNotBlank()) { "Enter a ticket id or a short name." }
        val offset = Naming.allocatePortOffset(app.registry().tasks.map { it.portOffset })
        val result = withContext(Dispatchers.IO) { app.worktrees.create(ws, req, newId(), System.currentTimeMillis(), offset) }
        when (result) {
            is CreateResult.Failed -> error(result.message)
            is CreateResult.Created -> {
                app.update { it.copy(tasks = it.tasks + result.task) }
                if (p.bool("start", true)) runCatching { chatOpen(result.task.id, true) } // the Task exists either way; the chat reports its own error
                return mapOf("taskId" to result.task.id)
            }
        }
    }

    private suspend fun openTask(taskId: String, mode: String): Any? {
        val task = app.registry().task(taskId) ?: error("Unknown Task.")
        require(task.status != TaskStatus.DONE) { "This Task is done." }
        val resume = when (mode) {
            "new" -> null
            "picker" -> ""
            "resume" -> task.agentSessionId ?: ""
            else -> task.agentSessionId // auto: resume the known session, otherwise start a new one
        }
        app.chat.stop(taskId) // two Copilot processes in one worktree would fight each other
        terminal.openAgent(task, app.registry().workspace(task.workspaceId), Agents.terminalExe(task.agent, copilotExe(), claudeExe()), resume)
        return null
    }

    /** Model and effort changes need a live chat session. If it has not been started (or has ended), start it and wait until it can take the change. */
    private suspend fun ensureChatReady(taskId: String) {
        if (taskId.startsWith("ghost-")) { if (!app.chat.isRunning(taskId)) error("This ghost chat has ended.") }
        else {
            val task = app.registry().task(taskId) ?: error("Unknown Task.")
            require(!terminal.isOpen(taskId)) { "This task is running in a terminal tab. Press Back to chat first." }
            if (!app.chat.isRunning(taskId)) app.chat.ensure(task, app.registry().workspace(task.workspaceId), copilotExe(), claudeAcp(), false, ideMcpUrl(), subagentModel())
        }
        val deadline = System.currentTimeMillis() + 45_000
        while (System.currentTimeMillis() < deadline) {
            val state = app.chat.snapshot(taskId)?.get("state")?.toString()
            if (state == "READY") return
            if (state == "ERROR" || state == "ENDED" || state == "STOPPED") error("The agent did not start. Open the chat to see why.")
            kotlinx.coroutines.delay(300)
        }
        error("The agent is still starting. Try again in a moment.")
    }

    /** A question in the side thread of one chat message; the thread runs in its own read-only agent session. */
    private suspend fun sideAsk(taskId: String, anchorId: String, text: String): Any? = withContext(Dispatchers.IO) {
        val task = app.registry().task(taskId) ?: error("Unknown Task.")
        app.chat.sideAsk(task, app.registry().workspace(task.workspaceId), anchorId, text, copilotExe(), claudeAcp())?.let { error(it) }
        null
    }

    private suspend fun chatOpen(taskId: String, fresh: Boolean): Any? = withContext(Dispatchers.IO) {
        val task = app.registry().task(taskId) ?: error("Unknown Task.")
        require(task.status != TaskStatus.DONE) { "This Task is done." }
        terminal.close(taskId) // switching back to the chat: two agents in one worktree would fight, so the terminal tab goes
        app.chat.ensure(task, app.registry().workspace(task.workspaceId), copilotExe(), claudeAcp(), fresh, ideMcpUrl(), subagentModel())
        app.chat.snapshot(taskId)
    }

    private suspend fun discardTask(taskId: String): Any? = withContext(Dispatchers.IO) {
        val task = app.registry().task(taskId) ?: error("Unknown Task.")
        terminal.close(taskId)
        app.chat.stop(taskId)
        val ws = app.registry().workspace(task.workspaceId)
        app.worktrees.discard(ws, task)
        app.review.clearTask(taskId)
        app.update { r -> r.copy(tasks = r.tasks.filterNot { it.id == taskId }) }
        state()
    }

    private suspend fun changes(taskId: String): Any? = withContext(Dispatchers.IO) {
        val task = app.registry().task(taskId) ?: error("Unknown Task.")
        task.worktrees.map { wt ->
            mapOf(
                "repoId" to wt.repoId,
                "merged" to wt.merged,
                "files" to if (wt.merged) emptyList() else UiState.changedFiles(app.worktrees.changedFiles(wt.worktreePath, wt.baseBranch)),
            )
        }
    }

    // ---- review ----------------------------------------------------------------------------------------------------

    private fun addComment(p: Map<String, Any?>): Any? {
        val text = p.s("text")
        require(text.isNotBlank()) { "Write a comment first." }
        val c = app.review.add(p.s("taskId"), p.s("repoId"), p.s("path"), p.int("line", 1), text)
        app.fireCommentsChanged()
        return UiState.comments(listOf(c)).single()
    }

    private suspend fun sendReview(taskId: String): Any? {
        val task = app.registry().task(taskId) ?: error("Unknown Task.")
        val unsent = app.review.unsent(taskId)
        require(unsent.isNotEmpty()) { "There are no unsent comments." }
        val text = ReviewFormatter.format(task, app.registry().workspace(task.workspaceId), unsent)
        val via = deliver(taskId, text) ?: error("The agent is not running. Open the chat or the terminal first, and wait until it is ready.")
        app.review.markSent(unsent.map { it.id })
        app.fireCommentsChanged()
        return mapOf("sent" to unsent.size, "via" to via)
    }

    /** Called by the Design Mode pane after the user wrote a note for the picked element. */
    suspend fun sendPick(taskId: String, pick: PickedElement): Boolean = deliver(taskId, ReviewFormatter.format(pick)) != null

    /**
     * Gets [text] to the agent: as a chat message when the chat is ready, otherwise typed (not submitted) into the agent terminal.
     * Returns "chat" or "terminal", or null when neither can take it.
     */
    private suspend fun deliver(taskId: String, text: String): String? = when {
        app.chat.state(taskId) == switchyard.chat.ChatState.READY -> if (app.chat.send(taskId, text) == null) "chat" else null
        terminal.paste(taskId, text) -> "terminal"
        else -> null
    }

    // ---- review by merge request (ADR 6) ------------------------------------------------------------------------------

    private suspend fun repoBranches(workspaceId: String, repoId: String): Any? = withContext(Dispatchers.IO) {
        val repo = healBases(workspaceId)?.repo(repoId) ?: error("Unknown Repo.")
        // Not waited for longer than this: the list from the last fetch is better than none while git waits on a slow or silent remote.
        app.worktrees.fetchWithin(repo.path, BRANCH_FETCH_WAIT_MS)
        val info = app.repoSetup.inspect(repo.path)
        mapOf(
            "branches" to app.worktrees.branchChoices(repo.path), "default" to repo.defaultBranch,
            "onOrigin" to app.worktrees.originBranches(repo.path),
            // A repo with no commits has nothing to branch from: the dialog offers to make a first commit.
            "empty" to (info.kind == switchyard.git.FolderKind.EMPTY), "files" to info.files,
        )
    }

    private suspend fun reviewPush(p: Map<String, Any?>): Any? = withContext(Dispatchers.IO) {
        val task = app.registry().task(p.s("taskId")) ?: error("Unknown Task.")
        val order = (p["order"] as? List<*>)?.map { it.toString() } ?: emptyList()
        val message = p.sOrNull("message")?.takeIf { it.isNotBlank() } ?: "${task.ticket} ${task.title}".trim()
        val result = ReviewRunner(app.worktrees).push(task, order, message, message, p.bool("squash", false)) { r ->
            progress("reviewProgress", mapOf("taskId" to task.id, "repoId" to r.repoId, "outcome" to r.outcome.name, "message" to r.message, "url" to r.url))
        }
        app.replaceTask(result.task)
        app.fireChanged()
        mapOf("results" to result.results.map { mapOf("repoId" to it.repoId, "outcome" to it.outcome.name, "message" to it.message, "url" to it.url, "committed" to it.committed) })
    }

    /** Opens a link the user clicked in a chat message, in the system browser. Only plain web addresses. */
    private fun openLink(url: String): Any? {
        val u = url.trim()
        require((u.startsWith("https://") || u.startsWith("http://")) && !u.any { it.isWhitespace() }) { "Only web links can be opened." }
        com.intellij.openapi.application.ApplicationManager.getApplication().invokeLater { com.intellij.ide.BrowserUtil.browse(u) }
        return null
    }

    /** Opens the merge request link Switchyard stored from the push; the UI never supplies the address. */
    private fun openMergeRequest(taskId: String, repoId: String): Any? {
        val url = app.registry().task(taskId)?.worktree(repoId)?.mrUrl.orEmpty()
        require(url.startsWith("https://") || url.startsWith("http://")) { "No merge request link was found for this repo. Open it in GitLab." }
        com.intellij.openapi.application.ApplicationManager.getApplication().invokeLater { com.intellij.ide.BrowserUtil.browse(url) }
        return null
    }

    private suspend fun reviewCheck(taskId: String): Any? = withContext(Dispatchers.IO) {
        val task = app.registry().task(taskId) ?: error("Unknown Task.")
        val ws = app.registry().workspace(task.workspaceId) ?: error("Unknown Workspace.")
        val updated = ReviewRunner(app.worktrees).check(ws, task)
        app.replaceTask(updated)
        if (updated.status == TaskStatus.DONE && task.status != TaskStatus.DONE) finishedByReview(updated)
        app.fireChanged()
        mapOf("done" to (updated.status == TaskStatus.DONE), "merged" to updated.worktrees.map { it.repoId to it.merged }.toMap())
    }

    private suspend fun reviewMarkMerged(taskId: String, repoId: String): Any? = withContext(Dispatchers.IO) {
        val task = app.registry().task(taskId) ?: error("Unknown Task.")
        val ws = app.registry().workspace(task.workspaceId) ?: error("Unknown Workspace.")
        val updated = ReviewRunner(app.worktrees).markMerged(ws, task, repoId)
        app.replaceTask(updated)
        if (updated.status == TaskStatus.DONE && task.status != TaskStatus.DONE) finishedByReview(updated)
        app.fireChanged()
        null
    }

    /** Only once everything has landed does the agent stop and the review comments go: finishing never closes the agent early. */
    private fun finishedByReview(task: SwitchTask) {
        terminal.close(task.id)
        app.chat.stop(task.id)
        // Again, now that the agent is gone: Windows cannot delete a folder that a process still holds open.
        app.worktrees.removeReadOnlyCheckouts(task)
        app.review.clearTask(task.id)
    }

    private suspend fun reviewUpdate(taskId: String, repoId: String): Any? = withContext(Dispatchers.IO) {
        val task = app.registry().task(taskId) ?: error("Unknown Task.")
        val wt = task.worktree(repoId) ?: error("This Task has no worktree for that Repo.")
        when (val r = app.worktrees.updateFromBase(wt.worktreePath, wt.baseBranch)) {
            is MergeResult.Conflict -> mapOf("outcome" to "CONFLICT", "message" to "Merge conflict. Resolve it in the IDE, commit, then push again.", "conflictFiles" to r.files)
            is MergeResult.Failed -> mapOf("outcome" to "FAILED", "message" to r.message, "conflictFiles" to emptyList<String>())
            MergeResult.AlreadyMerged -> mapOf("outcome" to "UP_TO_DATE", "message" to "Already contains the latest ${wt.baseBranch}.", "conflictFiles" to emptyList<String>())
            MergeResult.Merged -> mapOf("outcome" to "UPDATED", "message" to "Merged the latest ${wt.baseBranch} into the branch.", "conflictFiles" to emptyList<String>())
        }.also { app.fireChanged() }
    }

    // ---- completing (older local-merge flow, no longer offered in the UI) ------------------------------------------------------------------------------------------------

    private fun completePlan(taskId: String): Any? {
        val task = app.registry().task(taskId) ?: error("Unknown Task.")
        val ws = app.registry().workspace(task.workspaceId)
        val order = CompletionRunner(app.worktrees).normalizeOrder(task, task.mergeOrder)
        return mapOf(
            "order" to order.map { id ->
                val wt = task.worktree(id)!!
                mapOf("repoId" to id, "name" to (ws?.repo(id)?.name ?: id), "baseBranch" to wt.baseBranch, "merged" to wt.merged)
            },
            "message" to "Switchyard: ${task.ticket}${if (task.title.isNotBlank()) " " + task.title else ""}",
            "unsentComments" to app.review.unsent(taskId).size,
        )
    }

    private suspend fun completeTask(p: Map<String, Any?>): Any? = withContext(Dispatchers.IO) {
        val task = app.registry().task(p.s("taskId")) ?: error("Unknown Task.")
        val ws = app.registry().workspace(task.workspaceId) ?: error("Unknown Workspace.")
        val order = (p["order"] as? List<*>)?.map { it.toString() } ?: emptyList()
        terminal.close(task.id)
        app.chat.stop(task.id)
        val result = CompletionRunner(app.worktrees).run(ws, task, order, p.sOrNull("message") ?: "Switchyard: ${task.ticket}") { r ->
            progress("completionProgress", mapOf("taskId" to task.id, "repoId" to r.repoId, "outcome" to r.outcome.name, "message" to r.message, "conflictFiles" to r.conflictFiles))
        }
        app.replaceTask(result.task)
        if (result.completed) app.review.clearTask(task.id)
        mapOf(
            "completed" to result.completed,
            "results" to result.results.map { mapOf("repoId" to it.repoId, "outcome" to it.outcome.name, "message" to it.message, "conflictFiles" to it.conflictFiles, "committed" to it.committed) },
        )
    }

    private fun newId(): String = UUID.randomUUID().toString().take(8)

    companion object {
        private const val BRANCH_FETCH_WAIT_MS = 8_000L
        const val ACTIVE_WS = "switchyard.activeWorkspace"
        const val COPILOT_EXE = "switchyard.copilotExe"
        const val CLAUDE_ACP = "switchyard.claudeAcp"
        const val CLAUDE_EXE = "switchyard.claudeExe"
        const val IDE_MCP_URL = "switchyard.ideMcpUrl"
        const val SUBAGENT_MODEL = "switchyard.subagentModel"
    }
}

private fun Map<String, Any?>.s(key: String): String = this[key]?.toString() ?: error("Missing '$key'.")
private fun Map<String, Any?>.sOrNull(key: String): String? = this[key]?.toString()
private fun Map<String, Any?>.int(key: String, def: Int): Int = (this[key] as? Number)?.toInt() ?: def
private fun Map<String, Any?>.bool(key: String, def: Boolean): Boolean = this[key] as? Boolean ?: def
