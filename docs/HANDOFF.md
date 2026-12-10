# Project Handoff & Live State

> Updated: 2026-12-10 | Latest merged on `main`: `69af241` (PR #49) | Tests: `61/61` Vitest passing

## Current State
- No work in progress and no open decisions. `main` is clean and the live server runs the latest app code.

## Shipped Since the Last Handoff
- **PR #45, #46:** Hard Rules added to `AGENTS.md` (clean authorship, ASCII hyphens only, natural UI copy).
- **PR #47:** 3-tier role system with in-app role switching.
- **PR #48:** External MPV and Syncplay launch, and their saved paths, are Admin only because the programs run on the server machine. Paths saved earlier by non-admins are ignored (`server/store/userProfileStore.ts`).
- **PR #49:** Merge and deploy are autonomous, and sessions need auto mode (`AGENTS.md` Section 5).

## Role System Reference
- **Admin (`admin`):** sees and does everything. Always follows Jellyfin `Policy.IsAdministrator`.
- **Moderator (`moderator`):** sees every admin page, changes nothing. Stored as `role` in `server/data/users.json`.
- **Watcher (`member`):** no admin pages.
- Admins change other users' roles in Settings -> Users & Permissions (`PATCH /api/users/:userId/role`). The server applies it to live sessions immediately. An open page shows it after a reload.
- **Server guards (`server/middleware/auth.ts`):** `requireAdminOrMod` on admin GET routes, `requireAdmin` on mutations.
- **Frontend (`src/utils/roles.ts`):** `canViewAdmin` controls visibility, `isAdmin` controls actions.
- **Tests:** `server/__tests__/roles.test.ts`, `server/__tests__/externalLaunch.test.ts`.

## Next Up
1. **Verify roles on a real Jellyfin server.** Only a mock was used so far. Set a spare account to Moderator, then Admin, then back to Watcher, and confirm its library access is unchanged.
2. **Make Server & Quality save.** `src/features/settings/ServerAdminSection.tsx` keeps its values in page state, and Save Defaults shows a confirmation without storing anything. Needs an Admin route and a store, or the section should be removed.
3. **Fix the System health badge.** `src/features/system/SystemView.tsx` always says all containers are healthy, even when a service card shows a warning. Derive it from `services` as `allHealthy` does in `src/hooks/useSystemState.ts`.
4. **Clear the remaining long dashes.** Still present in `README.md`, `ROADMAP.md`, `server/services/seerrClient.ts` and `src/api/playbackApi.ts`. Check the two code files first in case the character is matched on purpose.
