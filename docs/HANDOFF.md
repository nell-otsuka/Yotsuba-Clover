# Project Handoff & Live State

> Updated: 2026-12-14 | Latest change on `main`: PR #227 | Release: `v0.4.0` (server image, server download, desktop apps) | Tests: `494/494` Vitest, `9/9` desktop (`cargo test`)

## Current State
- The app is now called Yotsuba Clover (issue #199, PR #200 and #201). The repo is `nell-otsuka/Yotsuba-Clover`, the sign-in cookie is `yotsuba_session`, the desktop app id is `com.yotsubaclover.desktop` (it installs as a new app), and new downloads use the qBittorrent category `yotsuba`.
- Settings > General > Subtitles holds the OpenSubtitles.com account (PR #198). Set `OPENSUBTITLES_API_KEY` in `.env` so a login is checked before it is saved.
- No open issues. The live server on `:5175` runs the latest build.
- Watch party sync was rebuilt on the official Syncplay client rules (issue #213, PR #218):
  - `server/services/syncplay/syncClient.ts` holds the rules: the room follows the slowest person, whoever is ahead slows to 0.95x after 1.5 s and jumps back after 4 s, nobody speeds up.
  - `server/services/syncplay/syncSession.ts` speaks the protocol (ignoringOnTheFly handshake, ping and message age, browser round trip). `server/services/syncplayBridge.ts` is transport only.
  - The page reports its real position every 0.5 s with the number of the last command it followed (`src/hooks/useSyncplay.ts`). The old bridge echoed the last click, which made one person loop a few seconds.
  - `server/__tests__/helpers/syncplaySimulation.ts` ports the Syncplay server's room logic and runs players with network delays in simulated time. Every change was also checked against the real Syncplay server.
- Watch party features, each its own PR:
  - #214 / PR #219: a video stuck loading for over 1 s pauses the room ("Waiting for X to load") until it can play.
  - #215 / PR #220: chat notices for others' pause, resume, jump, join and leave.
  - #216 / PR #222: picking an episode moves everyone in the room to it; another title shows "X is watching ...".
  - #217 / PR #221: someone leaving during playback pauses everyone left.
  - People on this server share `server/services/syncplay/partyBoard.ts` for loading and episode picks, since the Syncplay protocol cannot carry them.
- Watch party rooms (issue #224, PR #225): anyone starts a room from the player, the top bar and player list open rooms (`GET /api/watch-parties`), and Join opens the room's title and episode. The room owns what plays (`server/services/syncplay/partyBoard.ts`). There is no room field in Settings.
- Readiness and panel (issue #226, PR #227): anyone not ready pauses the room and locks Play (`enforceReady` in `syncSession.ts`). Someone in the app pauses for themselves; for Syncplay program users, those in the app do it. The side panel and fullscreen chat share `src/features/watch/SyncplayRoomHeader.tsx`.
- The Syncplay program marks people not ready by default, so joining from it pauses the room until they click ready.
- Also shipped since PR #201: wider panels beside posters (PR #204), player and detail layouts from 768 px (PR #206), avatars in the watch party bar (PR #210), arrow key seeks sync (PR #211), play locked until everyone is ready (PR #212).
- Known: below about 774 px wide the header account button overflows by about 6 px.
- Latest batch (PR #185 - #195, issues #176 - #184 and #186):
  - Popups lock the page behind them (`src/hooks/useScrollLock.ts`).
  - Release cards show the upload date (`Release.uploadedAt`).
  - Download Season buttons removed. The title page Download opens Pick Release on the picked season tab.
  - Discover search sits at the end of the filter row (`MediaFilterBar` `trailing`).
  - Details in the player steps back or replaces, never pushes (`goUpTo` in `src/hooks/useRouter.ts`, `src/utils/historyEntry.ts`).
  - Cast lists each person once (`server/services/castList.ts`).
  - Scroll rows can be dragged (`src/hooks/useDragScroll.ts`), and their fades and arrows ease (`.scroll-row-fade` in `src/index.css`).
  - Series sizes come from one episode query per library (`server/services/seriesSize.ts`), so System > Largest Media is complete.
  - Watch Party chat is left aligned with avatar, name and time (`src/utils/chat.ts`). The bridge maps chat names to signed-in users (`server/services/chatNames.ts`).
  - Series Resume buttons show the time, like "Resume Episode 3 (14m)".
- Bazarr: automatic subtitle sync is on (`subsync.use_subsync`). The Taxi Driver subtitle was synced (it was 4.1 s early); Rocky was already in time. OpenSubtitles.com is not added yet: the owner creates the account and enters it in Bazarr.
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
  - `yotsuba-clover-keys` (in `nix/module.nix`) copies the keys to `/run/yotsuba-clover`, because only each service can read its own.
  - CI starts two virtual machines with the real services (`nix/test.nix`). `nix flake update` moves to newer service versions.
  - The qBittorrent line on the System page only mentions Gluetun when the VPN is confirmed.
- **Linux desktop app (#66), `v0.3.0`:** AppImage and `.deb`, set up in `src-tauri/tauri.linux.conf.json`.
  - There is no `.rpm`: Fedora ships without H.264 and HEVC, so most videos would not play. The AppImage includes the codecs and works there.
  - The AppImage changes library paths for itself. `leave_bundle` in `external_players.rs` removes them before starting MPV or Syncplay.
  - Fullscreen in the desktop app no longer shows the menus on top of the video. This also affected Windows (`.window-fullscreen` in `src/index.css`).
- **NixOS desktop app (#67):** `nix run github:nell-otsuka/Yotsuba-Clover` starts it. It is the default package in `flake.nix`, built from `src-tauri` by `nix/desktop.nix`.
  - It does not need the server package. CI opens it in a virtual machine and connects it to a server (`nix/desktop-test.nix`).
- **Up Next:** removed from the Syncplay panel. It only listed other titles of the same collection.
- **Finished downloads:** `server/services/importWatcher.ts` refreshes Jellyfin after every import. The message Sonarr and Radarr send by themselves does nothing for the first title of an empty library.
- **Cancel and delete (#97):** `server/services/downloadRemover.ts` holds every removal.
  - Cancel removes the torrents of that download and the episodes that were added from them. Other seasons and earlier downloads stay.
  - The app sends the season and the torrent it was showing, so a download that finishes during the click is still removed.
  - Try Another Release was removed later (PR #172): Pick Release replaces it.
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
- **PR #113:** Required tracking planned work as GitHub Issues in `AGENTS.md`.
- **PR #115 (#114):** Replaced the `M` monogram with the four-leaf clover icon app-wide (`src/components/ui/BrandIcon.tsx`, `src/utils/brandIcon.ts`), synced the browser tab favicon to each user's accent color, and regenerated all Tauri desktop bundle icons (`src-tauri/icons/*`, crimson `#fb7185` on `#08080b`, included `public/` in `nix/server.nix`).
- **PR #116 (#77):** Added full URL routing (`src/utils/routes.ts`, `src/hooks/useRouter.ts`) so every page, title, watch episode, settings section, filter, sort, search query, and page number persists across refresh and browser Back/Forward; restored filters and scroll position on Back; flushed watch progress on `pagehide` and seek; and removed Default Home Tab (`defaultTab`) from the UI and profile schema.
- **PR #117 (#79):** Added shared `Pagination` (`src/utils/pagination.ts`, `src/components/ui/Pagination.tsx`) to collection pages (`COLLECTION_PAGE_SIZE = 60`), instant scroll to grid top, auto-hide on 1 page, full-collection counts, and out-of-range page clamping.
- **PR #118 (#78):** Reworked Discover with shared `MediaFilterBar` (`src/components/ui/MediaFilterBar.tsx`), server-side Seerr genre and sort filtering (`Most Popular`, `Top Rated`, `Newest`), URL-encoded multi-genre params, 500-page TMDB cap, interleaved anime TV+Movie pagination, plain search placeholder, and distinct error state with `Try Again`.
- **PR #119 (#112):** Extracted subtitle cleanup to `src/utils/subtitles.ts`, unwrapping Aegisub honorific markers (`{**-kun}` -> `-kun`), stripping all remaining `{...}` ASS tags/comments, and normalizing `\h` / `\N` / `\n`.
- **PR #120 (#109, #110, #111):** Persisted player volume and mute state (`src/utils/playerVolume.ts`), added hold-Spacebar (`>= 220ms`) temporary 2x playback speed with top-center pill, and locked playback speed to 1x (hiding Speed menu and disabling 2x hold) while connected to Syncplay.
- **PR #121 (#82):** Added shared `MediaMetaBar` (`src/components/ui/MediaMetaBar.tsx`), upgraded the Watch page title and episode details section (larger cover, full description, metadata bar, genres, Prev/Next), and removed Lights Off.
- **PR #122 (#80):** Added shared `ScrollRow` (`src/components/ui/ScrollRow.tsx`) with dynamic edge fades, Prev/Next buttons, and up to 12 items for Cast and More Like This on the Detail page.
- **PR #123 (#85):** Removed quick actions from search (`CommandPalette.tsx`), removed `"actions"` from placeholder, removed play icon from Installed badge, and aligned status badges to uniform width.
- **PR #124 (#87):** Sorted accounts by role (Admin -> Moderator -> Watcher) then display name (`src/utils/roles.ts`) and displayed `@username` handles in lowercase across user views.
- **PR #125 (#83):** Reworked `SyncplayPanel.tsx` (clean pre-join screen, compact connected header with `Ready`/`Not Ready` and `Leave`, avatar chips showing other titles only when different), extracted shared `SyncplayChat.tsx`, and cleaned technical wording from Syncplay notifications.
- **PR #126 (#84):** Removed floating `Synced` badge, added fullscreen-only toolbar Chat button with unread dot (`src/utils/syncplayUnread.ts`), and added side-by-side fullscreen Syncplay chat inside the fullscreen player container (closing chat first on `Escape`, preserving messages/unread state across fullscreen toggles).
- **PR #130, #131 (#129), `v0.4.0`:** Every `v*` tag now publishes `ghcr.io/nell-otsuka/yotsuba-clover` (`amd64` and `arm64`, tags `X.Y.Z`, `X.Y`, `latest`, public), `yotsuba-clover-server-<version>.tar.gz` (`scripts/package-server.sh`, needs only Node.js 22), the desktop apps and `SHA256SUMS`. The release is filled as a draft and only published when all four files are there. README, `docs/DEPLOYMENT.md` and `docker-compose.example.yml` start with the image and the download. The server reads its version from `package.json` (`server/version.ts`). The download manager tests mock the free disk space.
- **PR #134:** Deleted titles keep their TMDB pictures in the catalog.
- **PR #142, #143 (#138, #139):** Switching episodes keeps the saved position and the saved volume; episode controls moved to the player's top bar.
- **PR #147 (#135, #140, #141):** Subtitle size and Keep honorifics settings (Playback settings and the player's subtitle menu), subtitles sized from the picture, and screenshots (copied to the clipboard; the desktop app can also save them to a folder, `src-tauri/src/screenshots.rs`).
- **PR #148 (#146):** AniList never moves an entry backwards. `server/services/anilistProgress.ts` (`planAniListUpdate`) reads the entry first and only sends fields that move forward. Completed entries are never touched.
- **PR #150 (#149):** AniList matches are visible and fixable per user. `server/services/anilistMatcher.ts` decides sure matches (name, year and kind agree, no tie). Unsure matches are never synced until confirmed in the player's `AniListPanel` (Confirm, Change, Don't sync this title). Settings -> AniList Tracking lists saved matches. The server only writes for a saved match (`/api/anilist/scrobble`).
- **PR #151 (#144):** Watch progress has one confirmed source. `server/services/watchState.ts` holds the rule (a saved position means in progress, rewatches included; a series resumes at its most recently played episode). A stop answers with what Jellyfin saved, which replaces the local guess, and `src/utils/watchSaveGuard.ts` keeps reloads from overwriting newer progress. Continue Watching is sorted by last played. Note: Jellyfin does not keep a position for videos shorter than its minimum resume duration (5 minutes by default).
- **PR #152 (#145):** Theater mode shows the show info and the Episodes / Syncplay pane side by side under the player. The player keeps its place in the page, so switching never restarts the video.
- **PR #158 (#153):** Bazarr's empty 204 reply after starting a subtitle search no longer fails as JSON (`server/services/arrRequest.ts`).
- **PR #159, #161 (#157):** The AniList panel is a thin grip at the top center of the player that grows into the panel on hover and fades with the controls. The grip is amber when a match needs confirming.
- **PR #160, #163 (#156, #162):** Openings and endings. `pickSkipSegments` in `server/services/chapterSegments.ts` prefers chapters named OP / ED, then Jellyfin's segments (the song-length one when there are several, so a prologue named Intro is not taken), then loose names. The player (`src/utils/skipSegments.ts`) skips an opening or ending every time playback is inside it; after an automatic skip, Unskip goes back and stops skipping that part only until reload. An ending at the end of the file goes to the next episode. The setting is now `autoSkipSegments` ("Skip openings and endings"), migrated from `autoSkipIntro`. Skip buttons sit above the controls bar.
- **PR #163, #166 (#162, #165):** Hold Space for 2x works again, also from pause (play on press, 2x while held). The keyboard listener in `usePlayer.ts` reads callbacks from refs so it is never restarted during playback. The title under the player is only as wide as its text.
- **PR #164 (#154):** Replace Subtitle in the player's subtitle menu (admins). `BazarrClient.replaceEnglish` blacklists the downloaded English subtitle (provider and id from Bazarr's history, path from the real file, since history paths can differ) and Bazarr downloads another one. `docs/DEPLOYMENT.md` lists the Bazarr settings. Not run against the live Bazarr yet.
- **PR #127 (#86):** Replaced developer jargon, service names, and notes in parentheses with plain words across everyday screens and notifications, unified Detail page Storage text color, and removed the static `1x auto-move active` note from System storage.

- **PR #171 (#168):** Releases rank by seeders inside the hard rules. Over 10 GB per episode or 40 GB per movie goes below every normal-sized release (`releaseRanking.ts`).
- **PR #172 (#169, #170):** No automatic pick anywhere.
  - Every Download button opens Pick Release. The automatic pick, the season picker and Try Another Release are gone. Retry downloads the same release again.
  - Best choice uses the same card as the list (`ReleaseRow` with `isBest`), and every card shows the full release name.
  - An airing season has an episode selector with the aired episodes, starting with the first one neither downloaded nor downloading (`listAiredEpisodes`, `pickStartEpisode` in `src/utils/seasons.ts`).
  - Episodes of one season download side by side. A download record keeps its `episodes`; only downloads that share episodes clash (`sharesEpisodes` in `downloadManager.ts`).
- **PR #174 (#173):** "A better version needs X GB, Y GB is free." is back, as a line on the Best choice card (`describeMissingSpace`).

## Desktop Releases
- Set the version in `package.json`, `package-lock.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml` and `src-tauri/Cargo.lock`, merge, then push a matching `v*` tag. `.github/workflows/release.yml` does the rest.
- `v0.4.0` was installed from the published files on a throwaway setup: the image through the documented Compose steps and the download in a clean Node.js 22 container both signed in to a fresh Jellyfin, and all checksums matched. The `arm64` image was not started (this host cannot run ARM containers), but its build ran commands inside it.

## Role System Reference
- **Admin (`admin`):** sees and does everything. Always follows Jellyfin `Policy.IsAdministrator`.
- **Moderator (`moderator`):** sees every admin page, changes nothing. Stored as `role` in `server/data/users.json`.
- **Watcher (`member`):** no admin pages.
- Admins change other users' roles in Settings -> Users & Permissions (`PATCH /api/users/:userId/role`). The server applies it to live sessions immediately. An open page shows it after a reload.
- **Server guards (`server/middleware/auth.ts`):** `requireAdminOrMod` on admin GET routes, `requireAdmin` on mutations.
- **Frontend (`src/utils/roles.ts`):** `canViewAdmin` controls visibility, `isAdmin` controls actions.
- **Tests:** `server/__tests__/roles.test.ts`.

## Next Up (Tracked in GitHub Issues)
- Nothing open. Add OpenSubtitles.com in Bazarr once the owner has an account, then try Replace Subtitle on a title whose subtitle is wrong.

## Small Verification / Cleanup Items
- The Madoka Magica entry on the owner's AniList was downgraded by the old sync before #148 and has to be set back to Completed by hand on AniList.
- Screenshot saving to a folder in the desktop app was not run by hand yet.
- Try the Linux guide on a real Linux host with a real media stack. So far it was checked in containers on Windows, with real Jellyfin, Seerr, Sonarr, Radarr, Prowlarr, Bazarr and qBittorrent but a mock VPN and no graphics card.
- The System page is slightly wider than a phone screen.
- Try the NixOS guide on a real NixOS computer. So far it was only checked in virtual machines, without media files.
- Install desktop `v0.4.0` on a real Windows and a real Linux computer. The Linux app was checked on Ubuntu 24.04 and Fedora in containers without a graphics card: playback, sound, seeking, fullscreen, MPV and changing servers. The Windows installer has not been run yet.
- Open Syncplay from the desktop app against a real room. MPV launch was checked in the real Windows app with a mock Jellyfin. Syncplay is covered by argument tests only.
