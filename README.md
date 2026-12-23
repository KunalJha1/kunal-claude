# kunal-claude

My Claude Code setup: three mods that change how Claude Code looks and works, plus the
instructions and settings I use in every repo. Take the whole thing or one mod.

## The mods

**atc-footer**: a mode line that says what Claude is doing. It shows a spinner and how
long Claude has worked, `◆ needs you` when it waits on you, `✓ done` when it finishes a
task (with a desktop notification), or `● your turn`. Then the context used, a gradient
bar, the estimated API cost, and `⇄ :5173` for servers running from the project's folder.
`/servers` lists them and `/servers kill [port]` stops them. Background shells and agents
follow on the same line.

**desk**: `/desk` opens a pane of the repo's open work: your open PRs and their checks,
branches that aren't pushed, worktrees with uncommitted changes, and the dump. `/dump
<idea>` parks work for later, `/dump take 2` starts it and `/dump drop 2` removes it.
Claude can dump work too, when you say "dump that". Each repo has its own dump, kept on
your computer.

**lanes**: `/lanes` opens a live pane of the session's agents. `/orchestrate` and `/drive`
open it themselves and show each lane's issue, step and PR. An agent that has been silent
mid-task for 20 minutes, or waiting on background work for 90, is asked once to check
itself. `/lanes steer off` turns that off.

## Install a mod

Needs Claude Code 2.1.287 or later.

```sh
claude plugin marketplace add KunalJha1/kunal-claude
claude plugin install atc-footer@kunal-claude
```

Swap in `desk` or `lanes` for the others, then start a new session.

## The rest

- `global/CLAUDE.md`: instructions for every repo. "Push", "ship" or "merge" means all
  the way to merged and deployed; keep going until the task is done; give paths as plain
  text. Copy what you like into `~/.claude/CLAUDE.md`.
- `settings.json`: auto mode by default, and the fullscreen interface.

## Set up a computer of mine

Sign in to GitHub (`gh auth login`, then `gh auth setup-git`), then tell Claude:

> Set up this computer from github.com/KunalJha1/kunal-claude: clone it to
> ~/kunal-claude, or pull if it is there, and follow its CLAUDE.md.

## Change a mod

Each mod lives in `mods/<name>`. [CLAUDE.md](CLAUDE.md) has the steps: edit it, raise its
version, validate and test it, then push.
