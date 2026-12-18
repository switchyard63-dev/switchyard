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
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.jetbrains.plugins.terminal.TerminalProjectOptionsProvider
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

    fun close(taskId: String) {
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
