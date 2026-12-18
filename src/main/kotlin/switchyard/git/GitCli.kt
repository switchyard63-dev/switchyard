package switchyard.git

import java.io.File
import java.util.concurrent.TimeUnit

data class GitResult(val exitCode: Int, val stdout: String, val stderr: String) {
    val ok: Boolean get() = exitCode == 0
    fun out(): String = stdout.trim()

    /** A short message suitable for showing to the user. */
    fun message(): String = (stderr.ifBlank { stdout }).trim().lines().lastOrNull { it.isNotBlank() } ?: "git exited with code $exitCode"
}

/** Runs the git command line. No IDE dependency, so it can be tested on throwaway repositories. */
class GitCli(
    private val executable: String = "git",
    private val timeoutSeconds: Long = 120,
) {
    fun run(dir: String, vararg args: String): GitResult = run(File(dir), *args)

    fun run(dir: File, vararg args: String): GitResult {
        val command = listOf(executable, "-c", "core.quotepath=false") + args
        val builder = ProcessBuilder(command).directory(dir)
        builder.environment()["GIT_TERMINAL_PROMPT"] = "0"
        builder.environment()["LC_ALL"] = "C"
        val process = try {
            builder.start()
        } catch (e: java.io.IOException) {
            return GitResult(127, "", "Could not start git: ${e.message}")
        }
        process.outputStream.close()
        val out = StringBuilder()
        val err = StringBuilder()
        val outThread = Thread { out.append(process.inputStream.readBytes().toString(Charsets.UTF_8)) }
        val errThread = Thread { err.append(process.errorStream.readBytes().toString(Charsets.UTF_8)) }
        outThread.start()
        errThread.start()
        if (!process.waitFor(timeoutSeconds, TimeUnit.SECONDS)) {
            process.destroyForcibly()
            outThread.join(2000)
            errThread.join(2000)
            return GitResult(124, out.toString(), "git ${args.firstOrNull()} timed out after ${timeoutSeconds}s")
        }
        outThread.join()
        errThread.join()
        return GitResult(process.exitValue(), out.toString(), err.toString())
    }
}
