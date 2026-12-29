package switchyard.git

import java.io.File
import java.nio.file.Files
import java.nio.file.LinkOption
import java.nio.file.attribute.BasicFileAttributes

/**
 * Saves a Task's worktree from a fresh `npm install` (or pnpm / yarn / bun) by pointing its `node_modules` at the main checkout's, when
 * that is safe: the worktree's package.json and lockfile are byte for byte the ones the main checkout was installed from.
 *
 * - The link is a symbolic link, or a directory junction on Windows (no admin rights needed).
 * - It is hidden from git through the repo's `info/exclude`, so `git add -A` can never commit it.
 * - It is removed before a worktree is deleted, so deleting the worktree can never reach into the main checkout's modules.
 * - When the lockfile differs (the branch changed dependencies) nothing is linked and the normal install runs.
 */
object NodeModulesShare {
    private val LOCKS = listOf("package-lock.json", "npm-shrinkwrap.json", "pnpm-lock.yaml", "yarn.lock", "bun.lock", "bun.lockb")
    private val SKIP = setOf("node_modules", "dist", "build", "out", "target", "coverage")

    /** Folders under [root] (relative, "" for [root] itself, two levels deep) that hold a package.json. */
    fun projectDirs(root: File, depth: Int = 2): List<String> {
        val found = ArrayList<String>()
        fun walk(dir: File, rel: String, left: Int) {
            if (File(dir, "package.json").isFile) found.add(rel)
            if (left == 0) return
            val kids = dir.listFiles { f -> f.isDirectory && !f.name.startsWith(".") && f.name !in SKIP && !isLink(f) } ?: return
            for (k in kids.sortedBy { it.name }) walk(k, if (rel.isEmpty()) k.name else "$rel/${k.name}", left - 1)
        }
        walk(root, "", depth)
        return found
    }

    /** True for a symbolic link or a Windows junction, which must be removed as a link and never walked into or deleted through. */
    fun isLink(f: File): Boolean {
        val p = f.toPath()
        if (Files.isSymbolicLink(p)) return true
        return try {
            Files.readAttributes(p, BasicFileAttributes::class.java, LinkOption.NOFOLLOW_LINKS).isOther
        } catch (_: Exception) {
            false
        }
    }

    /**
     * Links each project folder's `node_modules` in [worktreeRoot] to the one in [mainRoot] where that is safe (see the class comment).
     * Returns the folders linked (relative, "" for the root). Folders that already have a `node_modules` are left alone.
     */
    fun link(git: GitCli, mainRoot: File, worktreeRoot: File, windows: Boolean): List<String> {
        val linked = ArrayList<String>()
        for (rel in projectDirs(worktreeRoot)) {
            val main = if (rel.isEmpty()) mainRoot else File(mainRoot, rel)
            val tree = if (rel.isEmpty()) worktreeRoot else File(worktreeRoot, rel)
            val mainModules = File(main, "node_modules")
            val treeModules = File(tree, "node_modules")
            if (!mainModules.isDirectory || isLink(mainModules) || mainModules.list().isNullOrEmpty()) continue
            if (treeModules.exists() || isLink(treeModules)) continue
            if (!sameBytes(File(main, "package.json"), File(tree, "package.json"))) continue
            val locks = LOCKS.filter { File(main, it).isFile || File(tree, it).isFile }
            if (locks.isEmpty() || locks.any { !sameBytes(File(main, it), File(tree, it)) }) continue
            if (!create(treeModules, mainModules, windows)) continue
            exclude(git, worktreeRoot, if (rel.isEmpty()) "/node_modules" else "/$rel/node_modules")
            linked.add(rel)
        }
        return linked
    }

    /** Removes every `node_modules` link in [worktreeRoot] (the links only, never what they point at). Returns how many. */
    fun unlinkAll(worktreeRoot: File): Int {
        var n = 0
        for (rel in projectDirs(worktreeRoot)) {
            val modules = File(if (rel.isEmpty()) worktreeRoot else File(worktreeRoot, rel), "node_modules")
            if (isLink(modules) && runCatching { Files.delete(modules.toPath()) }.isSuccess) n++
        }
        return n
    }

    /** True if any project folder of [worktreeRoot] has a linked `node_modules`. */
    fun hasLink(worktreeRoot: File): Boolean =
        projectDirs(worktreeRoot).any { rel -> isLink(File(if (rel.isEmpty()) worktreeRoot else File(worktreeRoot, rel), "node_modules")) }

    /** A setup line that only installs packages, which is not needed when the modules are linked. */
    fun isInstallCommand(line: String): Boolean =
        Regex("""^(npm\s+(i|install|ci)|pnpm\s+(i|install)|yarn(\s+install)?|bun\s+(i|install))(\s+--?[\w-]+)*$""", RegexOption.IGNORE_CASE).matches(line.trim())

    private fun sameBytes(a: File, b: File): Boolean = a.isFile && b.isFile && a.length() == b.length() && a.readBytes().contentEquals(b.readBytes())

    private fun create(link: File, target: File, windows: Boolean): Boolean {
        try {
            Files.createSymbolicLink(link.toPath(), target.toPath())
            return true
        } catch (_: Exception) {
            // Windows without developer mode cannot make symbolic links; a junction needs no rights.
        }
        if (!windows) return false
        return try {
            val p = ProcessBuilder("cmd", "/c", "mklink", "/J", link.path, target.path).redirectErrorStream(true).start()
            p.inputStream.readBytes()
            p.waitFor() == 0 && link.isDirectory
        } catch (_: Exception) {
            false
        }
    }

    /** Adds [pattern] to the repo's shared `info/exclude` so git ignores the link even though a link is not a directory to `node_modules/`. */
    private fun exclude(git: GitCli, worktreeRoot: File, pattern: String) {
        val path = git.run(worktreeRoot, "rev-parse", "--git-path", "info/exclude").out()
        if (path.isBlank()) return
        val file = File(path).let { if (it.isAbsolute) it else File(worktreeRoot, path) }
        runCatching {
            file.parentFile?.mkdirs()
            val text = if (file.isFile) file.readText() else ""
            if (text.lines().any { it.trim() == pattern }) return
            file.appendText((if (text.isEmpty() || text.endsWith("\n")) "" else "\n") + pattern + "\n")
        }
    }
}
