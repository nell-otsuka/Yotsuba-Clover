# Project Handoff & Live State

> Updated: 2026-12-10 | Latest feature commit on `main`: `2b11920` (PR #47) | Tests: `61/61` Vitest passing

## Current State
- **Branch:** All work lands on `main` through squash-merged PRs with green CI.
- **Recently Shipped (PRs #36 - #43):**
  - PR #36 & #37: Optional ambient blurred detail backdrop (`detailBackdrop` user pref, default ON).
  - PR #38 & #41: YouTube-style seekbar thumbnail hover previews powered by Jellyfin Trickplay (`Authorization` header proxy) + per-user `seekThumbnails` toggle.
  - PR #39: Hide Cinema toggle button in fullscreen; auto-enable Cinema mode and hide toggle when right sidebar has nothing to show.
  - PR #40: Full app-wide button shift fix (consistent `border` on toggles, replaced `transition-all` & `active:scale-*` with `transition-colors`) + removed all visible em-dashes/en-dashes + cleaned Users & Permissions copy.
  - PR #42: Self-service Change Password (`PasswordCard.tsx` -> `POST /api/users/me/password` -> Jellyfin `POST /Users/Password?userId=`), Admin inline Reset Password (`POST /api/users/:userId/reset-password`), nearest-frame Trickplay `Math.round`, + 3 unit tests.
  - PR #43: Instant `window.scrollTo(0, 0)` on page/tab switches (no smooth scroll).

---

## 3-Tier Role System
- **Admin (`admin`):** sees and does everything. Always follows Jellyfin `Policy.IsAdministrator`.
- **Moderator (`moderator`):** sees every admin page, changes nothing. Stored as `role` in `server/data/users.json`.
- **Watcher (`member`):** no admin pages.
- Admins change other users' roles in Settings -> Users & Permissions (`PATCH /api/users/:userId/role`). Live sessions update immediately.
- Server guards: `requireAdminOrMod` on the admin GET routes, `requireAdmin` on every mutation.
- Frontend: `canViewAdmin` controls visibility, `isAdmin` controls actions. Labels and helpers live in `src/utils/roles.ts`.
- External MPV and Syncplay launch, and their saved paths, are Admin only because the programs run on the server machine.
- Checked in the browser against a mock Jellyfin. Not yet exercised against a real Jellyfin server.

## Next Steps
1. Run `npm run build` and restart the server process. The running server still has the old backend until then.
2. On the real server, set a test account to Moderator, then Admin, then back to Watcher. Confirm its Jellyfin library access is unchanged afterwards.
3. Settings -> Server & Quality only holds its values in the page. Save Defaults shows a confirmation but stores nothing, so it needs a backend.
