package switchyard.ide

import com.intellij.openapi.application.ApplicationManager
import com.intellij.openapi.application.EDT
import com.intellij.openapi.project.Project
import com.intellij.terminal.frontend.toolwindow.TerminalToolWindowTab
import com.intellij.terminal.frontend.toolwindow.TerminalToolWindowTabsManager
import com.intellij.terminal.frontend.view.TerminalViewSessionState
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.jetbrains.plugins.terminal.TerminalProjectOptionsProvider
import switchyard.core.RunPorts
import switchyard.core.CopilotCommand
import switchyard.core.Naming
import switchyard.core.ShellKind
import switchyard.core.SwitchTask
import switchyard.core.Workspace
import java.util.concurrent.ConcurrentHashMap

/**
 * The ONLY class that touches the experimental Reworked Terminal API (ADR 0003). When JetBrains changes that API,
 * this is the one file to fix. Everything else talks to this class.
 *
 * Why the terminal tab is the IDE's own: it keeps the user's shell, fonts, copy/paste and links. We start it in the
 * primary worktree, give it the Task's environment, and type the `copilot` command into it.
 */
class TerminalAdapter(private val project: Project) {
    private val app get() = SwitchyardApp.get()
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    private val tabs = ConcurrentHashMap<String, TerminalToolWindowTab>()
    private val watchers = ConcurrentHashMap<String, Job>()

    fun isOpen(taskId: String): Boolean = tabs[taskId] != null

    /**
     * Opens (or focuses) the Task's agent tab. [resume]: null starts a new session, "" opens Copilot's session picker,
     * a session id resumes that session.
     */
    suspend fun openAgent(task: SwitchTask, workspace: Workspace?, copilotExe: String, resume: String?) {
        withContext(Dispatchers.EDT) {
            tabs[task.id]?.let { existing ->
                existing.content.manager?.setSelectedContent(existing.content, true)
                return@withContext
            }
            val primary = task.primaryWorktree ?: error("This Task has no primary worktree.")
            val shellPath = TerminalProjectOptionsProvider.getInstance(project).shellPath
            val shell = ShellKind.fromPath(shellPath)
            val extraDirs = task.worktrees.filter { it.repoId != task.primaryRepoId }.map { it.worktreePath }
            val command = CopilotCommand.build(copilotExe, extraDirs, shell, resume)

            val tab = TerminalToolWindowTabsManager.getInstance(project).createTabBuilder()
                .workingDirectory(primary.worktreePath)
                .envVariables(Naming.taskEnvironment(task, workspace))
                .tabName(tabTitle(task))
                .requestFocus(true)
                .createTab()
            tabs[task.id] = tab
            app.tracker.terminalOpened(task.id)
            watch(task.id, tab)
            // Typing the command (instead of using it as the shell command) keeps the shell alive when Copilot exits.
            tab.view.createSendTextBuilder().shouldExecute().send(command)
        }
        app.fireChanged()
    }

    /** Pastes [text] into the Task's agent tab WITHOUT pressing Enter. Returns false if the tab is not open. */
    suspend fun paste(taskId: String, text: String): Boolean {
        val tab = tabs[taskId] ?: return false
        withContext(Dispatchers.EDT) {
            tab.view.createSendTextBuilder().useBracketedPasteMode().send(text)
            tab.content.manager?.setSelectedContent(tab.content, true)
        }
        return true
    }

    private val runs = ConcurrentHashMap<String, TerminalToolWindowTab>()
    private val waiters = ConcurrentHashMap<String, Job>()
    private fun runKey(taskId: String, repoId: String) = "$taskId/$repoId"

    /** The port and browser address each live run was given, so several Tasks can run the same Repo side by side. */
    private val ports = ConcurrentHashMap<String, Int>()
    private val urls = ConcurrentHashMap<String, String>()

    fun isRunning(taskId: String, repoId: String): Boolean = runs.containsKey(runKey(taskId, repoId))
    fun portsInUse(): Set<Int> = ports.values.toSet()
    fun portOf(taskId: String, repoId: String): Int? = ports[runKey(taskId, repoId)]
    /** The address of a live run (its own port), or null when that run is not up. */
    fun urlOf(taskId: String, repoId: String): String? = urls[runKey(taskId, repoId)]

