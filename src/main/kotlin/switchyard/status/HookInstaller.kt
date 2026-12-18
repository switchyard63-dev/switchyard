package switchyard.status

import switchyard.core.Json
import switchyard.core.bool
import java.nio.file.Files
import java.nio.file.Path
import java.nio.file.Paths
import java.nio.file.StandardCopyOption

/** A file the hook installer would write, shown to the user before anything is installed. */
data class HookFile(val path: Path, val content: String, val executable: Boolean = false)

object HookScripts {
    fun bash(): String = load("hooks/emit.sh")
    fun powershell(): String = load("hooks/emit.ps1")

    private fun load(name: String): String {
        val stream = HookScripts::class.java.classLoader.getResourceAsStream(name)
            ?: error("Missing resource $name")
        return stream.use { it.readBytes().toString(Charsets.UTF_8) }
    }
}

/**
 * Installs (and removes) Copilot CLI hooks that report each Task's status (ADR 0002).
 *
 * Writes `<copilotHome>/hooks/switchyard.json` plus two small scripts under `<switchyardHome>/hooks/`.
 * Nothing is written until [install] is called, and [uninstall] removes exactly what [install] wrote.
 */
class HookInstaller(
    val copilotHome: Path,
    val switchyardHome: Path,
) {
    val configFile: Path = copilotHome.resolve("hooks").resolve("switchyard.json")
    val bashScript: Path = switchyardHome.resolve("hooks").resolve("emit.sh")
    val powershellScript: Path = switchyardHome.resolve("hooks").resolve("emit.ps1")
    val eventsDir: Path = switchyardHome.resolve("events")

    /** Events we listen to. Each maps to a Task status in [HookStatusMapping]. */
    private val events = listOf("sessionStart", "sessionEnd", "userPromptSubmitted", "agentStop", "notification", "errorOccurred", "permissionRequest")

    fun files(): List<HookFile> = listOf(
        HookFile(configFile, configJson()),
        HookFile(bashScript, HookScripts.bash(), executable = true),
        HookFile(powershellScript, HookScripts.powershell()),
    )

    fun configJson(): String {
        val hooks = LinkedHashMap<String, Any?>()
        for (event in events) {
            hooks[event] = listOf(
                linkedMapOf(
                    "type" to "command",
                    "bash" to "sh ${shQuote(bashScript.toString())} $event",
                    "powershell" to "powershell -NoProfile -ExecutionPolicy Bypass -File ${psQuote(powershellScript.toString())} $event",
                    "timeoutSec" to 10,
                ),
            )
        }
        return Json.write(linkedMapOf("version" to 1, "hooks" to hooks), pretty = true) + "\n"
    }

    fun isInstalled(): Boolean = files().all { f ->
        Files.isRegularFile(f.path) && Files.readString(f.path) == f.content
    }

    fun install() {
        for (f in files()) {
            Files.createDirectories(f.path.parent)
            val tmp = f.path.resolveSibling(f.path.fileName.toString() + ".tmp")
            Files.writeString(tmp, f.content)
            Files.move(tmp, f.path, StandardCopyOption.REPLACE_EXISTING)
            if (f.executable) f.path.toFile().setExecutable(true)
        }
        Files.createDirectories(eventsDir)
    }

    fun uninstall() {
        for (f in files()) Files.deleteIfExists(f.path)
        // Remove the hooks folder under switchyardHome if it is now empty. Never touch Copilot's own hooks folder.
        val hooksDir = bashScript.parent
        if (Files.isDirectory(hooksDir) && Files.list(hooksDir).use { it.findAny().isEmpty }) Files.delete(hooksDir)
    }

    /** True if the user's Copilot settings turn every hook off, in which case Switchyard falls back to polling. */
    fun hooksDisabledBySettings(): Boolean =
        listOf("settings.json", "config.json").any { name ->
            val f = copilotHome.resolve(name)
            Files.isRegularFile(f) && (Json.parseObjectOrNull(Files.readString(f))?.bool("disableAllHooks") == true)
        }

    companion object {
        fun defaultCopilotHome(env: Map<String, String> = System.getenv()): Path =
            env["COPILOT_HOME"]?.takeIf { it.isNotBlank() }?.let { Paths.get(it) }
                ?: Paths.get(System.getProperty("user.home"), ".copilot")

        fun defaultSwitchyardHome(): Path = Paths.get(System.getProperty("user.home"), ".switchyard")

        fun shQuote(s: String): String = "'" + s.replace("'", "'\\''") + "'"
        fun psQuote(s: String): String = "'" + s.replace("'", "''") + "'"
    }
}

/** Reads and removes the event files the hook script drops into [dir]. */
class EventInbox(val dir: Path) {
    /** Returns pending events oldest first and deletes their files. Unparseable files are deleted too. */
    fun drain(): List<HookEvent> {
        if (!Files.isDirectory(dir)) return emptyList()
        val files = Files.list(dir).use { s ->
            s.filter { it.fileName.toString().endsWith(".evt") }.toList()
        }.sortedWith(compareBy({ lastModified(it) }, { it.fileName.toString() }))
        val events = ArrayList<HookEvent>()
        for (f in files) {
            try {
                HookEventParser.parse(Files.readString(f))?.let(events::add)
            } catch (e: java.io.IOException) {
                // unreadable, drop it
            }
            try {
                Files.deleteIfExists(f)
            } catch (e: java.io.IOException) {
                // still locked; try again next time
            }
        }
        sweepStaleTempFiles()
        return events
    }

    private fun lastModified(p: Path): Long = try {
        Files.getLastModifiedTime(p).toMillis()
    } catch (e: java.io.IOException) {
        0L
    }

    private fun sweepStaleTempFiles() {
        val cutoff = System.currentTimeMillis() - 60 * 60 * 1000
        Files.list(dir).use { s ->
            s.filter { it.fileName.toString().endsWith(".tmp") && lastModified(it) < cutoff }.toList()
        }.forEach { Files.deleteIfExists(it) }
    }
}
