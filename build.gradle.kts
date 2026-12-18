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

val npmInstall = tasks.register<Exec>("npmInstall") {
    workingDir = file("ui")
    commandLine(npmCmd + listOf("install", "--no-audit", "--no-fund"))
    onlyIf { file("ui/package.json").exists() }
    inputs.file("ui/package.json")
    outputs.dir("ui/node_modules")
}

val buildWebUi = tasks.register<Exec>("buildWebUi") {
    dependsOn(npmInstall)
    workingDir = file("ui")
    commandLine(npmCmd + listOf("run", "build"))
    onlyIf { file("ui/package.json").exists() }
    inputs.dir("ui/src")
    inputs.files("ui/package.json", "ui/angular.json", "ui/tsconfig.json", "ui/tsconfig.app.json")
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
