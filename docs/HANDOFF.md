# Project Handoff & Live State

> Updated: 2026-12-10 | Latest feature: desktop external players (#51) | Tests: `63/63` Vitest, `5/5` desktop (`cargo test`)

## Current State
- No work in progress and no open decisions. The desktop app needs a new build (#55) before viewers get external players. Older desktop builds hide those options.

## Shipped Since the Last Handoff
- **PR #45, #46:** Hard Rules added to `AGENTS.md` (clean authorship, ASCII hyphens only, natural UI copy).
- **PR #47:** 3-tier role system with in-app role switching.
- **PR #48:** Stopped non-admins from starting programs on the server machine. Replaced by #51.
- **PR #49, #50:** Autonomous deploy workflow added to `AGENTS.md` and handoff refreshed.
- **GitHub Issues #51 - #55:** Logged the upcoming roadmap on GitHub (`gh issue list`).
- **#51:** MPV and Syncplay now open on the viewer's own computer, for every role.
  - `src-tauri/src/external_players.rs` finds the programs or opens a file picker. The page can never supply a program path, and only streams from the connected server are accepted.
  - `server/services/streamTickets.ts` gives each launch a private stream link that ends after 12 hours or on sign-out. The Jellyfin token stays on the server.
  - The server no longer starts media players. `DEFAULT_MPV_PATH` and `DEFAULT_SYNCPLAY_PATH` are no longer used.
  - Desktop permissions now match server addresses with any port (`src-tauri/capabilities/default.json`). Before, commands such as fullscreen were refused on addresses like `:5175`.
  - CI builds and tests the desktop app on Linux.

## Role System Reference
- **Admin (`admin`):** sees and does everything. Always follows Jellyfin `Policy.IsAdministrator`.
- **Moderator (`moderator`):** sees every admin page, changes nothing. Stored as `role` in `server/data/users.json`.
- **Watcher (`member`):** no admin pages.
- Admins change other users' roles in Settings -> Users & Permissions (`PATCH /api/users/:userId/role`). The server applies it to live sessions immediately. An open page shows it after a reload.
- **Server guards (`server/middleware/auth.ts`):** `requireAdminOrMod` on admin GET routes, `requireAdmin` on mutations.
- **Frontend (`src/utils/roles.ts`):** `canViewAdmin` controls visibility, `isAdmin` controls actions.
- **Tests:** `server/__tests__/roles.test.ts`.

## Next Up (Tracked in GitHub Issues)
1. **#52 - Linux server portability, systemd guide, and optional Dockerfile.** Audit `systemService.ts` and `serviceKeyLoader.ts` for Windows assumptions (`fs.statfsSync`), degrade cleanly without Docker socket, add `systemd` + optional `Dockerfile` / `docker-socket-proxy` docs, plus Windows auto-start instructions.
2. **#53 - Fix SystemView health badge.** Derive healthy count/status from `services` in `src/features/system/SystemView.tsx` instead of always displaying all healthy.
3. **#54 - Persist Server & Quality defaults or remove placeholder UI.** `src/features/settings/ServerAdminSection.tsx` currently keeps local state only.
4. **#55 - Code-split heavy views and cut Tauri desktop release v0.2.0.** Lazy-load heavy views and cut a fresh desktop release. #51 has landed, so this is what delivers external players to viewers.

## Small Verification / Cleanup Items
- Open Syncplay from the desktop app against a real room. MPV launch was checked in the real Windows app with a mock Jellyfin. Syncplay is covered by argument tests only, and the Linux app has not been opened by hand.
- Smoke-test live Jellyfin role promotion/demotion on a spare account (Watcher -> Moderator -> Admin -> Watcher) to confirm library access stays intact.
- Use `normalizeUserId` consistently in `DELETE /api/users/:userId` (`server/routes/userRoutes.ts`) to match `PATCH /:userId/role`.
- Clear any remaining long dashes in `ROADMAP.md`, `server/services/seerrClient.ts`, and `src/api/playbackApi.ts` (verify code comments vs intentional matching first).
