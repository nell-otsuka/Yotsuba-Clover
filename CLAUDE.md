@AGENTS.md

## Session Startup & Handoff
- At the start of a new session, read `docs/HANDOFF.md` and run `git log -n 5 --oneline` to get exact current state and next priorities.
- If `CLAUDE.local.md` exists (gitignored), follow its machine-specific environment instructions (PATH, server restart, GitHub CLI auth switching).
- Before ending a session or switching tools, update `docs/HANDOFF.md` with what was shipped, current live status, and exact next steps.
