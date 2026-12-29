package switchyard

import java.io.File
import java.lang.reflect.InvocationTargetException
import java.nio.file.Files
import switchyard.git.GitCli

/*
 * A tiny test runner: every public method named test* on a suite class is a test.
 * It needs nothing but the JDK and the Kotlin stdlib, so it runs the same under Gradle (`gradlew selfTest`)
 * and with a bare kotlinc. Tests that use git need `git` on PATH.
 */

class AssertionFailure(message: String) : AssertionError(message)

fun check(condition: Boolean, message: String = "Assertion failed") {
    if (!condition) throw AssertionFailure(message)
}

fun <T> assertEquals(expected: T, actual: T, message: String = "") {
    if (expected != actual) throw AssertionFailure((if (message.isNotEmpty()) "$message: " else "") + "expected <$expected> but was <$actual>")
}

fun fail(message: String): Nothing = throw AssertionFailure(message)

inline fun <reified E : Throwable> assertThrows(block: () -> Unit): E {
    try {
        block()
    } catch (e: Throwable) {
        if (e is E) return e
        throw AssertionFailure("expected ${E::class.java.simpleName} but got ${e::class.java.simpleName}: ${e.message}")
    }
    throw AssertionFailure("expected ${E::class.java.simpleName} but nothing was thrown")
}

/** Throwaway directories and git repositories for tests. */
object Fixtures {
    private val created = ArrayList<File>()
    val git = GitCli()

    fun tempDir(prefix: String = "switchyard-test"): File {
        val dir = Files.createTempDirectory(prefix).toFile()
        created.add(dir)
        return dir
    }

    /** A repo with one commit on `main` containing the given files. */
    fun repo(parent: File, name: String, files: Map<String, String> = mapOf("README.md" to "hello\n")): File {
        val dir = File(parent, name)
        dir.mkdirs()
        val r = git.run(dir, "init", "-b", "main")
        check(r.ok, "git init failed: ${r.stderr}")
        for (cfg in listOf("user.name" to "Test", "user.email" to "test@example.com", "commit.gpgsign" to "false", "core.autocrlf" to "false")) {
            check(git.run(dir, "config", cfg.first, cfg.second).ok)
        }
        for ((path, text) in files) {
            val f = File(dir, path)
            f.parentFile.mkdirs()
            f.writeText(text)
        }
        check(git.run(dir, "add", "-A").ok)
        check(git.run(dir, "commit", "-m", "initial").ok, "initial commit failed")
        return dir
    }

    fun commitFile(repo: File, path: String, text: String, message: String = "change $path") {
        val f = File(repo, path)
        f.parentFile.mkdirs()
        f.writeText(text)
        check(git.run(repo, "add", "-A").ok)
        check(git.run(repo, "commit", "-m", message).ok, "commit failed")
    }

    fun cleanUp() {
        for (d in created) d.deleteRecursively()
        created.clear()
    }
}

fun main() {
    val suites: List<Any> = listOf(
        NamingTest(),
        JsonTest(),
        RegistryTest(),
        WorktreeServiceTest(),
        StatusEngineTest(),
        HookFilesTest(),
        ReviewFormatTest(),
        CompletionTest(),
        BridgeProtocolTest(),
        TranscriptTest(),
        AcpSessionTest(),
        ChatStatusTest(),
        AgentsTest(),
        ReadOnlyGuardTest(),
        RunDetectTests(),
        RunPlannerTests(),
        SideThreadTests(),
        GhostChatTests(),
        ReviewFlowTests(),
        RunPortsTests(),
        RunDetectAngularTests(),
        RunDetectAnyProjectTests(),
        ProgressFilesTests(),
        RepoSetupTests(),
        AgentDocsTests(),
        BaseBranchTests(),
        ReadOnlyBranchTests(),
        RepoModeAndModulesTests(),
    )
    var passed = 0
    val failures = ArrayList<String>()
    for (suite in suites) {
        val name = suite::class.java.simpleName
        val methods = suite::class.java.methods.filter { it.name.startsWith("test") && it.parameterCount == 0 }.sortedBy { it.name }
        for (m in methods) {
            try {
                m.invoke(suite)
                passed++
                println("  PASS  $name.${m.name}")
            } catch (e: InvocationTargetException) {
                val cause = e.targetException
                failures.add("$name.${m.name}: ${cause::class.java.simpleName}: ${cause.message}")
                println("  FAIL  $name.${m.name}: ${cause::class.java.simpleName}: ${cause.message}")
            } finally {
                Fixtures.cleanUp()
            }
        }
    }
    println()
    println("$passed passed, ${failures.size} failed")
    if (failures.isNotEmpty()) {
        failures.forEach { println("FAILED: $it") }
        kotlin.system.exitProcess(1)
    }
}
