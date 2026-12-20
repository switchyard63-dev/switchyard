package switchyard.ide

import com.intellij.openapi.project.DumbAware
import com.intellij.openapi.project.Project
import com.intellij.openapi.util.Disposer
import com.intellij.openapi.wm.ToolWindow
import com.intellij.openapi.wm.ToolWindowFactory
import com.intellij.ui.components.JBLabel
import com.intellij.ui.content.ContentFactory
import com.intellij.ui.jcef.JBCefApp
import javax.swing.SwingConstants

/** The "Switchyard" tool window: one JCEF-hosted web UI per IDE window. Design Mode panes open as extra tabs. */
class SwitchyardToolWindowFactory : ToolWindowFactory, DumbAware {
    /** Runs when the tool window is registered, also while it is hidden: puts its button back in the sidebar if it was removed from there. */
    override fun init(toolWindow: ToolWindow) {
        toolWindow.setShowStripeButton(true)
    }

    override fun createToolWindowContent(project: Project, toolWindow: ToolWindow) {
        val contents = ContentFactory.getInstance()
        if (!JBCefApp.isSupported()) {
            val label = JBLabel("This IDE build has no embedded browser (JCEF), so the Switchyard window cannot open.", SwingConstants.CENTER)
            toolWindow.contentManager.addContent(contents.createContent(label, "", false))
            return
        }

        val holder = Disposer.newDisposable("SwitchyardToolWindow")
        Disposer.register(toolWindow.disposable, holder)

        val terminal = TerminalAdapter(project)
        Disposer.register(holder) { terminal.dispose() }
        val diff = DiffReview(project)

        lateinit var web: WebHost
        lateinit var handler: BridgeHandler

        fun createDesignPane(taskId: String, url: String) {
            val title = "Design: " + (SwitchyardApp.get().registry().task(taskId)?.ticket ?: "")
            var created: com.intellij.ui.content.Content? = null
            val pane = DesignModePane(project, taskId, url, { id, pick -> handler.sendPick(id, pick) }) {
                created?.let { toolWindow.contentManager.removeContent(it, true) }
            }
            val content = contents.createContent(pane.component, title, false)
            created = content
            content.isCloseable = true
            content.setDisposer(pane)
            toolWindow.contentManager.addContent(content)
            toolWindow.contentManager.setSelectedContent(content)
        }

        // The browser and tool window content are Swing: they must be created on the UI thread, the bridge calls from a worker.
        fun openDesignMode(taskId: String, url: String) {
            com.intellij.openapi.application.ApplicationManager.getApplication().invokeLater { createDesignPane(taskId, url) }
        }

        handler = BridgeHandler(project, terminal, diff, ::openDesignMode) { event, payload -> web.emit(event, payload) }
        web = WebHost { handler }
        Disposer.register(holder, web)

        val main = contents.createContent(web.component, "Board", false)
        main.isCloseable = false
        toolWindow.contentManager.addContent(main)
    }

    override fun shouldBeAvailable(project: Project): Boolean = true
}
