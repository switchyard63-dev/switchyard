package switchyard.core

import java.io.File
import java.util.concurrent.ConcurrentHashMap

/** One step of a plan read from a file: a ticket, or a checkbox line of a checklist. */
data class FileStep(val content: String, val status: String, val path: String, val line: Int)

/** A plan found in a worktree. [source] is where it came from, shown to the person so a wrong pick is easy to spot. */
data class FilePlan(val rootId: String, val source: String, val kind: String, val steps: List<FileStep>)

/** A worktree to search. [touched] are the files the agent changed or added there (relative, with `/`); they are preferred. */
class ProgressRoot(val id: String, val dir: File, val touched: Set<String> = emptySet())

/**
 * Fills the Progress tab when the agent sends no plan of its own, by reading every Markdown file in the repos and going by what is inside:
 *  - a file with a `Status:` line is a ticket, and several of those in one folder make a list of tickets;
 *  - a file with checkbox lines (`- [ ]`, `- [x]`) is a checklist.
 * No folder or file names are guessed. Files the agent changed or added come first, then whatever was touched most recently.
 */
object ProgressFiles {
    private val SKIP = setOf(".git", "node_modules", "dist", "build", "out", "bin", "obj", "target", ".idea", ".angular", ".gradle", "coverage", "vendor", ".next", ".venv", "venv", "__pycache__", ".switchyard")
    private const val MAX_FILES = 3000
    private const val MAX_STEPS = 60
    private const val MAX_BYTES = 200_000L

    private val CHECKBOX = Regex("""^\s*[-*+]\s+\[([ xX~/])]\s+(.+?)\s*$""")
    private val HEADING = Regex("""^#{1,3}\s+(.+?)\s*#*\s*$""")
    private val STATUS_LINE = Regex("""^\s*[>*_\-\s]*\**\s*(?:status|state)\s*\**\s*[:=]\s*\**\s*(.+?)\s*$""", RegexOption.IGNORE_CASE)
    private val TITLE_LINE = Regex("""^title\s*:\s*(.+)$""", RegexOption.IGNORE_CASE)

    /** What one Markdown file says, kept until the file changes so repeated scans only re-read what moved. */
    private class Parsed(val title: String, val status: String?, val boxes: List<Pair<Int, Pair<String, String>>>)
    private class Cached(val modified: Long, val length: Long, val parsed: Parsed)
    private val cache = ConcurrentHashMap<String, Cached>()

    private class Doc(val rootId: String, val root: File, val file: File, val modified: Long, val touched: Boolean, val parsed: Parsed) {
        val rel: String get() = file.relativeTo(root).path.replace('\\', '/')
    }
    private class Cand(val touched: Boolean, val newest: Long, val tickets: Boolean, val build: () -> FilePlan?)

    /** The plan to show for these worktrees, or null when no ticket list or checklist is found. */
    fun scan(roots: List<ProgressRoot>): FilePlan? {
        val docs = roots.filter { it.dir.isDirectory }.flatMap { docsIn(it) }
        val cands = ArrayList<Cand>()
        // Tickets: files that carry a status, grouped by the folder they sit in.
        docs.filter { it.parsed.status != null }.groupBy { it.rootId to it.file.parentFile.path }.values.filter { it.size >= 2 }.forEach { g ->
            cands.add(Cand(g.any { it.touched }, g.maxOf { it.modified }, true) { tickets(g) })
        }
        // Checklists: any file with at least two checkboxes.
        docs.filter { it.parsed.boxes.size >= 2 }.forEach { d -> cands.add(Cand(d.touched, d.modified, false) { checklist(d) }) }
        for (c in cands.sortedWith(compareByDescending<Cand> { it.touched }.thenByDescending { it.newest }.thenByDescending { it.tickets })) c.build()?.let { return it }
        return null
    }

    private fun docsIn(r: ProgressRoot): List<Doc> {
        val out = ArrayList<Doc>()
        val stack = ArrayDeque<File>().also { it.add(r.dir) }
        while (stack.isNotEmpty() && out.size < MAX_FILES) {
            val kids = stack.removeLast().listFiles() ?: continue
            for (f in kids) {
                if (f.isDirectory) { if (f.name !in SKIP) stack.add(f); continue }
                if (!f.extension.equals("md", true)) continue
                val len = f.length(); if (len !in 1..MAX_BYTES) continue
                val mod = f.lastModified()
                val rel = f.relativeTo(r.dir).path.replace('\\', '/')
                val parsed = cache[f.path]?.takeIf { it.modified == mod && it.length == len }?.parsed
                    ?: parse(f).also { cache[f.path] = Cached(mod, len, it) }
                out.add(Doc(r.id, r.dir, f, mod, rel in r.touched, parsed))
            }
        }
        return out
    }

