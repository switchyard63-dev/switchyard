package switchyard.ide

import switchyard.core.Json
import switchyard.core.list
import switchyard.core.obj
import java.io.File
import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import java.time.Duration

/**
 * Public model specs (context window, price, capabilities) from the open models.dev catalogue.
 * Fetched on demand, trimmed to the few providers that matter here and cached for a day, so the tab still works offline.
 */
object ModelCatalog {
    private const val URL = "https://models.dev/api.json"
    private const val MAX_AGE_MS = 24L * 60 * 60 * 1000
    /** The first listing of a model wins when the UI matches by name, so the makers come before resellers. */
    private val providers = listOf("anthropic", "openai", "google", "xai", "deepseek", "mistral", "github-copilot")

    private val cacheFile get() = File(System.getProperty("user.home"), ".switchyard/models-cache.json")

    private const val ARENA_BASE = "https://datasets-server.huggingface.co/filter?dataset=lmarena-ai/leaderboard-dataset&config=text_style_control&split=latest"
    private val arenaBoards = listOf("overall", "coding")
    private val arenaCacheFile get() = File(System.getProperty("user.home"), ".switchyard/arena-cache.json")

    /** Models plus Arena rankings. A failure of either leaves the other intact. */
    fun load(refresh: Boolean): Map<String, Any?> {
        val out = LinkedHashMap(loadModels(refresh))
        out["arena"] = loadArena(refresh)
        return out
    }

    /**
     * Human-preference rankings from the public Arena (LMArena) leaderboard dataset on Hugging Face (CC BY 4.0).
     * Returns {fetchedAt, date, boards: {overall: [{name, org, rating, rank, votes}], coding: [...]}, error?}.
     */
    @Synchronized
    private fun loadArena(refresh: Boolean): Map<String, Any?> {
        val cached = runCatching { Json.parseObjectOrNull(arenaCacheFile.readText()) }.getOrNull()
        val fresh = cached != null && System.currentTimeMillis() - ((cached["fetchedAt"] as? Number)?.toLong() ?: 0) < MAX_AGE_MS
        if (cached != null && fresh && !refresh) return cached
        return try {
            val boards = linkedMapOf<String, Any?>()
            var date = ""
            val problems = mutableListOf<String>()
            for (b in arenaBoards) {
                val rows = mutableListOf<Map<String, Any?>>()
                var offset = 0
                try {
                    while (offset < 600) {
                        val body = try {
                            download("$ARENA_BASE&where=" + java.net.URLEncoder.encode("\"category\"='$b'", "UTF-8") + "&offset=$offset&length=100")
                        } catch (e: HttpStatusException) {
                            if (offset > 0 && e.code == 422) break // asked past the last row: the list simply ended
                            throw e
                        }
                        val page = parseArenaPage(body)
                        rows += page.first
                        if (page.second.isNotEmpty()) date = page.second
                        if (page.first.size < 100) break
                        offset += 100
                    }
                } catch (e: Exception) { problems += "$b: ${e.message}" }
                if (rows.isNotEmpty()) boards[b] = rows
            }
            if (boards.isEmpty()) throw IllegalStateException("no rankings in the response" + problems.joinToString(prefix = " (", postfix = ")"))
            val res = linkedMapOf<String, Any?>("fetchedAt" to System.currentTimeMillis(), "date" to date, "boards" to boards)
            runCatching { arenaCacheFile.also { it.parentFile.mkdirs() }.writeText(Json.write(res)) }
            res
        } catch (e: Exception) {
            val why = "Could not load Arena rankings: ${e.message ?: e.javaClass.simpleName}"
            if (cached != null) cached + ("error" to why) else linkedMapOf("fetchedAt" to 0L, "date" to "", "boards" to emptyMap<String, Any?>(), "error" to why)
        }
    }

