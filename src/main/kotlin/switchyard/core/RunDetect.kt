package switchyard.core

import java.io.File

/** A guess at how to run a project: the command, the address it usually serves on, and where the guess came from. */
data class RunGuess(val command: String, val url: String, val source: String)

/**
 * Looks at a folder's own files (package.json, launchSettings.json, build files) and suggests a run command and address.
 * Only a starting point for the Run tab: the user can edit it before saving.
 */
object RunDetect {
    /** The Repo's own folder first, then its subfolders (a web app often sits next to an API in one Repo). */
    fun detect(dir: File): RunGuess? = detectHere(dir) ?: sub(dir)

    private fun sub(dir: File): RunGuess? {
        var found: RunGuess? = null
        RunPlanner.firstDir(dir) { d -> d != dir && detectHere(d)?.also { found = it } != null }
        return found
    }

    private fun detectHere(dir: File): RunGuess? =
        node(dir) ?: dotnet(dir) ?: jvm(dir) ?: python(dir) ?: go(dir) ?: rust(dir) ?: ruby(dir) ?: php(dir) ?: elixir(dir) ?: deno(dir) ?: hugo(dir)
            ?: docker(dir) ?: make(dir) ?: staticSite(dir)

    private fun text(f: File): String = runCatching { f.takeIf { it.isFile }?.readText().orEmpty() }.getOrDefault("")
    private fun url(port: Int?) = port?.let { "http://localhost:$it" } ?: ""
    /** A port written as ":8080" in the entry file, the way Go and Rust servers usually state it. */
    private fun portIn(vararg files: File): Int? = files.firstNotNullOfOrNull { f -> Regex("""[":](\d{4,5})["\s;,)]""").find(text(f))?.groupValues?.get(1)?.toIntOrNull()?.takeIf { it in 1024..65535 } }

    private fun node(dir: File): RunGuess? {
        val pkgFile = File(dir, "package.json")
        val pkg = pkgFile.takeIf { it.isFile }?.let { runCatching { Json.parseObjectOrNull(it.readText()) }.getOrNull() }
        val angularJson = File(dir, "angular.json").takeIf { it.isFile }
        if (pkg == null && angularJson == null) return null
        val scripts = pkg?.obj("scripts")
        val deps = (pkg?.obj("dependencies")?.keys.orEmpty() + pkg?.obj("devDependencies")?.keys.orEmpty())
        val pm = when { File(dir, "pnpm-lock.yaml").isFile -> "pnpm"; File(dir, "yarn.lock").isFile -> "yarn"; else -> "npm" }
        val name = listOf("start", "dev", "serve").firstOrNull { scripts?.str(it)?.isNotBlank() == true }
        val body = name?.let { scripts?.str(it) }.orEmpty()
        val isAngular = angularJson != null || "@angular/cli" in deps || body.contains("ng serve")

        // Angular without a start/dev/serve script: ng serve itself. (With one, the script is used: it carries the project's own options.)
        if (name == null && angularJson != null) {
            val port = angularPort(angularJson) ?: 4200
            return RunGuess("npx ng serve", "http://localhost:$port", "angular.json")
        }
        if (name == null) return null

        val port = Regex("""--port[= ](\d{2,5})|-p[= ](\d{2,5})""").find(body)?.groupValues?.drop(1)?.firstOrNull { it.isNotEmpty() }?.toIntOrNull()
            ?: if (isAngular) angularJson?.let { angularPort(it) } ?: 4200 else when {
                "vite" in deps || body.contains("vite") -> 5173
                "next" in deps || "nuxt" in deps || "react-scripts" in deps || "@remix-run/dev" in deps -> 3000
                "webpack-dev-server" in deps -> 8080
                "express" in deps || "fastify" in deps || "koa" in deps || "@nestjs/core" in deps -> 3000
                else -> null
            }
        val command = when {
            name == "start" -> "$pm start"
            pm == "yarn" -> "yarn $name"
            else -> "$pm run $name"
        }
        return RunGuess(command, port?.let { "http://localhost:$it" } ?: "", "package.json")
    }

    /** The port angular.json sets for `ng serve`, if any. */
    private fun angularPort(angularJson: File): Int? = runCatching {
        Regex(""""serve"\s*:\s*\{[\s\S]*?"port"\s*:\s*(\d{2,5})""").find(angularJson.readText())?.groupValues?.get(1)?.toIntOrNull()
    }.getOrNull()

    private fun dotnet(dir: File): RunGuess? {
        val projects = dir.walkTopDown().maxDepth(3).filter { it.isFile && it.extension == "csproj" && !it.path.contains("${File.separator}bin${File.separator}") && !it.path.contains("${File.separator}obj${File.separator}") }.toList()
        if (projects.isEmpty()) return null
        val web = projects.firstOrNull { runCatching { it.readText().contains("Microsoft.NET.Sdk.Web") }.getOrDefault(false) }
        val exe = web ?: projects.firstOrNull { runCatching { Regex("<OutputType>\\s*Exe\\s*</OutputType>", RegexOption.IGNORE_CASE).containsMatchIn(it.readText()) }.getOrDefault(false) } ?: return null
        val rel = exe.relativeTo(dir).path.replace('\\', '/')
        val command = if (projects.size == 1 && exe.parentFile == dir) "dotnet run" else "dotnet run --project $rel"
        val url = File(exe.parentFile, "Properties/launchSettings.json").takeIf { it.isFile }
            ?.let { runCatching { Json.parseObjectOrNull(it.readText()) }.getOrNull() }
            ?.obj("profiles")?.values?.mapNotNull { it as? Map<String, Any?> }
            ?.firstOrNull { it.str("commandName") == "Project" && it.str("applicationUrl") != null }
            ?.str("applicationUrl")?.split(';')?.map { it.trim() }?.let { urls -> urls.firstOrNull { it.startsWith("http://") } ?: urls.firstOrNull() }
            ?: ""
        return RunGuess(command, url, if (url.isNotEmpty()) "launchSettings.json" else "the .csproj")
    }

