# Changelog

## 0.5.0
- Work in progress. So far: the unit tests run on newer Node versions, and the Repos tab has unit tests for its Access switch, Restart agent and Mark done.

## 0.4.0
- Repos tab: each repo of a task can be switched between Edit, Read only and Skip (the primary repo stays editable). Moving a repo out of Edit removes its worktree but keeps the branch, and is refused while it has uncommitted changes. Restart the agent to apply a change.
- Repos tab: Restart agent, and Mark done, which moves a task to Done without merging or deleting anything.
- A new task can reuse a local branch whose copy on origin has been deleted. It is refused only if that branch is checked out in another worktree, or still exists on origin.
- Run no longer reinstalls packages for every task: node_modules is linked from the main checkout when package.json and the lockfile are identical, and the normal install runs otherwise.
- A newly added repo starts new tasks from the remote's default branch (else main, else master), not from whatever was checked out. Branch lists put "origin/" only on branches that origin has.
- A read-only repo can be read from a chosen branch: the task gets its own checkout of it, and your folder is not switched or touched. The task's Repos tab says what is being read.
- The base branch of a repo already added can be changed, in Repo options (was "Repo instructions"). New tasks start from it; tasks you already have keep theirs.
- Tasks no longer mix: a message you have not sent, its files, open menus and "Discard" stay with the task they belong to, and a slow reply never shows one task's files under another. Discard asks first, and names the task.
- When the IDE cannot be reached, Switchyard says so and offers Retry. It used to show example tasks. If your tasks cannot be loaded, it says why.
- Privacy: links in agent replies no longer load site icons from Google, which told it the sites named in your chats.
- Nothing fails silently: a message or comment the agent did not get goes back into its box, failed saves say what was and was not saved, and errors stay until you dismiss them. Run no longer starts an old command when saving the new one failed.
- Keyboard: every page, dialog and pane works without a mouse, with a visible focus ring. Dialogs keep focus, close with Esc and ask before throwing away what you typed. Panes can be split, resized and closed, and tabs moved, from the "⋯" menus and with the arrow keys.
- Screen readers: every control has a name and says whether it is selected. Finished replies, questions and errors are announced.
- Contrast: all text is easier to read in both themes.
- Back and forward go between pages, and a reload returns to the page you were on.
- Forms: Enter sends, and what is wrong is shown beside the field. New task can always be pressed and says what is missing. Push for review is only ever done with its button.
- Charts have a key and can be shown as a table. Tokens, costs, times and ages read the same on every page, and ages keep up by themselves.
- Dashboard, Reviews, Documents and Stats update when something happens instead of asking every few seconds. Pages and dialogs load when you first open them.
- Changed files: an edit you make yourself to a file that had already changed shows after the agent's next step, or with the refresh button.

## 0.3.0
- Themes: Spectrum Neon (default) and Classic, picked in Settings.
- Add repository: create git for a folder without it, make a first commit for an empty repo, or create a new project. Repos saved with base branch "HEAD" are repaired automatically.
- Reviews page: scrolls, same five layouts and Expand all / Collapse all as the Changes tab, total files and +/- lines per task and repo.
- Chat: /commands in queued messages and mid-message, stable message box height, tool-call views chosen in Settings, aligned chips / step / Working lines.
- Progress falls back to markdown files in the worktree; ghost chats named from the first question; styled Workspace menu; aligned Repos cards; coloured change kinds.
- Housekeeping: removed embedded AI-provenance metadata from the plugin icons; added `scripts/secret-scan.mjs`; regenerated Marketplace screenshots.

## 0.2.0
Review by merge request, Ghost chat, side threads, Run with per-run ports, Stats zoom, Markdown chat, Models tab, Documents and Dashboard tabs.

## 0.1.0
First release: multi-repo tasks with git worktrees, chat with GitHub Copilot CLI or Claude Code, inline review comments, tiled panes, progress tracking, per-repo instructions and read-only repos.
