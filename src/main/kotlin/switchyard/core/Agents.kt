package switchyard.core

import switchyard.chat.AcpLaunch

/** The coding agents a Task can use. Each Task picks one when it is created. */
object Agents {
    const val COPILOT = "copilot"
    const val CLAUDE = "claude"

    /**
     * The official ACP adapter for Claude Code. Its docs do not state a binary name, so the whole command is a setting.
     * `npx -y` runs the package without a global install.
     */
    const val DEFAULT_CLAUDE_ACP = "npx -y @agentclientprotocol/claude-agent-acp"
    const val DEFAULT_CLAUDE_EXE = "claude"

    fun normalize(id: String?): String = if (id == CLAUDE) CLAUDE else COPILOT

    fun label(id: String?): String = if (normalize(id) == CLAUDE) "Claude Code" else "GitHub Copilot CLI"

    /** The command that starts the agent's ACP server for the chat. */
    fun acpCommand(agent: String, copilotExe: String, claudeAcp: String, extraDirs: List<String>, windows: Boolean): List<String> =
        if (normalize(agent) == CLAUDE) {
            val parts = splitCommand(claudeAcp.ifBlank { DEFAULT_CLAUDE_ACP })
            val direct = !windows || parts.first().lowercase().endsWith(".exe")
            if (direct) parts else listOf("cmd.exe", "/d", "/c") + parts // npx and friends are .cmd shims on Windows
        } else {
            AcpLaunch.command(copilotExe, extraDirs, windows)
        }

    /** The executable typed into the IDE terminal for the "Open in terminal" fallback. Both CLIs accept --add-dir and --resume. */
    fun terminalExe(agent: String, copilotExe: String, claudeExe: String): String =
        if (normalize(agent) == CLAUDE) claudeExe.ifBlank { DEFAULT_CLAUDE_EXE } else copilotExe

    /**
     * Copilot takes the other worktrees as --add-dir arguments. For Claude's ACP adapter we do not know a documented way to be sure,
     * so the adapter is also asked via session metadata (ignored if unsupported), and every agent is told in words.
     */
    fun needsContextMessage(agent: String): Boolean = true

    /**
     * One entry per writable repo of the Task: (name, worktree path, is the starting repo); [readOnly] are (name, path) of reference repos.
     * [database] is null when the Task has no IDE database tools, otherwise the data source name the user gave (possibly empty).
     * Empty when there is nothing to tell: one repo and no database.
     */
    const val MAX_INSTRUCTIONS = 4000

    fun contextMessage(branch: String, repos: List<Triple<String, String, Boolean>>, readOnly: List<Pair<String, String>> = emptyList(), database: String? = null, design: Pair<String, List<String>>? = null, instructions: List<Pair<String, String>> = emptyList()): String {
        if (repos.size + readOnly.size < 2 && database == null && design == null && instructions.isEmpty()) return ""
        return buildString {
            append("Context from Switchyard:\n")
            if (repos.size > 1) {
                append("This task spans several git repositories. Writable, each checked out in its own worktree on the branch `$branch`:\n")
                for ((name, path, primary) in repos) append("- $name: $path").append(if (primary) " (your working directory)" else "").append('\n')
                append("You may read, search and edit files in these, using the absolute paths. Look in the other repos when the task touches an API, a database schema or a shared contract.\n")
            }
            if (readOnly.isNotEmpty()) {
                append("READ-ONLY reference repos. Read and search them for context, but never create, edit, delete or move files in them, and run no command that changes them:\n")
                for ((name, path) in readOnly) append("- $name: $path\n")
            }
            if (instructions.isNotEmpty()) {
                append("STANDING INSTRUCTIONS from the user, per repo. Follow them whenever you work in or write code for that repo:\n")
                for ((name, text) in instructions) append("[$name]\n").append(text.trim().take(MAX_INSTRUCTIONS)).append('\n')
            }
            if (database != null) {
                append("DATABASE: the WebStorm IDE MCP server is connected as `webstorm`. Use its database tools (list the connections first, then execute_sql_query, and the table or schema tools) to inspect the data source")
                append(if (database.isNotBlank()) " named \"$database\"" else " the task needs")
                append(". Treat the database as READ-ONLY: only run SELECT queries and schema inspection, never INSERT, UPDATE, DELETE, DDL or anything else that changes data. Do not use the IDE's terminal or file tools through that server; use your own tools for those.\n")
            }
            if (design != null) {
                append("DESIGN REFERENCES: the folder ${design.first} holds design images for this task. Open and look at the relevant ones before building or changing UI, and match them. Read-only; do not change that folder.\n")
                if (design.second.isNotEmpty()) append("Files: ").append(design.second.joinToString(", ")).append('\n')
            }
            append("Commit nothing yourself: Switchyard commits and merges the writable repos when the task is completed.\n\n")
        }
    }

    /** Splits a command line on spaces, keeping "double" and 'single' quoted parts together. */
    fun splitCommand(line: String): List<String> {
        val out = ArrayList<String>()
        val cur = StringBuilder()
        var quote: Char? = null
        var any = false
        for (ch in line) {
            when {
                quote != null -> if (ch == quote) quote = null else cur.append(ch)
                ch == '"' || ch == '\'' -> { quote = ch; any = true }
                ch.isWhitespace() -> if (cur.isNotEmpty() || any) { out.add(cur.toString()); cur.clear(); any = false }
                else -> cur.append(ch)
            }
        }
        if (cur.isNotEmpty() || any) out.add(cur.toString())
        return out
    }
}
