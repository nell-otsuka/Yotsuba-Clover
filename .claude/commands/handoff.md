Prepare this repository for a clean handoff to another AI agent or model:
1. Check `git status -s`, current branch, and `git log -n 5 --oneline`.
2. Update `docs/HANDOFF.md` with:
   - Latest merged PR / commit on `main` and test count
   - Concise summary of what was shipped since the last handoff
   - Any in-progress work, open decisions, or exact next-up tasks with file pointers
3. Ensure no personal paths, secrets, or machine-specific details are added to committed files (put machine-only notes in gitignored `CLAUDE.local.md`).
4. Confirm whether the local server needs restarting and give a 3-line summary ready for the next session.