    /** One page of the datasets-server response -> (rows, publish date). */
    internal fun parseArenaPage(text: String): Pair<List<Map<String, Any?>>, String> {
        val root = Json.parseObjectOrNull(text) ?: throw IllegalStateException("unexpected response")
        var date = ""
        val out = root.list("rows").mapNotNull { r ->
            val row = (r as? Map<String, Any?>)?.obj("row") ?: return@mapNotNull null
            val name = row["model_name"] as? String ?: return@mapNotNull null
            (row["leaderboard_publish_date"] as? String)?.let { if (it > date) date = it }
            linkedMapOf<String, Any?>("name" to name, "org" to (row["organization"] as? String ?: ""),
                "rating" to (row["rating"] as? Number ?: 0), "rank" to (row["rank"] as? Number ?: 0), "votes" to (row["vote_count"] as? Number ?: 0))
        }
        return out to date
    }

    @Synchronized
    private fun loadModels(refresh: Boolean): Map<String, Any?> {
        val cached = readCache()
        val fresh = cached != null && System.currentTimeMillis() - ((cached["fetchedAt"] as? Number)?.toLong() ?: 0) < MAX_AGE_MS
        if (cached != null && fresh && !refresh) return cached + ("stale" to false)
        return try {
            val models = parse(download())
            val out = linkedMapOf<String, Any?>("fetchedAt" to System.currentTimeMillis(), "models" to models)
            runCatching { cacheFile.also { it.parentFile.mkdirs() }.writeText(Json.write(out)) }
            out + ("stale" to false)
        } catch (e: Exception) {
            val why = "Could not reach models.dev: ${e.message ?: e.javaClass.simpleName}"
            if (cached != null) cached + ("stale" to true) + ("error" to why)
            else linkedMapOf("fetchedAt" to 0L, "models" to emptyList<Any?>(), "stale" to true, "error" to why)
        }
    }

    private fun readCache(): Map<String, Any?>? = runCatching { Json.parseObjectOrNull(cacheFile.readText()) }.getOrNull()

    private class HttpStatusException(val code: Int, detail: String) : RuntimeException("HTTP $code" + if (detail.isNotBlank()) ": $detail" else "")

    private fun download(url: String = URL): String {
        val client = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(8)).followRedirects(HttpClient.Redirect.NORMAL).build()
        val req = HttpRequest.newBuilder(URI.create(url)).timeout(Duration.ofSeconds(25)).header("Accept", "application/json").build()
        val res = client.send(req, HttpResponse.BodyHandlers.ofString())
        if (res.statusCode() != 200) throw HttpStatusException(res.statusCode(), res.body().take(200))
        return res.body()
    }

    /** Flattens `{provider: {models: {id: {...}}}}` into one small list of plain maps. Fields the catalogue lacks are left out. */
    internal fun parse(text: String): List<Map<String, Any?>> {
        val root = Json.parseObjectOrNull(text) ?: throw IllegalStateException("unexpected response")
        val out = mutableListOf<Map<String, Any?>>()
        for (pid in providers) {
            val prov = root.obj(pid) ?: continue
            val models = prov.obj("models") ?: continue
            for ((id, raw) in models) {
                val m = raw as? Map<String, Any?> ?: continue
                val e = linkedMapOf<String, Any?>("provider" to pid, "id" to id, "name" to (m["name"] as? String ?: id))
                m.obj("limit")?.let { l -> (l["context"] as? Number)?.let { e["context"] = it }; (l["output"] as? Number)?.let { e["output"] = it } }
                m.obj("cost")?.let { c -> (c["input"] as? Number)?.let { e["costIn"] = it }; (c["output"] as? Number)?.let { e["costOut"] = it } }
                (m["reasoning"] as? Boolean)?.let { e["reasoning"] = it }
                (m["tool_call"] as? Boolean)?.let { e["tools"] = it }
                (m["attachment"] as? Boolean)?.let { e["attachments"] = it }
                (m["release_date"] as? String)?.let { e["released"] = it }
                out += e
            }
        }
        return out
    }
}
