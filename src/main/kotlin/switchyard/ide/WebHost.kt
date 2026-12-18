package switchyard.ide

import com.intellij.openapi.Disposable
import com.intellij.openapi.diagnostic.logger
import com.intellij.openapi.util.Disposer
import com.intellij.ui.jcef.JBCefBrowser
import com.intellij.ui.jcef.JBCefBrowserBase
import com.intellij.ui.jcef.JBCefJSQuery
import com.sun.net.httpserver.HttpExchange
import com.sun.net.httpserver.HttpServer
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import org.cef.browser.CefBrowser
import org.cef.browser.CefFrame
import org.cef.handler.CefLoadHandlerAdapter
import switchyard.core.BridgeProtocol
import java.net.InetAddress
import java.net.InetSocketAddress
import java.security.SecureRandom
import java.util.Base64
import java.util.concurrent.atomic.AtomicBoolean
import javax.swing.JComponent

/**
 * Hosts the bundled Angular app in a JCEF browser (ADR 0001).
 * The app is served from 127.0.0.1 on an ephemeral port under an unguessable path, so other local processes and web pages cannot load it.
 * Set the environment variable SWITCHYARD_DEV_URL (for example http://localhost:4200) to load `ng serve` instead of the bundled files.
 */
class WebHost(private val handler: () -> BridgeHandler) : Disposable {
    private val log = logger<WebHost>()
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    private val token = ByteArray(18).also { SecureRandom().nextBytes(it) }.let { Base64.getUrlEncoder().withoutPadding().encodeToString(it) }
    private var server: HttpServer? = null

    val browser: JBCefBrowser
    private val query: JBCefJSQuery
    private val pushPending = AtomicBoolean(false)
    private var removeListener: (() -> Unit)? = null
    private var removeChatListener: (() -> Unit)? = null
    private val chatPending = java.util.concurrent.ConcurrentHashMap.newKeySet<String>()

    val component: JComponent get() = browser.component

    init {
        val devUrl = System.getenv("SWITCHYARD_DEV_URL")?.takeIf { it.isNotBlank() }
        val url = devUrl ?: "http://127.0.0.1:${startServer()}/$token/index.html"
        browser = JBCefBrowser(url)
        Disposer.register(this, browser)
        query = JBCefJSQuery.create(browser as JBCefBrowserBase)
        Disposer.register(this, query)
        query.addHandler { message ->
            onMessage(message)
            null
        }
        browser.jbCefClient.addLoadHandler(object : CefLoadHandlerAdapter() {
            override fun onLoadEnd(cefBrowser: CefBrowser, frame: CefFrame, httpStatusCode: Int) {
                if (!frame.isMain) return
                // window.switchyardNative.post(string) sends to Kotlin; Kotlin calls window.__switchyardReceive(object).
                cefBrowser.executeJavaScript("window.switchyardNative = { post: function (msg) { ${query.inject("msg")} } };" +
                    "if (window.__switchyardReady) window.__switchyardReady();", frame.url, 0)
            }
        }, browser.cefBrowser)
        removeListener = SwitchyardApp.get().addChangeListener { pushState() }
        removeChatListener = SwitchyardApp.get().chat.addListener { pushChat(it) }
    }

    private fun onMessage(text: String) {
        val req = BridgeProtocol.parseRequest(text) ?: return
        scope.launch {
            val reply = try {
                BridgeProtocol.ok(req.id, handler().handle(req))
            } catch (e: kotlinx.coroutines.CancellationException) {
                throw e
            } catch (e: Throwable) {
                if (e !is IllegalArgumentException && e !is IllegalStateException) log.warn("Bridge request ${req.type} failed", e)
                BridgeProtocol.error(req.id, e.message ?: e.javaClass.simpleName)
            }
            deliver(reply)
        }
    }

    /** Sends a pushed event (for example "completionProgress") to the UI. */
    fun emit(event: String, payload: Any?) = deliver(BridgeProtocol.event(event, payload))

