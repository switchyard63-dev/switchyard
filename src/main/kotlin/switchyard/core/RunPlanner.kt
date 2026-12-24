package switchyard.core

import java.io.File

/** Where and how to start a Repo's run command: the folder to run it in, the command to type, or the reason it cannot work. */
data class RunPlan(val cwd: File?, val command: String, val error: String? = null, val prep: String? = null, val body: String = command)

/**
 * A Task's worktree is a clean checkout of a branch. The project to run may sit in a subfolder of it (a web app next to an API), may not have its
 * dependencies installed yet, and "ng" is usually not on the PATH. This works those out before anything is typed into a terminal.
 */
object RunPlanner {
    private val SKIP = setOf("node_modules", "dist", "build", "bin", "obj", "out", "target", "coverage", "vendor")

    /** [port], when given, is the port this run should use (see [RunPorts]); it is put into the command the way the tool behind it expects. */
    fun plan(root: File, command: String, windows: Boolean, port: Int? = null): RunPlan {
        val cmd = command.trim()
        val first = cmd.substringBefore(' ').lowercase().removeSuffix(".cmd").removeSuffix(".exe")
        return when (first) {
            "npm", "npx", "yarn", "pnpm", "ng", "node" -> node(root, cmd, first, windows, port)
            "dotnet" -> dotnet(root, cmd, port)
            else -> other(root, cmd, port)
        }
    }

    /** Folder markers for the other kinds of project, so a Go or Rails app in a subfolder is run where it lives. */
    private fun marker(cmd: String): ((File) -> Boolean)? {
        fun has(vararg names: String): (File) -> Boolean = { d -> names.any { File(d, it).exists() } }
        val first = cmd.substringBefore(' ').lowercase()
        return when {
            first == "go" -> has("go.mod")
            first == "cargo" -> has("Cargo.toml")
            first == "bin/rails" || first == "rails" || first == "bundle" -> has("Gemfile")
            first == "php" -> has("artisan", "composer.json")
            first == "mix" -> has("mix.exs")
            first == "deno" -> has("deno.json", "deno.jsonc")
            first == "hugo" -> has("hugo.toml", "hugo.yaml", "hugo.json", "config.toml")
            first == "docker" -> has("compose.yaml", "compose.yml", "docker-compose.yml", "docker-compose.yaml")
            first == "make" -> has("Makefile")
            first == "./gradlew" || first == "gradlew" -> has("gradlew")
            first == "./mvnw" || first == "mvn" -> has("pom.xml")
            first in setOf("python", "python3", "py", "uvicorn", "flask", "hypercorn") && !cmd.contains("http.server") -> has("manage.py", "main.py", "app.py", "pyproject.toml", "requirements.txt")
            else -> null
        }
    }

    private fun other(root: File, cmd: String, port: Int?): RunPlan {
        val dir = marker(cmd)?.let { firstDir(root, it) } ?: root
        return RunPlan(dir, port?.let { RunPorts.apply(cmd, dir, it) } ?: cmd)
    }

    private fun node(root: File, cmd: String, first: String, windows: Boolean, port: Int?): RunPlan {
        val wantsAngular = first == "ng" || cmd.contains("ng serve")
        val dir = firstDir(root) { File(it, "package.json").isFile || (first == "ng" && File(it, "angular.json").isFile) }
            ?: return RunPlan(null, cmd, "There is no package.json in ${root.path} or its subfolders, so \"$cmd\" has nothing to run. " +
                "A Task's worktree is a clean checkout of the branch: files that exist only uncommitted in your repo folder are not in it. Commit the project first, or point the run command at a folder that exists.")
        if (wantsAngular && !File(dir, "angular.json").isFile && first == "ng") {
            return RunPlan(null, cmd, "${dir.path} has a package.json but no angular.json, so Angular's CLI cannot find a project to serve there.")
        }
        val ported = port?.let { RunPorts.apply(cmd, dir, it) } ?: cmd
        val body = if (first == "ng") "npx $ported" else ported
        val install = when {
            File(dir, "node_modules").isDirectory || !File(dir, "package.json").isFile -> null
            File(dir, "pnpm-lock.yaml").isFile -> "pnpm install"
            File(dir, "yarn.lock").isFile -> "yarn install"
            else -> "npm install"
        }
        return RunPlan(dir, if (install == null) body else chain(install, body, windows), null, install, body)
    }

