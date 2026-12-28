package switchyard.core

import java.nio.file.Path
import java.nio.file.Paths

/** Slugs, branch names, worktree locations, per-Task environment variables and shell quoting. */
object Naming {
    const val BRANCH_PREFIX = "switchyard/"
    private const val MAX_SLUG = 48

    /** "TB-142 Add Login!" becomes "tb-142-add-login". Never empty. */
    fun slugify(input: String): String {
        val sb = StringBuilder()
        var lastDash = true
        for (ch in input.lowercase()) {
            if (ch in 'a'..'z' || ch in '0'..'9') {
                sb.append(ch)
                lastDash = false
            } else if (!lastDash) {
                sb.append('-')
                lastDash = true
            }
        }
        var slug = sb.toString().trimEnd('-')
        if (slug.length > MAX_SLUG) slug = slug.substring(0, MAX_SLUG).trimEnd('-')
        return slug.ifEmpty { "task" }
    }

    fun branchName(slug: String): String = BRANCH_PREFIX + slug

    /**
     * The branch a Task is pushed under: the title the user typed, made safe for git ("Add CSV export!" becomes "Add-CSV-export").
     * Case and slashes are kept ("feature/Add login" becomes "feature/Add-login"). Never empty.
     */
    fun reviewBranch(title: String, ticket: String = ""): String {
        val raw = title.trim().ifEmpty { ticket.trim() }
        var s = raw.replace(Regex("""[\s~^:?*\[\]\\<>|"'!#$%&(){};,=+`]+"""), "-")
        s = s.replace(Regex("""\.{2,}"""), ".").replace("@{", "-").replace(Regex("""/{2,}"""), "/").replace(Regex("""-{2,}"""), "-")
        s = s.split('/').joinToString("/") { it.trim('-', '.').removeSuffix(".lock").trim('-', '.') }.replace(Regex("""/{2,}"""), "/").trim('/')
        if (s.length > 100) s = s.substring(0, 100).trimEnd('-', '.', '/')
        return s.ifEmpty { "task" }
    }

    /** `<repo>.switchyard/<slug>` next to the main checkout. */
    fun worktreePath(repoPath: String, slug: String): Path {
        val repo = Paths.get(repoPath).toAbsolutePath().normalize()
        val parent = repo.parent ?: repo
        return parent.resolve(repo.fileName.toString() + ".switchyard").resolve(slug)
    }

    private const val READ_MARK = ".read-"

    /** Beside the Task worktrees. A slug has no dot and the Task id is its own, so it cannot meet a worktree or another Task's checkout. */
    fun readOnlyPath(repoPath: String, slug: String, taskId: String): Path = worktreePath(repoPath, slug + READ_MARK + taskId)

    /** Whether [path] has the shape [readOnlyPath] makes. Nothing else is removed as a read-only checkout. */
    fun isReadOnlyPath(path: String): Boolean {
        val p = Paths.get(path)
        return p.fileName?.toString()?.contains(READ_MARK) == true && p.parent?.fileName?.toString()?.endsWith(".switchyard") == true
    }

    /** Smallest multiple of [step] (starting at [step]) that no other Task uses. */
    fun allocatePortOffset(used: Collection<Int>, step: Int = 100): Int {
        var candidate = step
        val taken = used.toHashSet()
        while (candidate in taken) candidate += step
        return candidate
    }

    /** Environment variables for a Task's Agent session. The plugin never edits a Repo's own config; it only exports these. */
    fun taskEnvironment(task: SwitchTask, workspace: Workspace?): Map<String, String> {
        val env = LinkedHashMap<String, String>()
        env["SWITCHYARD_TASK"] = task.id
        env["SWITCHYARD_TICKET"] = task.ticket
        env["SWITCHYARD_SLUG"] = task.slug
        env["SWITCHYARD_BRANCH"] = task.branch
        env["SWITCHYARD_PORT_OFFSET"] = task.portOffset.toString()
        env["SWITCHYARD_PRIMARY_REPO"] = task.primaryRepoId
        for (wt in task.worktrees) {
            val name = workspace?.repo(wt.repoId)?.name ?: wt.repoId
            env["SWITCHYARD_REPO_" + envKey(name)] = wt.worktreePath
        }
        return env
    }

    fun envKey(name: String): String {
        val sb = StringBuilder()
        for (ch in name.uppercase()) sb.append(if (ch in 'A'..'Z' || ch in '0'..'9') ch else '_')
        return sb.toString().trim('_').ifEmpty { "REPO" }
    }
}

enum class ShellKind { POSIX, POWERSHELL, CMD;

    companion object {
        /** Guesses the shell from its executable path, e.g. "C:\\Program Files\\PowerShell\\7\\pwsh.exe". */
        fun fromPath(shellPath: String?): ShellKind {
            val name = (shellPath ?: "").replace('\\', '/').substringAfterLast('/').lowercase().removeSuffix(".exe")
            return when {
                name == "pwsh" || name == "powershell" -> POWERSHELL
                name == "cmd" -> CMD
                else -> POSIX
            }
        }
    }
}

/** Builds the one command line that starts Copilot CLI inside the user's own shell. */
object CopilotCommand {
    fun quote(arg: String, shell: ShellKind): String = when (shell) {
        ShellKind.POSIX -> "'" + arg.replace("'", "'\\''") + "'"
        ShellKind.POWERSHELL -> "'" + arg.replace("'", "''") + "'"
        ShellKind.CMD -> "\"" + arg.replace("\"", "\"\"") + "\""
    }

    /**
     * Starts Copilot with every other worktree of the Task as an extra directory.
     * [resumeSessionId]: null starts a new session; "" opens Copilot's own session picker; otherwise resumes that session.
     */
    fun build(
        copilotExecutable: String,
        extraDirs: List<String>,
        shell: ShellKind,
        resumeSessionId: String? = null,
    ): String {
        val parts = ArrayList<String>()
        val needsQuote = copilotExecutable.any { it == ' ' || it == '\\' }
        parts.add(
            when {
                !needsQuote -> copilotExecutable // a bare "copilot" works in every shell
                shell == ShellKind.POWERSHELL -> "& " + quote(copilotExecutable, shell) // call operator for a quoted path
                else -> quote(copilotExecutable, shell)
            },
        )
        // Separate-argument form (--add-dir <path>) because quoting "--add-dir='x'" differs between shells.
        for (dir in extraDirs) {
            parts.add("--add-dir")
            parts.add(quote(dir, shell))
        }
        when {
            resumeSessionId == null -> {}
            resumeSessionId.isEmpty() -> parts.add("--resume")
            else -> {
                parts.add("--resume")
                parts.add(quote(resumeSessionId, shell))
            }
        }
        return parts.joinToString(" ")
    }
}
