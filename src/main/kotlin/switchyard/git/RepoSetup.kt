package switchyard.git

import java.io.File

/** What a folder is, as far as adding it as a Repo goes. */
enum class FolderKind {
    /** The folder does not exist. */
    MISSING,
    /** A folder that is not a git repository yet. */
    NOT_GIT,
    /** A git repository with no commits, so there is nothing to branch from. */
    EMPTY,
    /** A git repository with at least one commit. */
    READY,
}

data class FolderInfo(
    val kind: FolderKind,
    /** The branch the repo is on (for an empty repo, the one its first commit will land on). Blank when not a repo. */
    val branch: String,
    /** Entries in the folder apart from `.git`, capped, so the UI can offer to put them in the first commit. */
    val files: Int,
    val hasGitignore: Boolean,
)

/** Outcome of a setup step. [error] is a message for the person, or null when it worked. */
data class SetupResult(val error: String?, val branch: String = "") {
    val ok: Boolean get() = error == null
}

/**
 * Gets a folder ready to be a Repo: creates the git repository when there is none, and makes the first commit when there are no
 * commits yet, because a Task branches from a commit. Nothing here touches a repo that already has history.
 */
class RepoSetup(private val git: GitCli = GitCli()) {

    fun inspect(path: String): FolderInfo {
        val dir = File(path)
        if (!dir.isDirectory) return FolderInfo(FolderKind.MISSING, "", 0, false)
        val inside = git.run(dir, "rev-parse", "--is-inside-work-tree").out() == "true"
        val files = countEntries(dir)
        val ignore = File(dir, ".gitignore").isFile
        if (!inside) return FolderInfo(FolderKind.NOT_GIT, "", files, ignore)
        val kind = if (hasCommits(dir)) FolderKind.READY else FolderKind.EMPTY
        return FolderInfo(kind, branchOf(dir), files, ignore)
    }

    /**
     * The base branch to store for a Repo that was saved with "HEAD" (or nothing) as its base branch, which is what older versions saved for a repo
     * with no commits. Null when the stored value is fine or the folder cannot tell. A branch the person chose is never replaced.
     */
    fun healedBase(stored: String, folder: FolderInfo): String? =
        if ((stored.isBlank() || stored == "HEAD") && (folder.kind == FolderKind.EMPTY || folder.kind == FolderKind.READY) && folder.branch.isNotBlank() && folder.branch != "HEAD") folder.branch else null

    fun hasCommits(dir: File): Boolean = git.run(dir, "rev-parse", "--verify", "--quiet", "HEAD").ok

    /**
     * The branch HEAD points at, also when that branch has no commits yet (where `rev-parse --abbrev-ref HEAD` just says "HEAD",
     * which used to be saved as the Repo's base branch).
     */
    fun branchOf(dir: File): String {
        val named = git.run(dir, "symbolic-ref", "--short", "-q", "HEAD")
        return if (named.ok && named.out().isNotBlank()) named.out() else git.run(dir, "rev-parse", "--abbrev-ref", "HEAD").out().ifBlank { "main" }
    }

    /**
     * Makes [path] a repo with at least one commit. [includeFiles] puts what is already in the folder into that commit (respecting
     * .gitignore, and adding a starter one when there is none so build output and secrets do not go in); otherwise the commit is empty
     * and the files stay untouched.
     */
    fun prepare(path: String, includeFiles: Boolean): SetupResult {
        val dir = File(path)
        if (!dir.isDirectory) return SetupResult("Folder not found: $path")
        val info = inspect(path)
        if (info.kind == FolderKind.READY) return SetupResult(null, info.branch)
        if (info.kind == FolderKind.NOT_GIT) {
            val init = git.run(dir, "init")
            if (!init.ok) return SetupResult("Could not create a git repository: ${init.message()}")
            // A new project starts on `main` unless the person has chosen another default.
            if (git.run(dir, "config", "--get", "init.defaultBranch").out().isBlank()) git.run(dir, "symbolic-ref", "HEAD", "refs/heads/main")
        }
        if (includeFiles && countEntries(dir) > 0) {
            if (!File(dir, ".gitignore").exists()) runCatching { File(dir, ".gitignore").writeText(STARTER_GITIGNORE) }
            val add = git.run(dir, "add", "-A")
            if (!add.ok) return SetupResult("Could not stage the files: ${add.message()}")
        }
        val commit = git.run(dir, "commit", "--allow-empty", "-m", "Initial commit")
        if (!commit.ok) {
            val text = (commit.stderr + commit.stdout).lowercase()
            return SetupResult(
                if ("ident" in text || "who you are" in text || "auto-detect" in text || "user.email" in text || "user.name" in text)
                    "Git does not know who you are yet, so it cannot make a commit. Run: git config --global user.name \"Your Name\" and git config --global user.email \"you@example.com\", then try again."
                else "Could not make the first commit: ${commit.message()}",
            )
        }
        return SetupResult(null, branchOf(dir))
    }

    /** A brand new project: a folder called [name] inside [parent], with git set up and an empty first commit. Returns the folder (null on failure) and the outcome. */
    fun createProject(parent: String, name: String): Pair<File?, SetupResult> {
        val clean = name.trim()
        val bad = cleanNameProblem(clean)
        if (bad != null) return null to SetupResult(bad)
        val base = File(parent)
        if (!base.isDirectory) return null to SetupResult("Folder not found: $parent")
        val dir = File(base, clean)
        if (dir.exists() && (!dir.isDirectory || (dir.list()?.isNotEmpty() == true))) return null to SetupResult("\"$clean\" already exists in that folder.")
        if (!dir.exists() && !dir.mkdirs()) return null to SetupResult("Could not create ${dir.path}.")
        return dir to prepare(dir.path, includeFiles = false)
    }

    private fun cleanNameProblem(name: String): String? = when {
        name.isEmpty() -> "Give the project a name."
        name.length > 100 -> "That name is too long."
        name == "." || name == ".." || name.endsWith(".") || name.endsWith(" ") -> "That name is not allowed."
        name.any { it in "\\/:*?\"<>|" || it.code < 32 } -> "A project name cannot contain \\ / : * ? \" < > |"
        name.uppercase().substringBefore('.') in RESERVED -> "That name is reserved by Windows."
        else -> null
    }

    private fun countEntries(dir: File): Int = (dir.list() ?: emptyArray()).count { it != ".git" }.coerceAtMost(9999)

    companion object {
        private val RESERVED = setOf("CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8", "COM9", "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9")

        /** Written only when the folder has none, so a first commit does not pick up dependencies, build output or secrets. */
        const val STARTER_GITIGNORE = """# Added by Switchyard so the first commit stays small. Edit freely.
node_modules/
dist/
build/
out/
bin/
obj/
target/
.angular/
.gradle/
.next/
coverage/
__pycache__/
.venv/
venv/
.idea/
.vs/
*.log
*.user
.env
.env.*
.DS_Store
Thumbs.db
"""
    }
}
