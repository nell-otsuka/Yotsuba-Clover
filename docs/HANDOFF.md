# Project Handoff & Live State

> Updated: 2026-12-10 | Latest change on `main`: private sign-in screen | Desktop release: `v0.2.0` | Tests: `84/84` Vitest, `5/5` desktop (`cargo test`)

## Current State
- No work in progress and no open decisions. The live server runs the latest app code.
- External players need desktop `v0.2.0` or newer. Version `0.1.0` hides those options.

## Shipped Since the Last Handoff
- **PR #45, #46:** Hard Rules added to `AGENTS.md` (clean authorship, ASCII hyphens only, natural UI copy).
- **PR #47:** 3-tier role system with in-app role switching.
- **PR #48:** Stopped non-admins from starting programs on the server machine. Replaced by #51.
- **PR #49, #50:** Autonomous deploy workflow added to `AGENTS.md` and handoff refreshed.
- **GitHub Issues #51 - #55:** Logged the upcoming roadmap on GitHub (`gh issue list`).
- **PR #57 (#51):** MPV and Syncplay now open on the viewer's own computer, for every role.
  - `src-tauri/src/external_players.rs` finds the programs or opens a file picker. The page can never supply a program path, and only streams from the connected server are accepted.
  - `server/services/streamTickets.ts` gives each launch a private stream link that ends after 12 hours or on sign-out. The Jellyfin token stays on the server.
  - The server no longer starts media players. `DEFAULT_MPV_PATH` and `DEFAULT_SYNCPLAY_PATH` are no longer used.
  - Desktop permissions now match server addresses with any port (`src-tauri/capabilities/default.json`). Before, commands such as fullscreen were refused on addresses like `:5175`.
  - CI builds and tests the desktop app on Linux.
- **PR #58 (#55):** The first download dropped from 1,036 kB to 338 kB, and desktop `v0.2.0` is published.
  - `src/utils/lazyView.ts` loads Watch, Settings, Discover, Downloads and System on demand. `src/App.tsx` preloads them after sign-in so opening them stays instant.
  - If a page file is missing after an update, the app refreshes once, then `src/components/ui/ViewBoundary.tsx` offers a Reload button.
- **PR #60 (#53):** The System badge shows the real count, in amber when a service has a problem (`src/utils/serviceHealth.ts`).
  - The app no longer starts from sample services marked healthy.
  - A failed VPN check now counts as a problem (`server/services/systemService.ts`). Before, it was reported as active. Switch VPN Node waits up to about 20 seconds for the tunnel to return and reports a failure if it does not.
- **PR #61 (#54):** Settings -> Automatic Downloads replaces Server & Quality, with one working setting: Minimum Seeders.
  - Prowlarr stores the value on each torrent indexer and passes it to Sonarr and Radarr (`getDownloadSettings` and `updateDownloadSettings` in `server/services/arrClient.ts`).
  - The quality, VPN region and subtitle language controls were removed because nothing used them.
- **Private sign-in:** The sign-in screen is always username and password only, and the server has no public list of account names. Accounts created in the app are hidden from Jellyfin's own login screen too (`createUser` in `server/services/jellyfinClient.ts`).

## Desktop Releases
- Set the version in `package.json`, `package-lock.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml` and `src-tauri/Cargo.lock`, merge, then push a matching `v*` tag.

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

## Small Verification / Cleanup Items
- Install desktop `v0.2.0` from GitHub Releases and confirm fullscreen, Switch Server and the player file picker work. The published installer has not been run yet.
- Open Syncplay from the desktop app against a real room. MPV launch was checked in the real Windows app with a mock Jellyfin. Syncplay is covered by argument tests only, and the Linux app has not been opened by hand.
- Role changes were checked on a temporary Jellyfin 12.4.0: promoting and demoting an account changes only its admin flag.
- Use `normalizeUserId` consistently in `DELETE /api/users/:userId` (`server/routes/userRoutes.ts`) to match `PATCH /:userId/role`.
- Clear any remaining long dashes in `ROADMAP.md`, `server/services/seerrClient.ts`, and `src/api/playbackApi.ts` (verify code comments vs intentional matching first).
