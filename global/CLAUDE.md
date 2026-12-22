# How I work, in every repo

## Shipping

When I say "push", "ship", "merge" or "deploy", take the work all the way, in one go:
commit, push a branch, open the PR, run the repo's checks (its own `/ship` skill or local CI
when it has one), merge once they pass, and follow the deploy if merging deploys. Don't stop
to ask "should I merge?" or "want me to push?": I already said so.

Stop and tell me only when a check is red and you can't fix it, when the change needs a step
by hand on a server, or when the repo's own instructions forbid the step.

## Keep going

When I hand you a multi-step task, work through all of it. Don't end your turn to report
progress while work is left; report when it's done or when you need a decision only I can
make. When you're truly finished, call the `done` tool from the atc-footer mod.

## Links

Give file paths as plain absolute paths I can Cmd+click, never `file://` URLs.
