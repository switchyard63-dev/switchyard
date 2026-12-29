import org.jetbrains.intellij.platform.gradle.IntelliJPlatformType

plugins {
    id("org.jetbrains.kotlin.jvm")
    id("org.jetbrains.intellij.platform")
}

kotlin { jvmToolchain(21) }

dependencies {
    // Kotlin stdlib comes from the IDE at runtime; tests need it on their own classpath.
    testImplementation(kotlin("stdlib"))

    intellijPlatform {
        // Compile against WebStorm 2026.2.3 (what you run). The plugin declares 2026.1 (261) as its minimum.
        webstorm("2026.2.3")
        // Reworked Terminal (experimental API, see ADR 0003) and the bundled JCEF module (ADR 0001).
        bundledPlugin("org.jetbrains.plugins.terminal")
        bundledPlugin("com.intellij.modules.jcef")
        pluginVerifier()
        zipSigner()
    }
}

intellijPlatform {
    pluginConfiguration {
        changeNotes = """
            <b>0.5.0</b>
            <ul>
              <li><b>Repos tab:</b> switch each repo between Edit, Read only and Skip, restart the agent, or mark a task done without merging.</li>
              <li><b>Tasks:</b> a new task can reuse a local branch that was deleted on origin, and Run reuses the main checkout's node_modules instead of reinstalling.</li>
            </ul>
            <b>0.4.0</b>
            <ul>
              <li><b>Repos:</b> new tasks start from the remote's default branch, a base branch can be changed, and a read-only repo can be read from a chosen branch.</li>
              <li><b>Reliability:</b> tasks no longer mix, failed messages and saves are reported, and there is a Retry when the IDE cannot be reached.</li>
              <li><b>Accessibility:</b> everything works by keyboard, controls are named for screen readers, and text contrast is better.</li>
              <li><b>Privacy:</b> links in replies no longer load site icons from Google.</li>
              <li><b>Pages:</b> back and forward work, pages update when something happens, and charts can be shown as tables.</li>
            </ul>
            <b>0.3.0</b>
            <ul>
              <li><b>Themes:</b> Spectrum Neon (new default) and Classic, picked in Settings.</li>
              <li><b>Add repository:</b> pick a folder with no git and Switchyard can create it, make the first commit for an empty repo, or start a new project. Fixes "base branch HEAD does not exist" for repos with no commits.</li>
              <li><b>Reviews:</b> scrolls, has the same five layouts as the Changes tab (List, Change, Type, Kind, Folders) with Expand all / Collapse all, and shows the total files changed and lines added/removed per task and per repo.</li>
              <li><b>Chat:</b> /commands work in queued messages and anywhere in a message; the message box keeps a stable height; tool-call views (Classic, Summary, Timeline, Chips) chosen in Settings; chips, step line and Working line line up.</li>
              <li><b>Progress</b> falls back to the markdown files in the worktree (ticket status, checklists) when the agent sends no plan. Ghost chats are named after your first question.</li>
              <li>Changes tab layouts under each repo, coloured change kinds, a styled Workspace menu and aligned Repos cards.</li>
            </ul>
            <b>0.2.0</b>
            <ul>
              <li><b>Review by merge request:</b> a task's branch is named from its title and cut from origin/develop (or any base you pick per repo). Push for review from the new Reviews page, follow the GitLab merge request link, and the task finishes once every repo has merged. Update from the base branch with one click.</li>
              <li><b>Ghost chat:</b> a throwaway chat with no repos or context for quick questions. It disappears when you close it or the IDE.</li>
              <li><b>Side threads:</b> ask about any agent message in a small inline thread without touching the main chat, and add the answer back when you want it.</li>
              <li><b>Run:</b> start your app per repo with its own port, so several tasks run side by side; the live address fills in for you.</li>
              <li><b>Stats:</b> project statistics with date labels, daily, weekly, monthly and yearly zoom, and bar or line charts. A Models tab with ratings, sub-agent and effort controls.</li>
              <li><b>Nicer chat:</b> replies render as Markdown (tables, task lists, code, links with site icons), pasted text collapses to a line count, image previews, and queued messages.</li>
              <li>Design Mode select toggle, a Dashboard and Documents tab, "Needs you" and "Ready for you" statuses, and many fixes.</li>
            </ul>
            <b>0.1.0</b> First release: multi-repo tasks with git worktrees, chat with GitHub Copilot CLI or Claude Code,
            inline review comments, tiled panes, progress tracking, per-repo instructions and read-only repos.
        """.trimIndent()
        ideaVersion {
            sinceBuild = "261"
            untilBuild = provider { null }
        }
    }
    buildSearchableOptions = false
    // Signing and publishing read secrets from environment variables, so nothing sensitive is ever in the repo.
    //   CERTIFICATE_CHAIN, PRIVATE_KEY, PRIVATE_KEY_PASSWORD  -> ./gradlew signPlugin
    //   PUBLISH_TOKEN                                         -> ./gradlew publishPlugin
    signing {
        certificateChain = providers.environmentVariable("CERTIFICATE_CHAIN")
        privateKey = providers.environmentVariable("PRIVATE_KEY")
        password = providers.environmentVariable("PRIVATE_KEY_PASSWORD")
    }
    publishing {
        token = providers.environmentVariable("PUBLISH_TOKEN")
    }
    pluginVerification {
        ides {
            // Verify against the IDEs recommended for this plugin's since/until range.
            recommended()
        }
    }
}

// ./gradlew runWebStorm -> sandboxed WebStorm with the plugin (does not touch your real settings)
intellijPlatformTesting {
    runIde {
        register("runWebStorm") {
            type = IntelliJPlatformType.WebStorm
            version = "2026.2.3"
        }
    }
}

// --- Web UI (Angular, ADR 0001) -------------------------------------------------------------
// The Angular app in ui/ is built to ui/dist and packaged into the plugin under /web.
val isWindows = System.getProperty("os.name").lowercase().contains("windows")
val npmCmd = if (isWindows) listOf("cmd", "/c", "npm") else listOf("npm")

// `npm ci` installs exactly what package-lock.json lists, so every build gets the same packages.
val npmInstall = tasks.register<Exec>("npmInstall") {
    workingDir = file("ui")
    commandLine(npmCmd + listOf("ci", "--no-audit", "--no-fund"))
    onlyIf { file("ui/package.json").exists() }
    inputs.files("ui/package.json", "ui/package-lock.json")
    outputs.dir("ui/node_modules")
}

val buildWebUi = tasks.register<Exec>("buildWebUi") {
    dependsOn(npmInstall)
    workingDir = file("ui")
    commandLine(npmCmd + listOf("run", "build"))
    onlyIf { file("ui/package.json").exists() }
    inputs.dir("ui/src")
    inputs.files("ui/package.json", "ui/package-lock.json", "ui/angular.json", "ui/tsconfig.json", "ui/tsconfig.app.json")
    outputs.dir("ui/dist")
}

tasks.processResources {
    dependsOn(buildWebUi)
    from("ui/dist/switchyard/browser") { into("web") }
}

// --- Tests -----------------------------------------------------------------------------------
// The core tests are plain Kotlin (no IDE needed) and use a tiny runner (src/test/kotlin/switchyard/TestRunner.kt),
// so they run the same under Gradle as with a bare kotlinc. They need `git` on PATH.
val selfTest = tasks.register<JavaExec>("selfTest") {
    dependsOn(tasks.named("testClasses"))
    classpath = sourceSets["test"].runtimeClasspath
    mainClass = "switchyard.TestRunnerKt"
}
tasks.named("check") { dependsOn(selfTest) }
