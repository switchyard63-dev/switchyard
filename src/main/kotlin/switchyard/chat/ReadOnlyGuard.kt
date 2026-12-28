package switchyard.chat

import switchyard.core.list
import switchyard.core.obj
import switchyard.core.str

/**
 * Best-effort protection for reference repos. When the agent asks permission for an edit, delete or move that touches a read-only
 * repo, the request is refused without bothering the user. This cannot see inside shell commands, so the instruction in the first
 * message and the agent's own permission prompts remain part of the protection. It is not a sandbox.
 */
object ReadOnlyGuard {
    private val WRITE_KINDS = setOf("edit", "delete", "move")

    /** The read-only root that [toolCall] would change, or null. */
    fun blockedRoot(toolCall: Map<String, Any?>, roots: List<String>, windows: Boolean = System.getProperty("os.name").lowercase().contains("win")): String? {
        if (roots.isEmpty()) return null
        val kind = toolCall.str("kind")
        val paths = touchedPaths(toolCall)
        if (kind != null && kind !in WRITE_KINDS && !(kind == "other" && paths.isNotEmpty())) return null
        if (kind == null && paths.isEmpty()) return null
        return roots.firstOrNull { root -> paths.any { inside(it, root, windows) } }
    }

    fun touchedPaths(toolCall: Map<String, Any?>): List<String> {
        val out = ArrayList<String>()
        toolCall.list("locations").forEach { (it as? Map<*, *>)?.get("path")?.toString()?.let(out::add) }
        toolCall.list("content").forEach { c -> (c as? Map<*, *>)?.takeIf { it["type"] == "diff" }?.get("path")?.toString()?.let(out::add) }
        toolCall.obj("rawInput")?.let { raw -> listOf("file_path", "path", "filePath", "notebook_path").forEach { k -> raw.str(k)?.let(out::add) } }
        return out
    }

    fun inside(path: String, root: String, windows: Boolean): Boolean {
        fun norm(p: String): String {
            val parts = ArrayList<String>()
            for (part in p.replace('\\', '/').trimEnd('/').split('/')) {
                when {
                    // A doubled slash is one slash, except the two that start a Windows network path.
                    part == "." || (part.isEmpty() && parts.size > 1) -> {}
                    part == ".." && parts.size > 1 -> parts.removeAt(parts.lastIndex)
                    else -> parts.add(part)
                }
            }
            val s = parts.joinToString("/")
            return if (windows) s.lowercase() else s
        }
        val p = norm(path); val r = norm(root)
        return p == r || p.startsWith("$r/")
    }
}