    /** Runs [command] in its own tab in [dir]. [url], when set, is opened in the browser as soon as it answers (up to 2 minutes). */
    suspend fun openRun(task: SwitchTask, workspace: Workspace?, repoName: String, repoId: String, dir: String, command: String, url: String, port: Int? = null) {
        val key = runKey(task.id, repoId)
        withContext(Dispatchers.EDT) {
            val existing = runs[key]
            if (existing != null) {
                existing.content.manager?.setSelectedContent(existing.content, true)
            } else {
                val tab = TerminalToolWindowTabsManager.getInstance(project).createTabBuilder()
                    .workingDirectory(dir)
                    .envVariables(Naming.taskEnvironment(task, workspace) + (port?.let { RunPorts.env(it) } ?: emptyMap()))
                    .tabName("run: $repoName " + tabTitle(task) + (port?.let { " :$it" } ?: ""))
                    .requestFocus(true)
                    .createTab()
                runs[key] = tab
                if (port != null) ports[key] = port
                if (url.isNotBlank()) urls[key] = url
                scope.launch {
                    tab.view.sessionState.collect { st ->
                        if (st is TerminalViewSessionState.Terminated) { runs.remove(key, tab); ports.remove(key); urls.remove(key); waiters.remove(key)?.cancel(); app.fireChanged() }
                    }
                }
                tab.view.createSendTextBuilder().shouldExecute().send(command)
            }
        }
        if (url.isNotBlank()) waitThenBrowse(key, url)
        app.fireChanged()
    }

    private fun waitThenBrowse(key: String, url: String) {
        waiters.remove(key)?.cancel()
        waiters[key] = scope.launch(Dispatchers.IO) {
            val client = java.net.http.HttpClient.newBuilder().connectTimeout(java.time.Duration.ofSeconds(2)).build()
            val req = java.net.http.HttpRequest.newBuilder(java.net.URI.create(url)).timeout(java.time.Duration.ofSeconds(3)).GET().build()
            val deadline = System.currentTimeMillis() + 120_000
            while (isActive && System.currentTimeMillis() < deadline && runs.containsKey(key)) {
                val up = runCatching { client.send(req, java.net.http.HttpResponse.BodyHandlers.discarding()); true }.getOrDefault(false)
                if (up) { ApplicationManager.getApplication().invokeLater { com.intellij.ide.BrowserUtil.browse(url) }; return@launch }
                kotlinx.coroutines.delay(1000)
            }
        }
    }

    fun stopRun(taskId: String, repoId: String) {
        val key = runKey(taskId, repoId)
        waiters.remove(key)?.cancel()
        ports.remove(key); urls.remove(key)
        val tab = runs.remove(key) ?: return
        ApplicationManager.getApplication().invokeLater { runCatching { TerminalToolWindowTabsManager.getInstance(project).closeTab(tab) } }
        app.fireChanged()
    }

    fun close(taskId: String) {
        runs.keys.filter { it.startsWith("$taskId/") }.forEach { stopRun(taskId, it.substringAfter('/')) }
        val tab = tabs.remove(taskId) ?: return
        watchers.remove(taskId)?.cancel()
        ApplicationManager.getApplication().invokeLater {
            runCatching { TerminalToolWindowTabsManager.getInstance(project).closeTab(tab) }
        }
        app.tracker.terminalClosed(taskId)
        app.fireChanged()
    }

    private fun watch(taskId: String, tab: TerminalToolWindowTab) {
        watchers[taskId]?.cancel()
        watchers[taskId] = scope.launch {
            tab.view.sessionState.collect { state ->
                if (state is TerminalViewSessionState.Terminated) {
                    tabs.remove(taskId, tab)
                    app.tracker.terminalClosed(taskId)
                    app.fireChanged()
                }
            }
        }
    }

    private fun tabTitle(task: SwitchTask): String = task.ticket.ifBlank { task.slug }

    fun dispose() {
        scope.cancel()
        tabs.clear()
    }
}
