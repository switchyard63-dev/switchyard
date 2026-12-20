package switchyard.core

import java.io.File
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket

/**
 * Two Tasks work on the same Repo in different worktrees, and both may run its dev server. A dev server defaults to one fixed port (Angular 4200,
 * ASP.NET whatever launchSettings says), so the second one would fail or stop and ask a question. Each run therefore gets its own free port:
 * the address the Repo is set up with when nothing else uses it, the next free one when something does.
 */
object RunPorts {
    private val PORT_FLAG = Regex("""(--port[= ]|--urls[= ]\S*:|(?<=\s)-p[= ])(\d{2,5})""")

    /** The port a Repo's run settings point at: its address first, else a port flag already in the command, else Angular's default. */
    fun basePort(url: String, command: String): Int? =
        urlPort(url) ?: PORT_FLAG.find(command)?.groupValues?.get(2)?.toIntOrNull()
            ?: if (Regex("""\bng\s+serve\b""").containsMatchIn(command)) 4200 else null

    fun urlPort(url: String): Int? = Regex("""^https?://[^/:\s]+:(\d{2,5})""").find(url.trim())?.groupValues?.get(1)?.toIntOrNull()

    /** [url] with its port replaced; an address without a port, or an empty one, is left alone. */
    fun withPort(url: String, port: Int): String =
        if (urlPort(url) == null) url else url.trim().replaceFirst(Regex("""(^https?://[^/:\s]+:)\d{2,5}"""), "$1$port")

    /** The address to show and open for a run on [port]: the saved one with the port swapped in, or plain localhost when none was saved. */
    fun addressFor(url: String, port: Int): String = if (url.isBlank()) "http://localhost:$port" else withPort(url, port)

    /** [preferred] if it is free and not [taken] by another run, else the next port up that is. Falls back to [preferred] when nothing in range is free. */
    fun choose(preferred: Int, taken: Set<Int>, isFree: (Int) -> Boolean = ::isFree, span: Int = 200): Int =
        (preferred..minOf(preferred + span, 65535)).firstOrNull { it !in taken && isFree(it) } ?: preferred

    /** True when nothing is listening on [port] (on loopback or on any address) and it can be bound. */
    fun isFree(port: Int): Boolean {
        val answers = listOf("127.0.0.1", "::1").any { host ->
            runCatching { Socket().use { it.connect(InetSocketAddress(host, port), 150); true } }.getOrDefault(false)
        }
        if (answers) return false
        return runCatching { ServerSocket(port).use { true } }.getOrDefault(false)
    }

    /** Environment that most servers read when no flag is given (Node's PORT, Spring Boot's relaxed SERVER_PORT). */
    fun env(port: Int): Map<String, String> = mapOf("PORT" to port.toString(), "SERVER_PORT" to port.toString())

    /**
     * [cmd] with [port] put in the way the tool behind it understands. A {port} placeholder in the command wins; a port already written in it is
     * replaced; otherwise the right flag is added for Angular, Vite, webpack, Nuxt, Next, ASP.NET and Django. Anything unrecognised is left as it
     * is (the PORT environment variable still reaches it). [cwd] is where package.json is read to see what an npm script really starts.
     */
    fun apply(cmd: String, cwd: File?, port: Int): String {
        if (cmd.contains("{port}")) return cmd.replace("{port}", port.toString())
        if (PORT_FLAG.containsMatchIn(cmd)) return PORT_FLAG.replace(cmd) { it.groupValues[1] + port }
        Regex("""(-S\s+[^\s:]+:)\d{2,5}""").find(cmd)?.let { return cmd.replace(it.value, it.groupValues[1] + port) }
        val first = cmd.trim().substringBefore(' ').lowercase().removeSuffix(".cmd").removeSuffix(".exe")
        return when {
            first == "dotnet" && Regex("""\brun\b""").containsMatchIn(cmd) -> "$cmd --urls http://localhost:$port"
            (first == "python" || first == "python3" || first == "py") && cmd.contains("http.server") ->
                if (Regex("http\\.server\\s+\\d").containsMatchIn(cmd)) cmd.replace(Regex("(http\\.server\\s+)\\d+"), "$1$port") else "$cmd $port"
            first == "python" || first == "python3" || first == "py" ->
                if (cmd.contains("runserver") && !Regex("""runserver\s+\S""").containsMatchIn(cmd)) "$cmd $port" else cmd
            first == "uvicorn" || first == "hypercorn" || first == "flask" || first == "hugo" || Regex("^php\\s+artisan\\s+serve").containsMatchIn(cmd) -> "$cmd --port $port"
            first == "rails" || Regex("^bin/rails\\s+(server|s)\\b").containsMatchIn(cmd) -> "$cmd -p $port"
            first == "ng" || Regex("""\bng\s+serve\b""").containsMatchIn(cmd) -> "$cmd --port $port"
            first == "vite" || first == "next" || first == "nuxt" -> "$cmd ${flagFor(cmd)} $port"
            first == "npm" || first == "pnpm" || first == "yarn" -> scriptFlag(cmd, first, cwd)?.let { flag ->
                if (first == "yarn") "$cmd $flag $port" else "$cmd -- $flag $port"
            } ?: cmd
            else -> cmd
        }
    }

    private fun flagFor(text: String) = if (Regex("""\bnext\b""").containsMatchIn(text)) "-p" else "--port"

    /** The port flag of whatever the package.json script named in [cmd] starts, or null when it is not a dev server we know. */
    private fun scriptFlag(cmd: String, pm: String, cwd: File?): String? {
        val words = cmd.trim().split(Regex("\\s+")).drop(1).filter { !it.startsWith("-") }
        val name = (if (words.firstOrNull() == "run" || words.firstOrNull() == "run-script") words.getOrNull(1) else words.firstOrNull()) ?: return null
        val body = File(cwd ?: return null, "package.json").takeIf { it.isFile }
            ?.let { runCatching { Json.parseObjectOrNull(it.readText()) }.getOrNull() }?.obj("scripts")?.str(name) ?: return null
        return when {
            Regex("""\bnext\b""").containsMatchIn(body) -> "-p"
            Regex("""\bng\s+serve\b|\bvite\b|webpack(-dev-server)?\s+(serve|server)|webpack-dev-server|\bnuxt\b|\bastro\b|\bparcel\b""").containsMatchIn(body) -> "--port"
            else -> null
        }
    }
}
