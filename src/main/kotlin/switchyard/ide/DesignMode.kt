package switchyard.ide

import com.intellij.openapi.Disposable
import com.intellij.openapi.application.ApplicationManager
import com.intellij.openapi.project.Project
import com.intellij.openapi.ui.Messages
import com.intellij.openapi.util.Disposer
import com.intellij.ui.components.JBLabel
import com.intellij.ui.jcef.JBCefBrowser
import com.intellij.ui.jcef.JBCefBrowserBase
import com.intellij.ui.jcef.JBCefJSQuery
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import org.cef.browser.CefBrowser
import org.cef.browser.CefFrame
import org.cef.handler.CefLoadHandlerAdapter
import switchyard.core.Json
import switchyard.core.bool
import switchyard.core.list
import switchyard.core.obj
import switchyard.core.str
import switchyard.review.PickedElement
import java.awt.BorderLayout
import javax.swing.JPanel

/**
 * Design Mode: a browser pane for the page the Task is building. Hover outlines an element, click picks it (the click is swallowed
 * so the page does nothing) while Select is on; with Select off the page works normally so the user can navigate. The user writes a note, and the pick is typed into the Task's agent terminal. Enter is never pressed.
 * Selectors cross shadow roots with ">>>". Angular component names appear only for development builds (ng.getComponent exists only there).
 */
class DesignModePane(
    private val project: Project,
    private val taskId: String,
    startUrl: String,
    private val send: suspend (taskId: String, pick: PickedElement) -> Boolean,
    private val onClose: () -> Unit = {},
) : Disposable {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    val component: JPanel = JPanel(BorderLayout())
    /** True: hover outlines and a click picks an element. False: the page works normally (click buttons, follow links). Kept across page loads. */
    @Volatile private var selecting = true

    init {
        val browser = JBCefBrowser(startUrl)
        Disposer.register(this, browser)
        val query = JBCefJSQuery.create(browser as JBCefBrowserBase)
        Disposer.register(this, query)
        val script = javaClass.getResourceAsStream("/design/picker.js")!!.use { String(it.readBytes()) }
        query.addHandler { json ->
            onPick(json)
            null
        }
        browser.jbCefClient.addLoadHandler(object : CefLoadHandlerAdapter() {
            override fun onLoadEnd(cefBrowser: CefBrowser, frame: CefFrame, httpStatusCode: Int) {
                // Frames load again after each client-side route change in some apps, so install into every main-frame load.
                if (frame.isMain) cefBrowser.executeJavaScript(script.replace("__BRIDGE__", query.inject("msg")).replace("__ENABLED__", selecting.toString()), frame.url, 0)
            }
        }, browser.cefBrowser)
        val bar = JPanel(BorderLayout())
        val hint = JBLabel(" Select is on: click an element to send it to the agent. $startUrl")
        bar.add(hint, BorderLayout.CENTER)
        val buttons = JPanel(java.awt.FlowLayout(java.awt.FlowLayout.RIGHT, 6, 2))
        val toggle = javax.swing.JToggleButton("Select: on", true).apply {
            toolTipText = "On: click picks an element for the agent. Off: use the page normally (click buttons, navigate)."
            addActionListener {
                selecting = isSelected
                text = if (selecting) "Select: on" else "Select: off"
                hint.text = if (selecting) " Select is on: click an element to send it to the agent. $startUrl" else " Select is off: use the page normally. Turn Select on to pick an element. $startUrl"
                browser.cefBrowser.executeJavaScript("window.__pickerSetEnabled && window.__pickerSetEnabled($selecting)", browser.cefBrowser.url, 0)
            }
        }
        buttons.add(toggle)
        buttons.add(javax.swing.JButton("Reload").apply { addActionListener { browser.cefBrowser.reload() } })
        buttons.add(javax.swing.JButton("Close").apply { toolTipText = "Close this design tab"; addActionListener { onClose() } })
        bar.add(buttons, BorderLayout.EAST)
        component.add(bar, BorderLayout.NORTH)
        component.add(browser.component, BorderLayout.CENTER)
    }

    private fun onPick(json: String) {
        val o = Json.parseObjectOrNull(json) ?: return
        val angular = o.obj("angular")
        val components = angular?.list("components")?.map { it.toString() } ?: emptyList()
        val base = PickedElement(
            selector = o.str("selector") ?: "",
            tag = o.str("tag") ?: "",
            inShadowDom = o.bool("inShadowDom", false),
            text = o.str("text") ?: "",
            url = o.str("url") ?: "",
            components = components,
        )
        ApplicationManager.getApplication().invokeLater {
            val note = Messages.showMultilineInputDialog(project, "What should the agent do with this element?", "Send <${base.tag}> to the agent", "", null, null) ?: return@invokeLater
            scope.launch {
                val ok = send(taskId, base.copy(note = note))
                if (!ok) ApplicationManager.getApplication().invokeLater {
                    Messages.showWarningDialog(project, "The agent is not ready for this Task. Open its chat (or terminal) and wait until it is ready, then pick again.", "Switchyard")
                }
            }
        }
    }

    override fun dispose() {
        scope.cancel()
    }
}
