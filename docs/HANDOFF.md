# Project Handoff & Live State

> Updated: 2026-12-10 | Latest merged commit on `main`: `c4b7b9c` (PR #43) | Tests: `28/28` Vitest passing

## Current State
- **Branch:** Clean on `main`, synced with `origin/main` (all PRs #1 through #43 squash-merged with green CI).
- **Recently Shipped (PRs #36 - #43):**
  - PR #36 & #37: Optional ambient blurred detail backdrop (`detailBackdrop` user pref, default ON).
  - PR #38 & #41: YouTube-style seekbar thumbnail hover previews powered by Jellyfin Trickplay (`Authorization` header proxy) + per-user `seekThumbnails` toggle.
  - PR #39: Hide Cinema toggle button in fullscreen; auto-enable Cinema mode and hide toggle when right sidebar has nothing to show.
  - PR #40: Full app-wide button shift fix (consistent `border` on toggles, replaced `transition-all` & `active:scale-*` with `transition-colors`) + removed all visible em-dashes/en-dashes + cleaned Users & Permissions copy.
  - PR #42: Self-service Change Password (`PasswordCard.tsx` -> `POST /api/users/me/password` -> Jellyfin `POST /Users/Password?userId=`), Admin inline Reset Password (`POST /api/users/:userId/reset-password`), nearest-frame Trickplay `Math.round`, + 3 unit tests.
  - PR #43: Instant `window.scrollTo(0, 0)` on page/tab switches (no smooth scroll).

---

## Next Up (Ready to Implement Immediately)

### Feature: 3-Tier Role System (Admin, Moderator, Watcher) + Role Switcher
User requested and approved this exact permission model:

1. **Roles:**
   - **Admin (`'admin'`):** Can **SEE** and **DO** everything. Authoritative source is Jellyfin `Policy.IsAdministrator === true`.
   - **Moderator (`'moderator'`):** Can **SEE** everything (including all Admin tabs & views: `Discover`, `Downloads`, `System`, `Settings -> Users & Permissions`, `Settings -> Server & Quality`, storage specs, discover search results) in **read-only mode**, CANNOT **DO** any admin mutations.
   - **Watcher (`'member'`):** Cannot see or do any admin views/actions (existing behavior).
2. **Role Switching (Admin Only):**
   - In **Settings -> Users & Permissions**, Admins can change any other user's role between `Watcher`, `Moderator`, and `Admin` via `SelectMenu` (cannot change own role).

#### Concrete Implementation Blueprint (Already Audited)
- **Types (`server/types.ts`, `src/types/user.ts`, `src/api/authApi.ts`):**
  - `export type UserRole = 'admin' | 'moderator' | 'member';`
  - Add `role?: 'moderator' | 'member'` to `UserProfilePrefs` (stored in `server/data/users.json`).
  - Hydrate role: `isAdmin ? 'admin' : prefs.role === 'moderator' ? 'moderator' : 'member'`.
- **Backend (`server/`):**
  - `JellyfinClient.setUserAdmin(adminToken, userId, isAdmin)`: `GET /Users/{userId}` to preserve all existing `Policy` fields, set `Policy.IsAdministrator = isAdmin`, then `POST /Users/{userId}/Policy` (verified valid endpoint in Jellyfin 10.10 OpenAPI).
  - `SessionStore.updateUserAdminFlag(userId, isAdmin)`: update live sessions immediately on promote/demote.
  - `createAuthMiddleware(sessions, profiles)`: add **`requireAdminOrMod`** (`session.isAdmin || profiles.getRole(session.userId, false) === 'moderator'`).
  - Route permissions:
    - **Read-only admin GETs -> `requireAdminOrMod`:** `GET /api/discover`, `GET /api/downloads/queue`, `GET /api/downloads/releases`, `GET /api/system/status`, `GET /api/users` (when Moderator calls `GET /api/users`, use `jellyfin.getPublicUsers()` hydrated with `profiles` so no admin Jellyfin token is required).
    - **All mutations stay strictly `requireAdmin`:** `POST /api/discover/request`, all `POST /api/downloads/*`, `POST /api/library/catalog`, `DELETE /api/library/catalog/:id`, all `POST /api/system/*`, `POST /api/users`, `DELETE /api/users/:userId`, `POST /api/users/:userId/reset-password`, `PATCH /api/users/:userId/role`.
  - Add `PATCH /api/users/:userId/role` (`requireAdmin`): rejects self-change (`400`), updates Jellyfin `IsAdministrator`, persists `role` in `UserProfileStore`, updates active sessions, returns hydrated `{ user }`.
  - Update `GET /api/auth/me` to sync `session.isAdmin` with live Jellyfin `Policy.IsAdministrator`, and `GET /api/auth/public-users` to hydrate `moderator` role.
- **Frontend (`src/`):**
  - Split `isAdmin` (can mutate) vs `canViewAdmin` (`role === 'admin' || role === 'moderator'`).
  - Use `canViewAdmin` for visibility in: `Sidebar`, `TopBar`, `CommandPalette`, `App.tsx` route guards (`discover`, `downloads`, `system`), `SettingsView` (`users`, `server`), `DetailSpecsCard`, `useLibrary` queue polling, `useSystemState` polling, `useAccounts` user list fetch.
  - Keep `isAdmin` strictly gating all action buttons in: `DiscoverView` / `DetailActionBar`, `DownloadsView` (hide Swap/Pick/Cancel/Free/Switch VPN), `SystemView` (hide Switch VPN/Force Scan/Sync Indexers/Free/external Arr links), `SeasonEpisodesPanel`, `HeroCarousel`, `CategoryHome`, `ScheduleView`, `WatchView`, `WatchEpisodeSidebar`, `UsersAdminSection` (show read-only list for Mod; show `SelectMenu` role switcher + Reset Password + Delete + Add Watcher form for Admin), `ServerAdminSection` (disabled/read-only without Save button for Mod).
  - Display clean labels everywhere via shared helper: `admin -> Admin`, `moderator -> Moderator`, `member -> Watcher` (including `ProfileSection`, `UsersAdminSection`, `LoginScreen`).
- **Tests:** Add Vitest coverage for `UserProfileStore` role hydration, `requireAdminOrMod` vs `requireAdmin` enforcement, and `JellyfinClient.setUserAdmin` preserving existing policy fields.
