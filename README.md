# claude-setup

My Claude Code setup, shared across computers.

- `mods/atc-footer`: the bottom line shows context used, a gradient bar and the estimated API cost, without the "shift+tab to cycle" hint. Background shells and agents follow on the same line, and wrap to the next one in a narrow pane instead of being cut off.
- `mods/lanes`: `/lanes` opens a live pane of the session's agents; `/orchestrate` and `/drive` lanes open it by themselves and show their issue, step and PR. An agent silent mid-task for 20 minutes, or waiting on background work for 90, is asked once to check itself (`/lanes steer off` stops that).
- `settings.json`: auto mode by default, and the fullscreen interface, whose copy has no stray line breaks or side padding.

## Set up or update a computer

Sign in to GitHub once (`gh auth login`, then `gh auth setup-git`), then tell Claude:

> Set up this computer from github.com/KunalJha1/claude-setup: clone it to ~/claude-setup, or pull if it is there, and follow its CLAUDE.md.

Needs Claude Code 2.1.287 or later. Start a new session afterwards.
