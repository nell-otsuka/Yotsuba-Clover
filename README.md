# Yotsuba Clover

Obsidian-minimal all-in-one homeserver media streaming & management client for Jellyfin, Seerr, Sonarr, Radarr, Prowlarr, Bazarr, qBittorrent, Gluetun, Syncplay, and AniList.

## Features
- **Per-Category Libraries:** Dedicated homepages for **Anime** (Series & Movies unified), **Movies**, and **TV Shows** with hybrid **Installed** (live Jellyfin) and **Not Installed (`0 MB`)** shared server catalog browsing.
- **Integrated Cinema Player:** Built-in `hls.js` + Direct Play web player with Theater Mode, custom seek/volume controls, keyboard shortcuts (`Space`, `M`, `T`, `F`, `←`/`→`), multi-season episode switching, real audio/subtitle tracks, Intro Skipper support, live Jellyfin progress sync, and native WebSocket ↔ TCP/TLS Syncplay bridge. The desktop app can also open videos in MPV or Syncplay on your own computer.
- **Multi-User Roles:** Jellyfin-backed **Admin**, view-only **Moderator**, and **Watcher** roles that Admins can switch in Settings, custom display names, avatars synced to Jellyfin, per-user **Accent Colors**, playback preferences, and automatic **AniList** GraphQL scrobbling.
- **One-Hit Admin Control:** Live **Discover** (Seerr/TMDB), **Downloads** (one click picks the best 1080p release with original audio, or choose one yourself from a list that says what is inside, and follow every step until it is ready to watch), **Schedule** (Sonarr/Radarr calendar), and **System** (all 8 container health probes, live disk space, 1-click **Switch VPN Node**, **Force Jellyfin Scan**, **Sync Prowlarr Indexers**, and **Bazarr EN Subtitles**).

## Architecture
```text
server/
├── config.ts       # Runtime ports, local service URLs & Syncplay defaults
├── middleware/     # HttpOnly session cookie & role guards
├── store/          # Persistent JSON stores (sessions, user prefs, Not Installed catalog)
├── services/       # Jellyfin, Seerr, Arr (Sonarr/Radarr/Prowlarr/Bazarr), qBit, System, Syncplay bridge, AniList
│   └── downloads/  # Release search, choice, download, import and status
└── routes/         # Thin REST endpoints under /api/*

src/
├── api/            # Typed frontend API clients
├── types/          # Domain interfaces (media, user, ui)
├── utils/          # Pure domain logic (formatting, seasons, filtering) + Vitest unit tests
├── hooks/          # Isolated state & side-effect hooks
├── components/     # Reusable UI primitives, layout chrome, modals
└── features/       # Modular feature views (auth, home, detail, watch, discover, downloads, schedule, system, settings)
```

## Self-Hosting Quickstart (60 Seconds)
Only **Jellyfin** is required to sign in, browse libraries, stream, use Syncplay, and scrobble AniList. Seerr, Sonarr, Radarr, Prowlarr, Bazarr, qBittorrent, and Gluetun are optional Admin integrations.

Pick one way to install the server:

- **Docker:** `docker run -d -p 5175:5175 -e JELLYFIN_URL=http://your-jellyfin:8096 ghcr.io/nell-otsuka/yotsuba-clover`. For a full setup with your media stack, see [Docker Compose](docs/DEPLOYMENT.md#docker-compose).
- **Download:** get `yotsuba-clover-server-<version>.tar.gz` from [Releases](https://github.com/nell-otsuka/Yotsuba-Clover/releases/latest). It only needs Node.js 22:
  ```bash
  tar -xzf yotsuba-clover-server-*.tar.gz && cd yotsuba-clover-server-*/
  cp .env.example .env    # Set JELLYFIN_URL (and optional *Arr URLs/keys)
  node dist-server/index.js
  ```
- **From source:**
  ```bash
  git clone https://github.com/nell-otsuka/Yotsuba-Clover.git
  cd Yotsuba-Clover
  cp .env.example .env
  npm install
  npm run build
  npm start
  ```

Then open `http://<server-address>:5175` and sign in with your Jellyfin account.

If you use Seerr, open **System** once after the setup. When Seerr counts seasons differently than Sonarr, the page shows a button that fixes it.

For downloads, see [Download settings](docs/DEPLOYMENT.md#download-settings).

To keep it running after a restart, see [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) for NixOS, Linux (systemd), Docker Compose and Windows.

## Running in Dev Mode
```bash
npm install
npm run dev:server  # Express API + WebSocket bridge on http://127.0.0.1:5176
npm run dev         # Vite frontend on http://127.0.0.1:5175 (proxies /api + WS)
```

## Desktop App (Tauri v2 Client)
Opens any Yotsuba Clover server in its own window, and can start MPV and Syncplay on your computer. Download it from [Releases](https://github.com/nell-otsuka/Yotsuba-Clover/releases/latest):
- **Windows:** run the `.exe` installer.
- **Linux:** allow the `.AppImage` to run (`chmod +x`), then open it. It includes all video formats, so it is the best choice for most systems.
- **Ubuntu and Debian:** install the `.deb` if you prefer an installed app.
- **NixOS:** run `nix run github:nell-otsuka/Yotsuba-Clover`, or [install it](#nixos).

To build it yourself:
```powershell
npm run tauri:dev    # Launch desktop app in dev mode
npm run tauri:build  # Build the installers for your system
```

Pushing a version tag (e.g. `v0.4.0`) triggers [`.github/workflows/release.yml`](.github/workflows/release.yml). It publishes the Docker image, the server download and the Windows and Linux apps on GitHub Releases.

### NixOS
With `yotsuba-clover.url = "github:nell-otsuka/Yotsuba-Clover"` in the inputs of your system `flake.nix`, add this to `modules`:
```nix
{ environment.systemPackages = [ yotsuba-clover.packages.x86_64-linux.default ]; }
```
MPV and Syncplay are found when they are installed on the system. To host the server on NixOS, see [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md#nixos).

## Verification
```bash
npm run lint       # ESLint
npm run typecheck  # Frontend + Server strict TypeScript
npm run test       # Vitest unit tests (client + server)
npm run build      # Full frontend + backend production build
```
