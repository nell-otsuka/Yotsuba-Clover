# Project Handoff & Live State

> Updated: 2026-12-12 | Latest change on `main`: `1a886de` (PR #107) | Desktop release: `v0.3.0` | Tests: `290/290` Vitest, `6/6` desktop (`cargo test`)

## Current State
- Issues #81, #89, #73, #74, #75, and #76 are complete and merged on `main`. The live server on `:5175` runs the latest build (`1a886de`).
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
- **PR #62:** The sign-in screen is always username and password only, and the server has no public list of account names. Accounts created in the app are hidden from Jellyfin's own login screen too (`createUser` in `server/services/jellyfinClient.ts`).
- **PR #63 (#52):** The server runs on Linux with systemd or Docker. Guides are in `docs/DEPLOYMENT.md`.
  - `server/services/vpnService.ts` reads the VPN state from `GLUETUN_URL` when set, otherwise through Docker. When neither is available the VPN shows as Not Checked and the switch button is hidden.
  - Switch VPN Node restarts the two containers by name instead of through the Compose file.
  - Key auto-discovery stops after the first failure when Docker is out of reach (`server/services/serviceKeyLoader.ts`).
  - `Dockerfile` and `docker-compose.example.yml` include an optional Docker proxy that only allows restarts. It needs `POST: 1` with `CONTAINERS: 0`: both at 1 would allow full control of the host.
  - The VPN shield on the Downloads page follows the real VPN status. Before, it was always green.
  - CI builds the image and checks that it starts.
- **Cleanup:** Admins cannot delete their own account whichever way the id is written (`server/routes/userRoutes.ts`), and the last long dashes are gone from the repository.
- **Server resilience:** Windows and Linux were compared side by side on the same real services, then both were attacked with broken input, dying services, sudden kills and load.
  - Crashes fixed: damaged cookies and broken messages on the Syncplay connection (`server/services/syncplayBridge.ts`), and Jellyfin stopping in the middle of a converted video (`server/routes/playbackRoutes.ts`).
  - Security fixed: a forged session cookie such as `__proto__` was accepted on some pages (`server/store/sessionStore.ts`), the viewer's Jellyfin token reached the browser in playlists, and error pages showed internal file paths (`server/middleware/requestSafety.ts`).
  - Nobody is signed out when Jellyfin restarts, or when the same person signs in on a second device. Every sign-in has its own Jellyfin device id.
  - Saved files are written in one step and damaged ones are kept as `*.damaged` (`server/store/jsonFile.ts`).
  - Schedule dates use the viewer's time zone instead of the server's (`formatAirDate` in `src/utils/format.ts`).
- **NixOS server (#68):** `flake.nix` and `nix/` let anyone host the server on NixOS. The guide is in `docs/DEPLOYMENT.md`.
  - Services enabled in the same NixOS configuration are found with their API keys. Services elsewhere are entered by hand.
  - `mieru-stream-keys` (in `nix/module.nix`) copies the keys to `/run/mieru-stream`, because only each service can read its own.
  - CI starts two virtual machines with the real services (`nix/test.nix`). `nix flake update` moves to newer service versions.
  - The qBittorrent line on the System page only mentions Gluetun when the VPN is confirmed.
- **Linux desktop app (#66), `v0.3.0`:** AppImage and `.deb`, set up in `src-tauri/tauri.linux.conf.json`.
  - There is no `.rpm`: Fedora ships without H.264 and HEVC, so most videos would not play. The AppImage includes the codecs and works there.
  - The AppImage changes library paths for itself. `leave_bundle` in `external_players.rs` removes them before starting MPV or Syncplay.
  - Fullscreen in the desktop app no longer shows the menus on top of the video. This also affected Windows (`.window-fullscreen` in `src/index.css`).
- **NixOS desktop app (#67):** `nix run github:nell-otsuka/Mieru-Stream` starts it. It is the default package in `flake.nix`, built from `src-tauri` by `nix/desktop.nix`.
  - It does not need the server package. CI opens it in a virtual machine and connects it to a server (`nix/desktop-test.nix`).
- **Up Next:** removed from the Syncplay panel. It only listed other titles of the same collection.
- **Finished downloads:** `server/services/importWatcher.ts` refreshes Jellyfin after every import. The message Sonarr and Radarr send by themselves does nothing for the first title of an empty library.
- **Cancel and delete (#97):** `server/services/downloadRemover.ts` holds every removal.
  - Cancel removes the torrents of that download and the episodes that were added from them. Other seasons and earlier downloads stay.
  - The app sends the season and the torrent it was showing, so a download that finishes during the click is still removed.
  - Try Another Release blocks the current release and searches that season only.
  - Deleting a season or a title asks first (`ConfirmDialog.tsx`), and also removes its torrents.
- **Seasons (#90):** seasons come from Seerr with its TVDB provider, the numbering Sonarr and the files use.
  - The System page offers the change while Seerr still uses TMDB for series or anime.
  - Download on a series with several seasons opens `SeasonPickerModal.tsx`. Nothing requests all seasons by default anymore.
- **Download rework (#91 to #96):** the app searches, chooses, downloads and imports by itself. Sonarr and Radarr only read names, hold the library and fetch new episodes.
  - `releaseSearch.ts` asks every Prowlarr site at once and only keeps releases of the right title. The first results arrive within seconds.
  - `releaseRanking.ts` holds the rules for the best choice: 1080p, original audio, enough seeders, fits on the disk, English subtitles first. Pick Release shows everything with clear labels.
  - `torrentInspector.ts` reads the files before anything is downloaded and only downloads the wanted episodes. `libraryImporter.ts` imports every file to its exact episode.
  - `downloadManager.ts` runs the steps and continues after a restart (`server/data/downloads.json`). `downloadOverview.ts` adds what Sonarr and Radarr started by themselves.
  - In the app: `useDownloads.ts` (status), `useReleaseSearch.ts` (live search), `DownloadCard.tsx` (the same card on the title page and the Downloads page).
  - Links from Prowlarr contain its key, so they never leave the server.
  - The top bar fits on a phone now.
  - `docs/DEPLOYMENT.md` lists the download settings for Sonarr, Radarr and Bazarr.

- **PR #103 (#81, #89):** Replaced Settings -> Automatic Downloads with Settings -> General backed by a shared server settings store (`server/store/serverSettingsStore.ts`, `/api/settings/general`). Removed Minimum Seeders from UI/routes/docs while keeping automatic downloads reading Prowlarr's configured seeder floor (`ProwlarrClient.getConfiguredMinSeeders`). Added HeroCarousel auto-rotation (default 8s, configurable or off, staggered pure-opacity fade, preloaded next backdrop, bottom-right locked controls, pause/reset on hover, focus, hidden tab, or reduced motion).
- **PR #104 (#73):** Shared `CastMemberDto` (`name`, `character`, `profile`) across TMDB (`seerrClient.ts`) and Jellyfin (`libraryRoutes.ts`) so cast photos and character names render on Discover and Not Installed titles (`server/__tests__/castFields.test.ts`).
- **PR #105 (#74):** Synced watch progress immediately when leaving the player, switching episodes, or finishing playback (`src/utils/watchProgress.ts`), returned live Jellyfin resume pointers from `/api/library/:jellyfinId/detail`, fixed `VideoViewport` pause cleanup, and launched MPV/Syncplay at `player.currentTime` from the Watch page.
- **PR #106 (#75):** Added `formatDurationMinutes` (`45m`, `1h`, `1h 33m`, `1d 2h`) across the banner, detail page, Resume button, Continue Watching, episode lists, and download ETA. Removed fake `115`/`24` runtime placeholders, hid unknown durations, and added one-time automatic TMDB runtime backfill for saved catalog items.
- **PR #107 (#76):** Scoped Continue Watching and Coming Soon strictly to the active collection (`getContinueWatching`, `getComingSoon`), hid empty sidebar sections and expanded the title grid to full width when both are empty, and separated empty-collection vs filtered no-results states.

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
- **Next: #77** (keep the page, filters and position on refresh). Discover (#78) and page navigation (#79) build on it.
- **#83 before #84:** the fullscreen chat uses the chat component of the new Syncplay panel.
- **Any time:** #80, #82, #85, #86, #87.

## Small Verification / Cleanup Items
- Try the Linux guide on a real Linux host with a real media stack. So far it was checked in containers on Windows, with real Jellyfin, Seerr, Sonarr, Radarr, Prowlarr, Bazarr and qBittorrent but a mock VPN and no graphics card.
- The System page is slightly wider than a phone screen.
- Try the NixOS guide on a real NixOS computer. So far it was only checked in virtual machines, without media files.
- Install desktop `v0.3.0` on a real Windows and a real Linux computer. The Linux app was checked on Ubuntu 24.04 and Fedora in containers without a graphics card: playback, sound, seeking, fullscreen, MPV and changing servers. The Windows installer has not been run yet.
- Open Syncplay from the desktop app against a real room. MPV launch was checked in the real Windows app with a mock Jellyfin. Syncplay is covered by argument tests only.
