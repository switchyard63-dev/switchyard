package switchyard.core

import java.nio.file.Files
import java.nio.file.Path
import java.nio.file.StandardCopyOption
import java.nio.file.StandardOpenOption

/** Converts a [Registry] to and from JSON. Reading is tolerant: unknown fields are ignored, missing ones default. */
object RegistryCodec {
    fun toJson(registry: Registry): String = Json.write(toMap(registry), pretty = true)

    fun fromJson(text: String): Registry {
        val root = Json.parseObjectOrNull(text) ?: return Registry()
        return Registry(
            version = root.int("version", Registry.CURRENT_VERSION),
            workspaces = root.list("workspaces").mapNotNull { (it as? Map<*, *>)?.let(::workspaceFrom) },
            tasks = root.list("tasks").mapNotNull { (it as? Map<*, *>)?.let(::taskFrom) },
        )
    }

    private fun toMap(r: Registry): Map<String, Any?> = linkedMapOf(
        "version" to r.version,
        "workspaces" to r.workspaces.map { w ->
            linkedMapOf(
                "id" to w.id,
                "name" to w.name,
                "repos" to w.repos.map { linkedMapOf("id" to it.id, "name" to it.name, "path" to it.path, "defaultBranch" to it.defaultBranch, "instructions" to it.instructions, "runCommand" to it.runCommand, "setupCommand" to it.setupCommand, "runUrl" to it.runUrl) },
            )
        },
        "tasks" to r.tasks.map { t ->
            linkedMapOf(
                "id" to t.id,
                "workspaceId" to t.workspaceId,
                "ticket" to t.ticket,
                "title" to t.title,
                "slug" to t.slug,
                "branch" to t.branch,
                "primaryRepoId" to t.primaryRepoId,
                "status" to t.status.name,
                "createdAt" to t.createdAt,
                "doneAt" to t.doneAt,
                "portOffset" to t.portOffset,
                "agentSessionId" to t.agentSessionId,
                "mergeOrder" to t.mergeOrder,
                "agent" to t.agent,
                "readOnlyRepoIds" to t.readOnlyRepoIds,
                "readOnlyCheckouts" to t.readOnlyCheckouts.map { linkedMapOf("repoId" to it.repoId, "repoPath" to it.repoPath, "path" to it.path, "branch" to it.branch) },
                "ideDatabase" to t.ideDatabase,
                "databaseHint" to t.databaseHint,
                "designDir" to t.designDir,
                "worktrees" to t.worktrees.map {
                    linkedMapOf("repoId" to it.repoId, "worktreePath" to it.worktreePath, "baseBranch" to it.baseBranch, "merged" to it.merged, "pushed" to it.pushed, "mrUrl" to it.mrUrl, "setupDone" to it.setupDone)
                },
            )
        },
    )

    @Suppress("UNCHECKED_CAST")
    private fun workspaceFrom(raw: Map<*, *>): Workspace? {
        val m = raw as Map<String, Any?>
        val id = m.str("id") ?: return null
        return Workspace(
            id = id,
            name = m.str("name") ?: id,
            repos = m.list("repos").mapNotNull { r ->
                val rm = r as? Map<String, Any?> ?: return@mapNotNull null
                val rid = rm.str("id") ?: return@mapNotNull null
                val path = rm.str("path") ?: return@mapNotNull null
                Repo(rid, rm.str("name") ?: rid, path, rm.str("defaultBranch") ?: "main", rm.str("instructions") ?: "", rm.str("runCommand") ?: "", rm.str("runUrl") ?: "", rm.str("setupCommand") ?: "")
            },
        )
    }

    @Suppress("UNCHECKED_CAST")
    private fun taskFrom(raw: Map<*, *>): SwitchTask? {
        val m = raw as Map<String, Any?>
        val id = m.str("id") ?: return null
        val slug = m.str("slug") ?: return null
        return SwitchTask(
            id = id,
            workspaceId = m.str("workspaceId") ?: "",
            ticket = m.str("ticket") ?: slug,
            title = m.str("title") ?: "",
            slug = slug,
            branch = m.str("branch") ?: Naming.branchName(slug),
            primaryRepoId = m.str("primaryRepoId") ?: "",
            worktrees = m.list("worktrees").mapNotNull { w ->
                val wm = w as? Map<String, Any?> ?: return@mapNotNull null
                val repoId = wm.str("repoId") ?: return@mapNotNull null
                val path = wm.str("worktreePath") ?: return@mapNotNull null
                RepoWorktree(repoId, path, wm.str("baseBranch") ?: "main", wm.bool("merged"), wm.bool("pushed"), wm.str("mrUrl") ?: "", wm.bool("setupDone"))
            },
            status = TaskStatus.parse(m.str("status")),
            createdAt = m.long("createdAt"),
            doneAt = m.long("doneAt"),
            portOffset = m.int("portOffset"),
            agentSessionId = m.str("agentSessionId"),
            mergeOrder = m.list("mergeOrder").mapNotNull { it as? String },
            agent = Agents.normalize(m.str("agent")),
            readOnlyRepoIds = m.list("readOnlyRepoIds").mapNotNull { it as? String },
            readOnlyCheckouts = m.list("readOnlyCheckouts").mapNotNull { c ->
                val cm = c as? Map<String, Any?> ?: return@mapNotNull null
                ReadOnlyCheckout(cm.str("repoId") ?: return@mapNotNull null, cm.str("repoPath") ?: return@mapNotNull null, cm.str("path") ?: return@mapNotNull null, cm.str("branch") ?: "")
            },
            ideDatabase = m.bool("ideDatabase"),
            databaseHint = m.str("databaseHint") ?: "",
            designDir = m.str("designDir") ?: "",
        )
    }
}

/** Reads and writes the registry file. Writes are atomic (temp file, then move) so a crash cannot truncate it. */
class RegistryStore(val file: Path) {
    fun load(): Registry {
        if (!Files.isRegularFile(file)) return Registry()
        return try {
            RegistryCodec.fromJson(Files.readString(file))
        } catch (e: java.io.IOException) {
            Registry()
        }
    }

    @Synchronized
    fun save(registry: Registry) {
        Files.createDirectories(file.parent)
        val tmp = file.resolveSibling(file.fileName.toString() + ".tmp")
        Files.writeString(tmp, RegistryCodec.toJson(registry), StandardOpenOption.CREATE, StandardOpenOption.TRUNCATE_EXISTING, StandardOpenOption.WRITE)
        try {
            Files.move(tmp, file, StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE)
        } catch (e: java.nio.file.AtomicMoveNotSupportedException) {
            Files.move(tmp, file, StandardCopyOption.REPLACE_EXISTING)
        }
    }

    fun lastModified(): Long = try {
        Files.getLastModifiedTime(file).toMillis()
    } catch (e: java.io.IOException) {
        0L
    }
}
