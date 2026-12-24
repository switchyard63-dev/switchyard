package switchyard.ide

import com.intellij.openapi.Disposable
import com.intellij.openapi.application.ApplicationManager
import com.intellij.openapi.components.Service
import com.intellij.openapi.diagnostic.logger
import com.intellij.util.concurrency.AppExecutorUtil
import switchyard.core.Registry
import switchyard.core.RegistryStore
import switchyard.core.RepoLive
import switchyard.core.RepoWorktree
import switchyard.core.SwitchTask
import switchyard.core.TaskStatus
import switchyard.git.WorktreeService
import switchyard.review.ReviewStore
import switchyard.status.EventInbox
import switchyard.status.HookInstaller
import switchyard.status.StatusSource
import switchyard.status.StatusTracker
import switchyard.status.TaskMatcher
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.TimeUnit

/**
 * Application-wide state shared by every IDE window: the registry, live status, unsent review comments.
 * The registry lives in ~/.switchyard/registry.json so WebStorm and Rider see the same Workspaces and Tasks.
 */
@Service(Service.Level.APP)
class SwitchyardApp : Disposable {
    private val log = logger<SwitchyardApp>()

    val worktrees = WorktreeService()
    val repoSetup = switchyard.git.RepoSetup()
    val review = ReviewStore()
    val tracker = StatusTracker()
    val chat = ChatService(this)
    val usage = switchyard.core.UsageStore(HookInstaller.defaultSwitchyardHome().resolve("usage.json").toFile())

    private val switchyardHome = HookInstaller.defaultSwitchyardHome()
    private val store = RegistryStore(switchyardHome.resolve("registry.json"))
    private val inbox = EventInbox(switchyardHome.resolve("events"))

    @Volatile
    private var registry: Registry = store.load()
    private var registryStamp = store.lastModified()

    private val live = ConcurrentHashMap<String, RepoLive>()
    private val fingerprints = ConcurrentHashMap<String, String>()
    private val listeners = CopyOnWriteArrayList<() -> Unit>()
    private val commentListeners = CopyOnWriteArrayList<() -> Unit>()

    private val hookTick: ScheduledFuture<*>
    private val gitTick: ScheduledFuture<*>

    init {
        val pool = AppExecutorUtil.getAppScheduledExecutorService()
        hookTick = pool.scheduleWithFixedDelay({ safely { drainHooks() } }, 1, 1, TimeUnit.SECONDS)
        gitTick = pool.scheduleWithFixedDelay({ safely { refreshLive() } }, 2, 5, TimeUnit.SECONDS)
    }

    fun registry(): Registry = registry

    /** Applies [change] to the registry, saves it atomically and tells the UI. */
    @Synchronized
    fun update(change: (Registry) -> Registry) {
        registry = change(registry)
        store.save(registry)
        registryStamp = store.lastModified()
        fireChanged()
    }

    @Synchronized
    fun replaceTask(task: SwitchTask) = update { r -> r.copy(tasks = r.tasks.map { if (it.id == task.id) task else it }) }

    fun statusOf(task: SwitchTask): TaskStatus = tracker.statusOf(task)
    fun sourceOf(task: SwitchTask): StatusSource = tracker.source(task.id)
    fun liveOf(task: SwitchTask, wt: RepoWorktree): RepoLive = live[key(task.id, wt.repoId)] ?: RepoLive(null)

    fun hookInstaller(): HookInstaller = HookInstaller(HookInstaller.defaultCopilotHome(), switchyardHome)

    fun addChangeListener(l: () -> Unit): () -> Unit {
        listeners.add(l)
        return { listeners.remove(l) }
    }

    fun addCommentListener(l: () -> Unit): () -> Unit {
        commentListeners.add(l)
        return { commentListeners.remove(l) }
    }

    fun fireChanged() = listeners.forEach { runCatching(it) }
    fun fireCommentsChanged() {
        commentListeners.forEach { runCatching(it) }
        fireChanged()
    }

    private fun key(taskId: String, repoId: String) = "$taskId/$repoId"

    private fun drainHooks() {
        val events = inbox.drain()
        if (events.isEmpty()) return
        var changed = false
        for (e in events) {
            val task = TaskMatcher.match(registry.tasks, e) ?: continue
            val sessionId = tracker.hookEvent(task.id, e)
            if (sessionId != null && sessionId != task.agentSessionId) replaceTask(task.copy(agentSessionId = sessionId))
            changed = true
        }
        if (changed) fireChanged()
    }

    /** Refreshes git numbers for every unfinished Task and feeds the polling fallback when the worktree changed. */
    private fun refreshLive() {
        // Pick up registry edits made by another IDE window.
        val stamp = store.lastModified()
        if (stamp != registryStamp) {
            registryStamp = stamp
            registry = store.load()
            fireChanged()
        }
        var changed = false
        for (task in registry.tasks) {
            if (task.status == TaskStatus.DONE) continue
            for (wt in task.worktrees) {
                if (wt.merged) continue
                val k = key(task.id, wt.repoId)
                val next = try {
                    RepoLive(worktrees.status(wt.worktreePath, wt.baseBranch))
                } catch (e: Exception) {
                    RepoLive(null, e.message ?: "git failed")
                }
                if (next != live[k]) {
                    live[k] = next
                    changed = true
                }
                val fp = worktrees.fingerprint(wt.worktreePath)
                val old = fingerprints.put(k, fp)
                if (old != null && old != fp) tracker.activity(task.id)
            }
        }
        // Statuses may also change with time alone (Working -> Idle), so refresh the UI every round.
        if (changed || registry.tasks.isNotEmpty()) fireChanged()
    }

    private fun safely(block: () -> Unit) {
        try {
            block()
        } catch (t: Throwable) {
            if (t is com.intellij.openapi.progress.ProcessCanceledException) throw t
            log.warn("Switchyard background task failed", t)
        }
    }

    override fun dispose() {
        chat.stopAll()
        hookTick.cancel(false)
        gitTick.cancel(false)
    }

    companion object {
        fun get(): SwitchyardApp = ApplicationManager.getApplication().getService(SwitchyardApp::class.java)
    }
}
