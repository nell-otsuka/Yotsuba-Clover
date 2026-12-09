# Mieru Stream — Phase 2 Implementation Roadmap

Everything below is designed & mocked in the Phase 1 UI prototype (`C:\media-server\mieru-stream`) and ready to wire to the live backend in Phase 2.

---

## 1. Backend Architecture
A lightweight local **Node.js API + WebSocket server** (`server/`) running alongside the React frontend (served as one app on a single port, e.g. `:5175` or Docker container + local helper). Keeps all API keys (`Jellyfin`, `Sonarr`, `Radarr`, `Prowlarr`, `Bazarr`, `Seerr`, `qBittorrent`, `AniList`) strictly server-side.

---

## 2. Accounts, Roles & Per-User Data
- **Auth via Jellyfin (`POST /Users/AuthenticateByName`):** Real login/logout, passwords, and `IsAdministrator` role check.
- **Role Permissions:**
  - **Admin:** Full access — `Anime`, `Movies`, `TV Shows`, `Schedule`, `Discover`, `Downloads`, `System`, `Settings (All)`, Download / Request, Free Disk Space, Cancel & Wipe, Replace Release, Switch VPN.
  - **Member (Watchers Only):** `Anime`, `Movies`, `TV Shows`, `Schedule`, `Settings (Personal)` only. Watchers can browse & watch Installed titles, join Syncplay, set Accent Color/Avatar/Display Name, and link AniList — zero download, request, Discover, or server-management controls.
- **Per-User Profile Store (`data/users.json`, keyed by Jellyfin `userId`):**
  - Custom **Display Name** (independent from Jellyfin login `@username`)
  - **Avatar upload** → pushed natively to Jellyfin (`POST /Users/{id}/Images/Primary`)
  - **Accent Color**, default home tab, playback/subtitle preferences
  - Personal **Syncplay** config, external `.exe` paths, and **AniList** OAuth token

---

## 3. Shared Server Library (All Users)
- **Installed:** Downloaded files indexed in Jellyfin (`anime` + `anime-movies` merged in UI under `Anime`, `movies` under `Movies`, `tv` under `TV Shows`).
- **Not Installed (0 MB):** Admin-curated titles (added from `Discover` without downloading) stored in `data/catalog.json` with cached TMDB metadata/posters so **every user** sees them in `Anime`/`Movies`/`TV` and can download/request them when wanted. No separate "My List / Watchlist" feature.

---

## 4. Integrated Web Player (Primary)
- **Video Streaming:** Direct Play / HLS stream from Jellyfin (`NVENC` hardware transcoding fallback only when codec isn't browser-native).
- **Styled Anime Subtitles:** Bundle **`jassub`** (WebAssembly `libass`) so embedded `.ass` anime subtitles render with original fonts, signs, and positioning directly inside the browser player.
- **Live Watch Progress & Intro Skip:**
  - Reports playback position (`POST /Sessions/Playing/Progress`) to Jellyfin every 5s + on pause/close.
  - Pulls chapter/intro timestamps from Jellyfin's **Intro Skipper** plugin for the floating **Skip Intro** pill and Auto-Skip setting.
  - Persists watched state (`✓ Watched`) and cross-season `Prev` / `Next` navigation.

---

## 5. Syncplay Integration
- **Built-in Web Player Syncplay (Native Protocol):**
  - ~150-line Node.js **WebSocket ↔ Syncplay TCP/TLS bridge** connecting directly to the user's Syncplay server (`syncplay.example.ts.net:8999`).
  - Speaks native Syncplay JSON (`Hello`, `TLS`, `Set`, `State`, `List`, `Chat`) so friends on normal `Syncplay.exe + mpv.exe` join the exact same room seamlessly.
- **External Add-ons (`mpv.exe` & `Syncplay.exe`):**
  - Each user can configure their own `mpv.exe` and `Syncplay.exe` paths in **Settings → Syncplay & External**.
  - On the host PC, the local Node backend spawns the configured `.exe` directly with Jellyfin stream URL + IPC progress tracking (`mpv-cast.js`).
  - *Note for remote friends:* Browser security blocks web pages from launching local `.exe` files on another PC; remote users either use the **built-in Web Player + Syncplay** (zero install) or an optional tiny local companion helper.

---

## 6. AniList Auto-Tracking
- **Per-User OAuth2 Login:** Each user links their own AniList account in **Settings → AniList Tracking**.
- **Automatic Scrobbling:**
  - Maps Jellyfin/TMDB anime IDs → AniList Media IDs (via Jellyfin's AniList provider ID or Fribb/anime-lists ID map).
  - When playback crosses the user's threshold (default `85%`), fires an AniList GraphQL `SaveMediaListEntry` mutation updating episode `progress` and `CURRENT`/`COMPLETED` status automatically — works for **both** the Integrated Web Player and External MPV.

---

## 7. One-Hit `*Arr` & Homeserver Control (Admin)
- **Discover (Admin-only):** Live TMDB + Seerr search/trending, 1-click **Add to Library (0 MB)** or **Download 1080p** / **Pick Release**.
- **Per-Season & Per-Title Controls:**
  - **Download Season X:** Monitors & triggers Sonarr `SeasonSearch` for only that season.
  - **Pick Release / Replace Release:** Live Prowlarr/Sonarr/Radarr interactive release search with TRaSH score, seeders, size, and 1-click grab.
  - **Free Space / Free Season X:** Deletes files via Sonarr/Radarr API (`deleteFiles=true`), refreshes Jellyfin, and keeps the title in the shared library as **Not Installed (`0 MB`)**.
- **Downloads Queue:** Live polling of qBittorrent + Sonarr/Radarr queue (`%`, MB/s, ETA, seeds) with 1-click **Auto-Swap Faster Torrent** (blocklist + re-search) and **Cancel & Wipe** (reuses existing `cancel-sync.js` logic to purge torrent, partial files, and Arr entry).
- **Schedule:** Live Sonarr + Radarr calendar feed with Auto-Grab monitoring toggle.
- **System:** Live Docker/HTTP health checks for all 8 services, real `C:` drive free/used space, 1-click **Switch VPN Node** (`docker compose restart gluetun qbittorrent`), **Force Jellyfin Scan**, **Sync Prowlarr Indexers**, and **Fetch EN Subtitles** via Bazarr API.
