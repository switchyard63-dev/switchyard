package switchyard.ide

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import com.intellij.openapi.application.EDT
import com.intellij.diff.DiffContentFactory
import com.intellij.diff.DiffContext
import com.intellij.diff.DiffExtension
import com.intellij.diff.DiffManager
import com.intellij.diff.FrameDiffTool
import com.intellij.diff.requests.DiffRequest
import com.intellij.diff.requests.SimpleDiffRequest
import com.intellij.diff.tools.util.side.TwosideTextDiffViewer
import com.intellij.openapi.editor.Editor
import com.intellij.openapi.editor.EditorCustomElementRenderer
import com.intellij.openapi.editor.Inlay
import com.intellij.openapi.editor.InlayProperties
import com.intellij.openapi.editor.event.EditorMouseEvent
import com.intellij.openapi.editor.event.EditorMouseEventArea
import com.intellij.openapi.editor.event.EditorMouseListener
import com.intellij.openapi.fileTypes.FileTypeManager
import com.intellij.openapi.project.Project
import com.intellij.openapi.ui.Messages
import com.intellij.openapi.util.Disposer
import com.intellij.openapi.util.Key
import com.intellij.openapi.vfs.LocalFileSystem
import com.intellij.ui.JBColor
import java.awt.Font
import java.awt.Rectangle
import java.awt.geom.Rectangle2D
import java.io.File

/** Tells the diff extension which Task, Repo and file a diff window belongs to. */
data class ReviewContext(val taskId: String, val repoId: String, val filePath: String)

object ReviewKeys {
    val CONTEXT: Key<ReviewContext> = Key.create("switchyard.review.context")
}

/** Opens the IDE's own diff viewer: base branch on the left, the Task's worktree file on the right (editable). */
class DiffReview(private val project: Project) {
    private val app get() = SwitchyardApp.get()

    /** The git read runs off the UI thread; the diff window and the editor model need the UI thread (EDT). */
    suspend fun open(taskId: String, repoId: String, filePath: String) {
        val task = app.registry().task(taskId) ?: return
        val wt = task.worktree(repoId) ?: return
        val base = withContext(Dispatchers.IO) { app.worktrees.fileAtBase(wt.worktreePath, wt.baseBranch, filePath) } ?: ""
        withContext(Dispatchers.EDT) { show(task, repoId, wt, base, filePath, taskId) }
    }

    private fun show(task: switchyard.core.SwitchTask, repoId: String, wt: switchyard.core.RepoWorktree, base: String, filePath: String, taskId: String) {
        val fileType = FileTypeManager.getInstance().getFileTypeByFileName(filePath)
        val factory = DiffContentFactory.getInstance()
        val left = factory.create(project, base, fileType)
        val vf = LocalFileSystem.getInstance().refreshAndFindFileByIoFile(File(wt.worktreePath, filePath))
        val right = if (vf != null) factory.create(project, vf) else factory.create(project, "", fileType)
        val request = SimpleDiffRequest("$filePath  (${task.branch})", left, right, "Base (${wt.baseBranch})", "Task branch")
        request.putUserData(ReviewKeys.CONTEXT, ReviewContext(taskId, repoId, filePath))
        DiffManager.getInstance().showDiff(project, request)
    }
}

/**
 * Adds inline review comments to our diffs only. Click a line number on the right-hand side to write a comment for the agent.
 * Comments stay unsent until the user clicks "Send to agent" in the Switchyard window. Works in the side-by-side viewer.
 */
class ReviewDiffExtension : DiffExtension() {
    override fun onViewerCreated(viewer: FrameDiffTool.DiffViewer, context: DiffContext, request: DiffRequest) {
        val ctx = request.getUserData(ReviewKeys.CONTEXT) ?: return
        if (viewer !is TwosideTextDiffViewer) return
        val project = context.project ?: return
        val app = SwitchyardApp.get()
        val editor = viewer.editor2
        val inlays = ArrayList<Inlay<*>>()

        fun redraw() {
            inlays.forEach { Disposer.dispose(it) }
            inlays.clear()
            val doc = editor.document
            for (c in app.review.forFile(ctx.taskId, ctx.repoId, ctx.filePath)) {
                val line = (c.line - 1).coerceIn(0, maxOf(0, doc.lineCount - 1))
                val offset = doc.getLineEndOffset(line)
                val inlay = editor.inlayModel.addBlockElement(
                    offset,
                    InlayProperties().relatesToPrecedingText(true).showAbove(false).priority(0),
                    CommentRenderer(c.text, c.sent),
                )
                if (inlay != null) inlays.add(inlay)
            }
        }

        val listener = object : EditorMouseListener {
            override fun mouseClicked(event: EditorMouseEvent) {
                if (event.area != EditorMouseEventArea.LINE_NUMBERS_AREA) return
                val line = editor.xyToLogicalPosition(event.mouseEvent.point).line
                val text = Messages.showMultilineInputDialog(
                    project, "Comment for the agent (not sent until you click Send to agent)", "Comment on line ${line + 1}", "", null, null,
                ) ?: return
                if (text.isBlank()) return
                app.review.add(ctx.taskId, ctx.repoId, ctx.filePath, line + 1, text)
                app.fireCommentsChanged()
            }
        }
        editor.addEditorMouseListener(listener, viewer)
        val remove = app.addCommentListener { com.intellij.openapi.application.ApplicationManager.getApplication().invokeLater(::redraw) }
        Disposer.register(viewer) { remove() }
        redraw()
    }
}

private class CommentRenderer(private val text: String, private val sent: Boolean) : EditorCustomElementRenderer {
    private val shown get() = (if (sent) "Sent: " else "Comment: ") + text.replace(Regex("\\s+"), " ")

    override fun calcWidthInPixels(inlay: Inlay<*>): Int = 40 // block elements fill the line, so only the height matters

    override fun calcHeightInPixels(inlay: Inlay<*>): Int = inlay.editor.lineHeight + 6

    override fun paint(inlay: Inlay<*>, g: java.awt.Graphics2D, targetRegion: Rectangle2D, textAttributes: com.intellij.openapi.editor.markup.TextAttributes) {
        val r = Rectangle(targetRegion.x.toInt() + 8, targetRegion.y.toInt() + 2, (inlay.editor as Editor).contentComponent.width - 24, targetRegion.height.toInt() - 4)
        g.color = if (sent) JBColor(0xE8F0E8, 0x2A3A2A) else JBColor(0xE8EEFB, 0x26324A)
        g.fillRoundRect(r.x, r.y, r.width, r.height, 8, 8)
        g.color = JBColor(0x1F2937, 0xD6DEEB)
        g.font = inlay.editor.colorsScheme.getFont(com.intellij.openapi.editor.colors.EditorFontType.PLAIN).deriveFont(Font.PLAIN)
        val fm = g.fontMetrics
        g.drawString(shown, r.x + 10, r.y + (r.height + fm.ascent - fm.descent) / 2)
    }
}
