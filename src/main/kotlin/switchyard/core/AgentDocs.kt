package switchyard.core

/** Which of the files an agent added to a worktree are worth listing as documents. */
object AgentDocs {
    private val DOC_EXT = setOf("md", "mdx", "markdown", "txt", "rst", "adoc", "pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "csv", "html", "svg", "png", "jpg", "jpeg", "gif", "webp")
    private val PAGE_NAMES = setOf("index", "home")

    fun isDocument(path: String) = path.substringAfterLast('.', "").lowercase() in DOC_EXT

    /**
     * HTML is usually a page or app the agent built, not a document. A lone HTML file with a specific name stays; index/home pages
     * and any crowd of HTML files go. Everything else is kept in its order.
     */
    fun <T> dropHtmlNoise(files: List<T>, path: (T) -> String): List<T> {
        fun html(t: T) = path(t).substringAfterLast('.', "").lowercase() == "html"
        val pages = files.filter(::html)
        return files.filter { f -> !html(f) || (pages.size == 1 && path(f).substringAfterLast('/').substringAfterLast('\\').substringBeforeLast('.').lowercase() !in PAGE_NAMES) }
    }
}