    private fun jvm(dir: File): RunGuess? {
        val gradle = listOf("build.gradle", "build.gradle.kts").map { File(dir, it) }.firstOrNull { it.isFile }
        if (File(dir, "gradlew").isFile && gradle != null) {
            val t = text(gradle)
            return when {
                t.contains("spring-boot") || t.contains("springframework.boot") -> RunGuess("./gradlew bootRun", "http://localhost:8080", "build.gradle")
                Regex("""id\(?\s*["']application["']""").containsMatchIn(t) || t.contains("mainClass") -> RunGuess("./gradlew run", "", "build.gradle")
                else -> null
            }
        }
        if (File(dir, "mvnw").isFile && File(dir, "pom.xml").isFile && text(File(dir, "pom.xml")).contains("spring-boot")) return RunGuess("./mvnw spring-boot:run", "http://localhost:8080", "pom.xml")
        return null
    }

    private fun python(dir: File): RunGuess? {
        if (File(dir, "manage.py").isFile) return RunGuess("python manage.py runserver", "http://localhost:8000", "manage.py")
        val deps = (text(File(dir, "requirements.txt")) + text(File(dir, "pyproject.toml")) + text(File(dir, "Pipfile"))).lowercase()
        val entry = listOf("main", "app", "wsgi", "server", "api").firstOrNull { File(dir, "$it.py").isFile }
        return when {
            entry != null && (deps.contains("fastapi") || deps.contains("uvicorn") || deps.contains("starlette")) -> RunGuess("uvicorn $entry:app --reload", "http://localhost:8000", "$entry.py")
            entry != null && deps.contains("flask") -> RunGuess(if (entry == "app" || entry == "wsgi") "flask run" else "flask --app $entry run", "http://localhost:5000", "$entry.py")
            entry == "main" || entry == "app" -> RunGuess("python $entry.py", "", "$entry.py")
            else -> null
        }
    }

    private fun go(dir: File): RunGuess? = File(dir, "go.mod").takeIf { it.isFile }?.let { RunGuess("go run .", url(portIn(File(dir, "main.go"))), "go.mod") }

    private fun rust(dir: File): RunGuess? = File(dir, "Cargo.toml").takeIf { it.isFile }?.let { RunGuess("cargo run", url(portIn(File(dir, "src/main.rs"))), "Cargo.toml") }

    private fun ruby(dir: File): RunGuess? =
        if (File(dir, "Gemfile").isFile && File(dir, "bin/rails").isFile) RunGuess("bin/rails server", "http://localhost:3000", "Gemfile")
        else if (File(dir, "Gemfile").isFile && File(dir, "config.ru").isFile) RunGuess("bundle exec rackup", "http://localhost:9292", "config.ru") else null

    private fun php(dir: File): RunGuess? = when {
        File(dir, "artisan").isFile -> RunGuess("php artisan serve", "http://localhost:8000", "artisan")
        File(dir, "composer.json").isFile && File(dir, "public/index.php").isFile -> RunGuess("php -S localhost:8000 -t public", "http://localhost:8000", "composer.json")
        else -> null
    }

    private fun elixir(dir: File): RunGuess? =
        if (text(File(dir, "mix.exs")).contains(":phoenix")) RunGuess("mix phx.server", "http://localhost:4000", "mix.exs") else null

    private fun deno(dir: File): RunGuess? {
        val f = listOf("deno.json", "deno.jsonc").map { File(dir, it) }.firstOrNull { it.isFile } ?: return null
        val task = listOf("start", "dev", "serve").firstOrNull { Regex("\"$it\"\\s*:").containsMatchIn(text(f)) } ?: return null
        return RunGuess("deno task $task", "", f.name)
    }

    private fun hugo(dir: File): RunGuess? =
        if (listOf("hugo.toml", "hugo.yaml", "hugo.json").any { File(dir, it).isFile } || (File(dir, "config.toml").isFile && File(dir, "content").isDirectory)) RunGuess("hugo server", "http://localhost:1313", "hugo config") else null

    /** A compose file starts everything the project needs; the first published port is the address. */
    private fun docker(dir: File): RunGuess? {
        val f = listOf("compose.yaml", "compose.yml", "docker-compose.yml", "docker-compose.yaml").map { File(dir, it) }.firstOrNull { it.isFile } ?: return null
        val port = Regex("""-\s*["']?(\d{2,5}):\d{2,5}""").find(text(f))?.groupValues?.get(1)?.toIntOrNull()
        return RunGuess("docker compose up", url(port), f.name)
    }

    private fun make(dir: File): RunGuess? {
        val t = text(File(dir, "Makefile")).takeIf { it.isNotEmpty() } ?: return null
        val target = listOf("run", "dev", "serve", "start").firstOrNull { Regex("(?m)^$it\\s*:").containsMatchIn(t) } ?: return null
        return RunGuess("make $target", "", "Makefile")
    }

    /** Plain HTML with no tooling: any static file server will do. */
    private fun staticSite(dir: File): RunGuess? =
        if (File(dir, "index.html").isFile) RunGuess("python -m http.server 8000", "http://localhost:8000", "index.html") else null
}
