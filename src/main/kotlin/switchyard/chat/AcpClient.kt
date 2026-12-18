package switchyard.chat

import switchyard.core.Json
import switchyard.core.str
import java.io.BufferedReader
import java.io.InputStream
import java.io.InputStreamReader
import java.io.OutputStream
import java.util.concurrent.CompletableFuture
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit
import java.util.concurrent.TimeoutException
import java.util.concurrent.atomic.AtomicLong

class AcpException(message: String) : RuntimeException(message)

/**
 * JSON-RPC 2.0 over newline-delimited JSON, as spoken by `copilot --acp --stdio` (Agent Client Protocol).
 * Knows nothing about sessions or the UI: [AcpSession] sits on top.
 */
class AcpClient(
    input: InputStream,
    private val output: OutputStream,
    private val handler: Handler,
) : AutoCloseable {
    interface Handler {
        fun onNotification(method: String, params: Map<String, Any?>)

        /** The agent asked us something. Answer later with [respond] or [respondError]. */
        fun onRequest(id: Any?, method: String, params: Map<String, Any?>)

        fun onClosed()
    }

    private val pending = ConcurrentHashMap<Long, CompletableFuture<Map<String, Any?>>>()
    private val nextId = AtomicLong(1)
    private val writeLock = Any()

    @Volatile
    private var closed = false

    private val reader = Thread({ readLoop(BufferedReader(InputStreamReader(input, Charsets.UTF_8))) }, "switchyard-acp-reader").apply { isDaemon = true }

    fun start() = reader.start()

    fun request(method: String, params: Map<String, Any?>, timeoutMs: Long? = null): Map<String, Any?> {
        if (closed) throw AcpException("The agent is not running.")
        val id = nextId.getAndIncrement()
        val future = CompletableFuture<Map<String, Any?>>()
        pending[id] = future
        try {
            send(linkedMapOf("jsonrpc" to "2.0", "id" to id, "method" to method, "params" to params))
            return if (timeoutMs == null) future.get() else future.get(timeoutMs, TimeUnit.MILLISECONDS)
        } catch (e: java.util.concurrent.ExecutionException) {
            throw (e.cause as? AcpException) ?: AcpException(e.cause?.message ?: "Request failed.")
        } catch (e: TimeoutException) {
            throw AcpException("The agent did not answer '$method' in time.")
        } finally {
            pending.remove(id)
        }
    }

    fun notify(method: String, params: Map<String, Any?>) = send(linkedMapOf("jsonrpc" to "2.0", "method" to method, "params" to params))

    fun respond(id: Any?, result: Map<String, Any?>) = send(linkedMapOf("jsonrpc" to "2.0", "id" to id, "result" to result))

    fun respondError(id: Any?, code: Int, message: String) =
        send(linkedMapOf("jsonrpc" to "2.0", "id" to id, "error" to linkedMapOf("code" to code, "message" to message)))

    private fun send(message: Map<String, Any?>) {
        val line = Json.write(message)
        synchronized(writeLock) {
            try {
                output.write((line + "\n").toByteArray(Charsets.UTF_8))
                output.flush()
            } catch (e: java.io.IOException) {
                throw AcpException("Could not talk to the agent: ${e.message}")
            }
        }
    }

    private fun readLoop(r: BufferedReader) {
        try {
            while (true) {
                val line = r.readLine() ?: break
                if (line.isBlank()) continue
                val msg = Json.parseObjectOrNull(line) ?: continue // not JSON: ignore stray output
                dispatch(msg)
            }
        } catch (_: java.io.IOException) {
            // stream closed
        } finally {
            closed = true
            val failure = AcpException("The agent stopped.")
            pending.values.forEach { it.completeExceptionally(failure) }
            runCatching { handler.onClosed() }
        }
    }

    private fun dispatch(msg: Map<String, Any?>) {
        val method = msg.str("method")
        val id = msg["id"]
        @Suppress("UNCHECKED_CAST")
        val params = (msg["params"] as? Map<String, Any?>) ?: emptyMap()
        when {
            method != null && id != null -> runCatching { handler.onRequest(id, method, params) }.onFailure { respondErrorQuietly(id, it.message ?: "failed") }
            method != null -> runCatching { handler.onNotification(method, params) }
            id is Number -> {
                val future = pending[id.toLong()] ?: return
                @Suppress("UNCHECKED_CAST")
                val error = msg["error"] as? Map<String, Any?>
                if (error != null) future.completeExceptionally(AcpException(error.str("message") ?: "The agent reported an error."))
                else @Suppress("UNCHECKED_CAST") future.complete((msg["result"] as? Map<String, Any?>) ?: emptyMap())
            }
        }
    }

    private fun respondErrorQuietly(id: Any?, message: String) {
        runCatching { respondError(id, -32603, message) }
    }

    override fun close() {
        closed = true
        runCatching { output.close() }
    }
}