    /** Pushes the whole state, at most about five times a second. */
    private fun pushState() {
        if (!pushPending.compareAndSet(false, true)) return
        scope.launch {
            kotlinx.coroutines.delay(200)
            pushPending.set(false)
            try {
                deliver(BridgeProtocol.event("state", handler().state()))
            } catch (e: Throwable) {
                log.warn("Could not build the UI state", e)
            }
        }
    }

    /** Pushes one Task's whole chat transcript, at most about eight times a second per Task while it streams. */
    private fun pushChat(taskId: String) {
        if (!chatPending.add(taskId)) return
        scope.launch {
            kotlinx.coroutines.delay(120)
            chatPending.remove(taskId)
            try {
                deliver(BridgeProtocol.event("chat", mapOf("taskId" to taskId, "chat" to SwitchyardApp.get().chat.snapshot(taskId))))
            } catch (e: Throwable) {
                log.warn("Could not push the chat", e)
            }
        }
    }

    private fun deliver(json: String) {
        // JSON is a valid JS expression except for these two characters.
        val safe = json.replace("\u2028", "\\u2028").replace("\u2029", "\\u2029")
        browser.cefBrowser.executeJavaScript("window.__switchyardReceive && window.__switchyardReceive($safe)", browser.cefBrowser.url, 0)
    }

    private fun startServer(): Int {
        val s = HttpServer.create(InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0)
        s.createContext("/$token/") { ex -> serve(ex) }
        s.executor = java.util.concurrent.Executors.newFixedThreadPool(2) { r -> Thread(r, "switchyard-web").apply { isDaemon = true } }
        s.start()
        server = s
        return s.address.port
    }

    private fun serve(ex: HttpExchange) {
        try {
            if (ex.requestMethod != "GET") return respond(ex, 405, "text/plain", "Method not allowed".toByteArray())
            var rel = ex.requestURI.path.removePrefix("/$token/").trimStart('/')
            if (rel.isEmpty() || rel.contains("..")) rel = "index.html"
            var bytes = javaClass.getResourceAsStream("/web/$rel")?.use { it.readBytes() }
            if (bytes == null && !rel.substringAfterLast('/').contains('.')) {
                rel = "index.html" // the UI uses client-side routes
                bytes = javaClass.getResourceAsStream("/web/index.html")?.use { it.readBytes() }
            }
            if (bytes == null) {
                if (rel == "index.html") return respond(ex, 200, "text/html; charset=utf-8", MISSING_UI.toByteArray())
                return respond(ex, 404, "text/plain", "Not found".toByteArray())
            }
            respond(ex, 200, mime(rel), bytes)
        } catch (t: Throwable) {
            log.warn("Web UI request failed", t)
            runCatching { respond(ex, 500, "text/plain", "Error".toByteArray()) }
        }
    }

    private fun respond(ex: HttpExchange, code: Int, type: String, body: ByteArray) {
        ex.responseHeaders.add("Content-Type", type)
        ex.responseHeaders.add("Cache-Control", "no-store")
        ex.sendResponseHeaders(code, body.size.toLong())
        ex.responseBody.use { it.write(body) }
    }

    private fun mime(path: String): String = when (path.substringAfterLast('.', "").lowercase()) {
        "html" -> "text/html; charset=utf-8"
        "js", "mjs" -> "text/javascript; charset=utf-8"
        "css" -> "text/css; charset=utf-8"
        "json", "map" -> "application/json"
        "svg" -> "image/svg+xml"
        "ico" -> "image/x-icon"
        "woff2" -> "font/woff2"
        "woff" -> "font/woff"
        "png" -> "image/png"
        else -> "application/octet-stream"
    }

    override fun dispose() {
        removeListener?.invoke()
        removeChatListener?.invoke()
        scope.cancel()
        server?.stop(0)
    }

    private companion object {
        const val MISSING_UI = "<!doctype html><body style='font:14px system-ui;background:#0a0a0a;color:#f0f0f0;padding:24px'>" +
            "<h3>The Switchyard web UI is not in this build</h3><p>Run <code>./gradlew buildWebUi</code> (needs Node and npm), then rebuild the plugin.</p></body>"
    }
}
