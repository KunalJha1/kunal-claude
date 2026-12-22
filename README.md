# claude-setup

My Claude Code setup, shared across computers.

- `mods/atc-footer`: the bottom line starts with what Claude is doing: a spinner and how long it has worked, `◆ needs you` when it waits on a prompt, `✓ done` once it calls its `done` tool at the end of a task (with a desktop notification), or `● your turn`. Then context used, a gradient bar and the estimated API cost, without the "shift+tab to cycle" hint, and `⇄ :5173` for servers running from this project's folder (`/servers` lists them, `/servers kill [port]` stops them). Background shells and agents follow on the same line, and wrap to the next one in a narrow pane instead of being cut off.
- `mods/desk`: `/desk` opens a pane of this repo's open work: your open PRs and their checks, branches with commits on no remote, worktrees with uncommitted changes, and the dump. `/dump <idea>` parks work for later (Claude can too, when you say "dump that"), `/dump take 2` starts it, `/dump drop 2` removes it. Each repo has its own dump, kept on this computer.
- `mods/lanes`: `/lanes` opens a live pane of the session's agents; `/orchestrate` and `/drive` lanes open it by themselves and show their issue, step and PR. An agent silent mid-task for 20 minutes, or waiting on background work for 90, is asked once to check itself (`/lanes steer off` stops that).
- `global/CLAUDE.md`: instructions for every repo: "push", "ship" or "merge" means all the way to merged and deployed, keep going until the task is done, and give paths as plain text.
- `settings.json`: auto mode by default, and the fullscreen interface, whose copy has no stray line breaks or side padding.

## Set up or update a computer

Sign in to GitHub once (`gh auth login`, then `gh auth setup-git`), then tell Claude:

> Set up this computer from github.com/KunalJha1/claude-setup: clone it to ~/claude-setup, or pull if it is there, and follow its CLAUDE.md.

Needs Claude Code 2.1.287 or later. Start a new session afterwards.
