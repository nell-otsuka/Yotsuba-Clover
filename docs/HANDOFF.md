# Project Handoff & Live State

> Updated: 2026-12-10 | Latest merged on `main`: `4af5b7f` (PR #50) | Tests: `61/61` Vitest passing

## Current State
- No work in progress and no open decisions. `main` is clean and the live server runs the latest app code on `:5175` (docs-only update since PR #48, no server restart needed).

## Shipped Since the Last Handoff
- **PR #45, #46:** Hard Rules added to `AGENTS.md` (clean authorship, ASCII hyphens only, natural UI copy).
- **PR #47:** 3-tier role system with in-app role switching.
- **PR #48:** External MPV and Syncplay launch, and their saved paths, are Admin only because the programs run on the server machine. Paths saved earlier by non-admins are ignored (`server/store/userProfileStore.ts`).
- **PR #49, #50:** Autonomous deploy workflow added to `AGENTS.md` and handoff refreshed.
- **GitHub Issues #51 - #55:** Logged the upcoming roadmap on GitHub (`gh issue list`).

## Role System Reference
- **Admin (`admin`):** sees and does everything. Always follows Jellyfin `Policy.IsAdministrator`.
- **Moderator (`moderator`):** sees every admin page, changes nothing. Stored as `role` in `server/data/users.json`.
- **Watcher (`member`):** no admin pages.
- Admins change other users' roles in Settings -> Users & Permissions (`PATCH /api/users/:userId/role`). The server applies it to live sessions immediately. An open page shows it after a reload.
- **Server guards (`server/middleware/auth.ts`):** `requireAdminOrMod` on admin GET routes, `requireAdmin` on mutations.
- **Frontend (`src/utils/roles.ts`):** `canViewAdmin` controls visibility, `isAdmin` controls actions.
- **Tests:** `server/__tests__/roles.test.ts`, `server/__tests__/externalLaunch.test.ts`.

## Next Up (Tracked in GitHub Issues)
1. **#51 - Move external MPV and Syncplay launch into Tauri desktop client.** Spawn local `mpv` / `syncplay` from Rust on the viewer's machine using `/api/playback/:itemId/native-source`, remove `server/services/externalLauncher.ts`, and re-enable desktop external launch for all roles.
2. **#52 - Linux server portability, systemd guide, and optional Dockerfile.** Audit `systemService.ts` and `serviceKeyLoader.ts` for Windows assumptions (`fs.statfsSync`), degrade cleanly without Docker socket, add `systemd` + optional `Dockerfile` / `docker-socket-proxy` docs, plus Windows auto-start instructions.
3. **#53 - Fix SystemView health badge.** Derive healthy count/status from `services` in `src/features/system/SystemView.tsx` instead of always displaying all healthy.
4. **#54 - Persist Server & Quality defaults or remove placeholder UI.** `src/features/settings/ServerAdminSection.tsx` currently keeps local state only.
5. **#55 - Code-split heavy views and cut Tauri desktop release v0.2.0.** Lazy-load heavy views and cut a fresh desktop release once #51 lands.

## Small Verification / Cleanup Items
- Smoke-test live Jellyfin role promotion/demotion on a spare account (Watcher -> Moderator -> Admin -> Watcher) to confirm library access stays intact.
- Use `normalizeUserId` consistently in `DELETE /api/users/:userId` (`server/routes/userRoutes.ts`) to match `PATCH /:userId/role`.
- Clear any remaining long dashes in `README.md`, `ROADMAP.md`, `server/services/seerrClient.ts`, and `src/api/playbackApi.ts` (verify code comments vs intentional matching first).