    private fun dotnet(root: File, cmd: String, port: Int?): RunPlan {
        val ported = port?.let { RunPorts.apply(cmd, root, it) } ?: cmd
        if (cmd.contains("--project")) return RunPlan(root, ported)
        val dir = firstDir(root) { d -> d.listFiles()?.any { it.isFile && (it.extension == "csproj" || it.extension == "sln") } == true } ?: root
        return RunPlan(dir, ported)
    }

    /** One line that installs first and then runs, whichever shell the terminal uses: cmd.exe understands && and so does bash, but Windows PowerShell 5 does not. */
    fun chain(first: String, second: String, windows: Boolean) = if (windows) "cmd /c \"$first && $second\"" else "$first && $second"


    /** Splits what is typed in a commands box into commands: one per line, and also at a ';' outside quotes. Blank lines and #comments are dropped. */
    fun split(text: String): List<String> = text.lineSequence().flatMap { splitSemicolons(it) }.map { it.trim() }.filter { it.isNotEmpty() && !it.startsWith("#") }.toList()

    private fun splitSemicolons(line: String): List<String> {
        val out = ArrayList<String>(); val cur = StringBuilder(); var quote = '\u0000'
        for (c in line) {
            when {
                quote != '\u0000' -> { cur.append(c); if (c == quote) quote = '\u0000' }
                c == '"' || c == '\'' -> { quote = c; cur.append(c) }
                c == ';' -> { out.add(cur.toString()); cur.setLength(0) }
                else -> cur.append(c)
            }
        }
        out.add(cur.toString())
        return out
    }

    /**
     * Several commands as one terminal line: [setup] first (only when the caller passes some), then [run], in order, stopping at the first that fails.
     * The terminal opens where the last run command lives; a command that belongs in another folder is run there and the terminal comes back.
     * A dependency install that two commands would both add is added once.
     */
    fun planAll(root: File, setup: List<String>, run: List<String>, windows: Boolean, port: Int? = null): RunPlan {
        if (run.isEmpty()) return RunPlan(null, "", "Set a run command for this Repo first.")
        val setupPlans = setup.map { plan(root, it, windows, null) }
        val runPlans = run.map { plan(root, it, windows, port) }
        (setupPlans + runPlans).firstOrNull { it.error != null }?.let { return it }
        val dir = runPlans.last().cwd!!
        val parts = ArrayList<String>()
        val installed = HashSet<String>()
        fun push(text: String, cwd: File) {
            val line = if (cwd == dir) text else if (windows) "pushd \"${cwd.path}\" && $text && popd" else "(cd \"${cwd.path}\" && $text)"
            if (parts.lastOrNull() != line) parts.add(line)
        }
        for (p in setupPlans + runPlans) {
            p.prep?.takeIf { installed.add(it + "@" + p.cwd) }?.let { push(it, p.cwd!!) }
            push(p.body, p.cwd!!)
        }
        return RunPlan(dir, if (parts.size == 1) parts[0] else chainAll(parts, windows))
    }

    fun chainAll(parts: List<String>, windows: Boolean) = if (windows) "cmd /c \"" + parts.joinToString(" && ") + "\"" else parts.joinToString(" && ")

    /** [root] itself, else the first subfolder (breadth first, two levels) that satisfies [ok]. */
    fun firstDir(root: File, ok: (File) -> Boolean): File? {
        if (ok(root)) return root
        var level = listOf(root)
        repeat(2) {
            level = level.flatMap { d -> d.listFiles { f -> f.isDirectory && !f.name.startsWith(".") && f.name !in SKIP }?.sortedBy { it.name } ?: emptyList() }
            level.firstOrNull(ok)?.let { return it }
        }
        return null
    }
}
