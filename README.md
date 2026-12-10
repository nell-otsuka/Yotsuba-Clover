# Mieru Stream

Obsidian-minimal all-in-one homeserver media streaming & management client for Jellyfin, Seerr, Sonarr, Radarr, Prowlarr, Bazarr, qBittorrent, Gluetun, Syncplay, and AniList.

## Features
- **Per-Category Libraries:** Dedicated homepages for **Anime** (Series & Movies unified), **Movies**, and **TV Shows** with hybrid **Installed** (live Jellyfin) and **Not Installed (`0 MB`)** shared server catalog browsing.
- **Integrated Cinema Player:** Built-in `hls.js` + Direct Play web player with Theater Mode, custom seek/volume controls, keyboard shortcuts (`Space`, `M`, `T`, `F`, `←`/`→`), multi-season episode switching, real audio/subtitle tracks, Intro Skipper support, live Jellyfin progress sync, and native WebSocket ↔ TCP/TLS Syncplay bridge — plus optional local `mpv.exe` & `Syncplay.exe` launchers.
- **Multi-User & Watcher-Only Roles:** Jellyfin-backed **Admin** vs. **Watcher-Only Member** roles, custom display names, avatars synced to Jellyfin, per-user **Accent Colors**, playback preferences, and automatic **AniList** GraphQL scrobbling.
- **One-Hit Admin Control:** Admin-only live **Discover** (Seerr/TMDB), **Downloads** (qBittorrent + Sonarr/Radarr auto-swap, release picker, full Cancel & Wipe, per-season Download/Free Space), **Schedule** (Sonarr/Radarr calendar), and **System** (all 8 container health probes, real `C:` drive stats, 1-click **Switch VPN Node**, **Force Jellyfin Scan**, **Sync Prowlarr Indexers**, and **Bazarr EN Subtitles**).

## Architecture
```text
server/
├── config.ts       # Runtime ports, local service URLs & Syncplay defaults
├── middleware/     # HttpOnly session cookie & Admin role guards
├── store/          # Persistent JSON stores (sessions, user prefs, Not Installed catalog)
├── services/       # Jellyfin, Seerr, Arr (Sonarr/Radarr/Prowlarr/Bazarr), qBit, System, Syncplay bridge, AniList
└── routes/         # Thin REST endpoints under /api/*

src/
├── api/            # Typed frontend API clients
├── types/          # Domain interfaces (media, user, ui)
├── utils/          # Pure domain logic (formatting, seasons, filtering) + Vitest unit tests
├── hooks/          # Isolated state & side-effect hooks
├── components/     # Reusable UI primitives, layout chrome, modals
└── features/       # Modular feature views (auth, home, detail, watch, discover, downloads, schedule, system, settings)
```

## Running Locally
```bash
npm install
npm run dev:server  # Express API + WebSocket bridge on http://127.0.0.1:5176
npm run dev         # Vite frontend on http://127.0.0.1:5175 (proxies /api + WS)
```

## Production Mode (Single Port `:5175`)
```powershell
npm run build
.\scripts\start-mieru.ps1
```

## Desktop App (Tauri v2 Client)
Runs Mieru Stream in a standalone, flicker-free obsidian Windows desktop window with a built-in Server Address launcher (zero Node, Rust, or mpv prerequisites for friends):
```powershell
npm run tauri:dev    # Launch desktop app in dev mode
npm run tauri:build  # Build standalone Windows desktop binary & NSIS installer
```

Pushing a version tag (e.g. `v0.1.0`) triggers [`.github/workflows/release.yml`](.github/workflows/release.yml) to build and publish the client-only Windows installer on GitHub Releases.

## Verification
```bash
npm run lint       # ESLint
npm run typecheck  # Frontend + Server strict TypeScript
npm run test       # Vitest unit tests (client + server)
npm run build      # Full frontend + backend production build
```
