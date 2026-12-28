# Switchyard

![Board](marketplace/screenshots/1-board.png)

Run several tickets at once with GitHub Copilot CLI or Claude Code inside WebStorm (and Rider), each in its own git worktree, across more than one repository. MIT licensed.

- **Workspace**: a named group of repos (front end, APIs, databases).
- **Task**: one ticket. One worktree per repo on one branch named from the task title, cut from `origin/<base>` (default `develop`, or any branch you pick per repo), and one agent session with the other worktrees added.
- **Review**: open a changed file in the IDE diff viewer, click a line number on the right to leave a comment, then Send to agent. With the chat running it is sent as a chat message; otherwise it is typed into the agent terminal and you press Enter.
- **Reviews**: push a task for review. Switchyard pushes the branch with GitLab merge request options and gives you the link; you confirm and merge in GitLab, then Check merge status. The task is done (and its worktrees removed) only once every repo has merged. Update from the base branch in one click.
- **Chat**: streamed replies rendered as Markdown, queued messages, `/commands`, image and file attachments, side threads (ask about one message inline), and a Ghost chat with no repo context for quick questions. What you have typed stays with its task until the IDE window closes, and is never written to disk.
- **Panes**: up to four tasks side by side. Drag a task or a tab to split, or use the "⋯" menu.
- **Run**: start each repo's app on its own port so several tasks run side by side.
- **Stats**: per-task and project usage, by day, week, month or year, as bars, lines or a table.
- **Themes and layouts**: Spectrum Neon (default) or Classic, chosen in Settings. Changed files in five layouts (List, Change, Type, Kind, Folders) with total counts, on the Changes tab and the Reviews page.
- **Keyboard and screen readers**: every page, dialog and pane works from the keyboard, and both themes are checked for WCAG 2.2 A and AA problems with axe on every pull request.
- **Add repo**: pick any folder; Switchyard can run `git init`, make a first commit or create a new project for you.
- **Design Mode**: pick an element in a page and send it to the agent.
- **Status**: Working / Waiting on you / Done / Error / Stopped. Copilot hooks are optional and are installed only after you review the files and click Enable. Without them Switchyard watches the worktrees.

See `CONTEXT.md` for the vocabulary, `SPEC.md` for the build plan and `docs/adr/` for the decisions.

## Screenshots

| | |
|---|---|
| ![Task chat](marketplace/screenshots/2-task-chat.png) | ![Review comments](marketplace/screenshots/3-review.png) |
| ![Merge requests](marketplace/screenshots/4-merge-requests.png) | ![New task](marketplace/screenshots/5-new-task.png) |
| ![Stats](marketplace/screenshots/6-stats.png) | ![Models](marketplace/screenshots/7-models.png) |

Screenshots use the mock build's fake data: `cd ui && npm run build:mock && npm run screenshots`.

## Build and run

Needs JDK 21 and Node 22.22.3 or later (Node 24 from 24.15, or 26). Gradle downloads the IDE on first run.

```
./gradlew selfTest      # logic tests (no IDE needed)
./gradlew runWebStorm   # sandboxed WebStorm with the plugin, builds the Angular UI first
./gradlew buildPlugin   # zip in build/distributions
```

The UI has two start commands. Run `npm ci` in `ui/` first.

- `npm start`: the UI on its own, in a normal browser at http://localhost:4200, with fake data.
- `npm run start:plugin`: the UI for the real plugin, with live reload. Leave it running, then `SWITCHYARD_DEV_URL=http://localhost:4200 ./gradlew runWebStorm`. It has no fake data, so in a normal browser it only says "Can't reach the IDE".

Likewise, `npm run build` makes the UI that ships in the plugin and `npm run build:mock` makes the one with fake data, in `ui/dist/mock`.

### Checks

Every pull request runs the same checks on GitHub Actions (`.github/workflows/ci.yml`). To run them all in `ui/`, once `npx playwright install chromium` is done:

```
npm run ci:local
```

Or one at a time: `npm run version:check` (the UI carries the plugin's version), `npm run format:check`, `npm run lint`, `npm test`, `npm run test:browser` (needs both builds). `CHROME_PATH` picks another browser.

`npm run test:browser` is Playwright, in `ui/e2e`. Part of a file name runs only those tests, such as `npm run test:browser -- chat`. Any of them fails when a script on the page fails or the page contacts an outside site. Three parts have a command of their own, and need only the mock build:

`npm run test:keyboard` works the app with real keys.

`npm run test:axe` scans every screen in both themes for WCAG A and AA problems, open menus, dialogs and errors included. There may be none.

`npm run test:contrast` covers what axe does not: text while hovered or disabled, and whether every control Tab reaches shows its focus.

## Data

`~/.switchyard/registry.json` (shared by WebStorm and Rider), `~/.switchyard/events/` (hook events), `~/.switchyard/hooks/` and `~/.copilot/hooks/switchyard.json` (only after you enable hooks; Uninstall removes them).

## Publishing

See `docs/PUBLISHING.md`.

## Known limits

Inline comments work in the side-by-side diff viewer only. Hook stdin and environment delivery in Copilot CLI is not documented, so the hook script handles both; confirm on your machine with Settings, Enable status hooks. `emit.ps1` is untested. Screen readers have been checked with automated tools only, not yet by hand.

## Agents

Each task uses GitHub Copilot CLI (default) or Claude Code, chosen in the New task dialog. Claude Code needs the ACP adapter (the default command runs it with `npx`) and a signed-in `claude`; both commands are in Settings. See ADR 0005.