    private fun parse(f: File): Parsed {
        val lines = runCatching { f.readLines() }.getOrDefault(emptyList())
        val boxes = lines.mapIndexedNotNull { i, l -> CHECKBOX.matchEntire(l)?.let { m -> (i + 1) to (m.groupValues[1] to clean(m.groupValues[2])) } }
        return Parsed(titleOf(f, lines), statusOf(lines), boxes)
    }

    private fun tickets(group: List<Doc>): FilePlan? {
        val first = group.first()
        val steps = group.sortedWith { a, b -> natural(a.file.name, b.file.name) }.take(MAX_STEPS).map { d -> FileStep(d.parsed.title, statusWord(d.parsed.status ?: ""), d.rel, 1) }
        val dir = first.file.parentFile.relativeTo(first.root).path.replace('\\', '/').ifEmpty { "." }
        return if (steps.size >= 2) FilePlan(first.rootId, dir, "tickets", steps) else null
    }

    private fun checklist(d: Doc): FilePlan? {
        val steps = d.parsed.boxes.take(MAX_STEPS).map { (line, b) -> FileStep(b.second, when (b.first) { " " -> "pending"; "x", "X" -> "completed"; else -> "in_progress" }, d.rel, line) }
        return if (steps.size >= 2) FilePlan(d.rootId, d.rel, "checklist", steps) else null
    }

    /** `done`, `closed`... count as finished; `in progress`, `doing`... as running; anything else as not started. */
    fun statusOf(value: String) = statusWord(value)

    private fun statusWord(value: String): String {
        val v = value.lowercase().replace(Regex("[^a-z ]"), " ").replace(Regex("\\s+"), " ").trim()
        return when {
            v.isEmpty() -> "pending"
            Regex("\\b(not done|not started|todo|to do|open|pending|backlog|blocked|reopened)\\b").containsMatchIn(v) -> "pending"
            Regex("\\b(done|closed|complete|completed|resolved|merged|shipped|finished|fixed)\\b").containsMatchIn(v) -> "completed"
            Regex("\\b(in progress|inprogress|doing|wip|started|active|working|review|in review)\\b").containsMatchIn(v) -> "in_progress"
            else -> "pending"
        }
    }

    /** The raw status text of a ticket (front matter or a `Status:` line near the top), or null when the file has none. */
    private fun statusOf(lines: List<String>): String? {
        var from = 0
        if (lines.firstOrNull()?.trim() == "---") {
            val end = lines.drop(1).indexOfFirst { it.trim() == "---" }
            if (end >= 0) { lines.subList(1, end + 1).forEach { l -> STATUS_LINE.matchEntire(l)?.let { return it.groupValues[1] } }; from = end + 2 }
        }
        lines.drop(from).take(40).forEach { l -> STATUS_LINE.matchEntire(l)?.let { return it.groupValues[1] } }
        return null
    }

    private fun titleOf(f: File, lines: List<String>): String {
        lines.firstNotNullOfOrNull { HEADING.matchEntire(it)?.groupValues?.get(1) }?.let { return clean(it) }
        lines.firstNotNullOfOrNull { TITLE_LINE.matchEntire(it.trim())?.groupValues?.get(1) }?.let { return clean(it.trim('"', '\'')) }
        return f.nameWithoutExtension.replace('-', ' ').replace('_', ' ').trim().replaceFirstChar { it.uppercase() }
    }

    private fun clean(s: String) = s.replace(Regex("""[*_`]"""), "").replace(Regex("""\[([^\]]+)]\([^)]*\)"""), "$1").trim()

    /** "2-x" sorts before "10-x". */
    private fun natural(a: String, b: String): Int {
        val ta = Regex("""\d+|\D+""").findAll(a.lowercase()).map { it.value }.toList()
        val tb = Regex("""\d+|\D+""").findAll(b.lowercase()).map { it.value }.toList()
        for (i in 0 until minOf(ta.size, tb.size)) {
            val x = ta[i]; val y = tb[i]
            val c = if (x[0].isDigit() && y[0].isDigit()) (x.toBigInteger().compareTo(y.toBigInteger())).takeIf { it != 0 } ?: x.length.compareTo(y.length) else x.compareTo(y)
            if (c != 0) return c
        }
        return ta.size.compareTo(tb.size)
    }
}
