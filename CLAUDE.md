# Instructions for Claude

This repository is the source of truth for my Claude Code setup on every computer (macOS and Windows).

## Set up or update this computer

1. Check `claude --version` is 2.1.287 or later. If not, run `claude update`.
2. Clone this repository to `~/kunal-claude`, or run `git pull --ff-only` there. If `~/claude-setup` holds an older clone of it, tell me so I can delete it.
3. Merge `settings.json` from here into `~/.claude/settings.json`. Back that file up first, set only the keys listed here and keep every other key.
4. Make `~/.claude/CLAUDE.md` match `global/CLAUDE.md`. If that file exists and has other text, keep that text and add or replace only the sections from `global/CLAUDE.md`.
5. Add the marketplace, or refresh it if it is already added:
   - `claude plugin marketplace add KunalJha1/kunal-claude`
   - `claude plugin marketplace update kunal-claude`
6. For each plugin in `.claude-plugin/marketplace.json`, run `claude plugin install <name>@kunal-claude`. If it is already installed, run `claude plugin update <name>@kunal-claude`.
7. If `~/.claude/skills/<name>` holds an older hand-made copy of one of these mods, tell me and ask before removing it. Two copies would both draw.
8. This repository used to be called claude-setup. If that marketplace is still added, run `claude plugin marketplace remove claude-setup` once the plugins above are installed.
9. Run `claude plugin list`, confirm each one is loaded, and tell me to start a new session.

## Change a mod

1. Edit it here under `mods/<name>`, never in the installed copy.
2. Raise `version` in its `.claude-plugin/plugin.json`. Other computers update only when it changes.
3. Run `claude plugin validate mods/<name>` and `claude plugin test mods/<name>`.
4. Commit, push, then update this computer with the steps above.

Never commit keys, tokens or a whole `~/.claude/settings.json`.
