<div align="center">
  <img src="public/favicon.svg" alt="Yotsuba Clover" width="72" height="72" />
  <h1>Yotsuba Clover</h1>
  <p>
    <strong>One interface for Jellyfin, Syncplay, AniList, and the *arr stack.</strong><br />
    Browse, request, download, manage subtitles, and watch together from a single web or desktop app.
  </p>

  <p>
    <a href="#quick-start">Quick Start</a> &middot;
    <a href="#integrations">Integrations</a> &middot;
    <a href="docs/DEPLOYMENT.md">Deployment Guide</a> &middot;
    <a href="https://github.com/nell-otsuka/Yotsuba-Clover/releases">Releases</a>
  </p>

  <p>
    <a href="https://github.com/nell-otsuka/Yotsuba-Clover/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/nell-otsuka/Yotsuba-Clover/ci.yml?branch=main&style=flat-square&label=CI" alt="CI" /></a>
    <img src="https://img.shields.io/badge/status-alpha-f59e0b?style=flat-square" alt="Alpha" />
    <a href="https://github.com/nell-otsuka/Yotsuba-Clover/releases"><img src="https://img.shields.io/github/v/release/nell-otsuka/Yotsuba-Clover?include_prereleases&sort=semver&style=flat-square" alt="Latest Release" /></a>
    <a href="https://github.com/nell-otsuka/Yotsuba-Clover/pkgs/container/yotsuba-clover"><img src="https://img.shields.io/badge/docker-ghcr.io-2496ED?style=flat-square&logo=docker&logoColor=white" alt="Docker GHCR" /></a>
    <a href="docs/DEPLOYMENT.md#nixos"><img src="https://img.shields.io/badge/NixOS-flake-5277C3?style=flat-square&logo=nixos&logoColor=white" alt="NixOS Flake" /></a>
    <img src="https://img.shields.io/badge/desktop-Windows%20%7C%20Linux-111827?style=flat-square&logo=tauri&logoColor=FFC131" alt="Desktop" />
  </p>
</div>

> **Alpha:** Yotsuba Clover is in active alpha development. Core features are usable day-to-day, but expect rough edges and occasional breaking changes to UI, settings, or Syncplay behavior between releases.

<p align="center">
  <img src="docs/images/hero.png" alt="Yotsuba Clover Library" width="100%" />
</p>

## Overview

Yotsuba Clover runs as a self-hosted server in front of **Jellyfin** and optionally connects to your existing **Seerr, Sonarr, Radarr, Prowlarr, Bazarr, qBittorrent, Gluetun, Syncplay, and AniList** setup.

- **Only Jellyfin is required.** Other integrations are optional and unlock their corresponding views when configured. Everything else stays hidden.
- **No lock-in.** Media, users, and automation stay in your standard Jellyfin and `*arr` containers.
- **Browser or desktop.** Use any browser, or install the Tauri v2 desktop app (Windows / Linux) for IPC-controlled MPV playback and local screenshots.

## Features

<table>
  <tr>
    <td width="50%" valign="top">
      <strong>Playback</strong>
      <ul>
        <li>Direct Play and HLS streaming backed by Jellyfin</li>
        <li>Trickplay seekbar previews and chapter / MediaSegments intro &amp; outro skip</li>
        <li>Full-viewport subtitles, Document Picture-in-Picture, and in-player screenshots</li>
        <li>Optional desktop MPV playback over IPC with watch-party sync</li>
      </ul>
    </td>
    <td width="50%" valign="top">
      <strong>Syncplay Watch Parties</strong>
      <ul>
        <li>App-wide WebSocket-to-TCP/TLS bridge compatible with standard Syncplay desktop clients</li>
        <li>Internal and external rooms (custom server, room, and password)</li>
        <li>Ready checks, buffer auto-pause, and episode-follow sync</li>
        <li>Per-mode video chat overlays, sound alerts, per-user colors, and synced pop-out chat</li>
      </ul>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <strong>Library, Artwork &amp; Subtitles</strong>
      <ul>
        <li>Anime, Movie, and TV libraries with URL-persisted filters and sorting</li>
        <li>Persistent custom Cover &amp; Background artwork (including uninstalled library items)</li>
        <li>Bazarr Subtitle Picker &amp; Manager with live provider status and batch season/series visibility toggles</li>
        <li>Preserved Date Added across movie release replacements</li>
      </ul>
    </td>
    <td width="50%" valign="top">
      <strong>Discover, Downloads &amp; System</strong>
      <ul>
        <li>Seerr discovery and requests + Prowlarr interactive release picker</li>
        <li>Unified qBittorrent, Sonarr, and Radarr queue, schedule, and release replacement</li>
        <li>Per-user AniList OAuth2 linking and episode progress sync</li>
        <li>Marks what your AniList says you have seen, also for later downloads</li>
        <li>Rewatches with their own progress, in step with Rewatching on AniList</li>
        <li>Jellyfin-backed Admin / Moderator / Watcher roles, container health, storage breakdown, and Gluetun VPN node switching</li>
      </ul>
    </td>
  </tr>
</table>

## Gallery

<table>
  <tr>
    <td width="33%" align="center">
      <img src="docs/images/detail.png" alt="Title Detail and Episodes" width="100%" /><br />
      <sub><strong>Title Detail &amp; Episodes</strong></sub>
    </td>
    <td width="33%" align="center">
      <img src="docs/images/discover.png" alt="Discover and Requests" width="100%" /><br />
      <sub><strong>Discover &amp; Requests</strong></sub>
    </td>
    <td width="33%" align="center">
      <img src="docs/images/system.png" alt="System Dashboard" width="100%" /><br />
      <sub><strong>System &amp; VPN Dashboard</strong></sub>
    </td>
  </tr>
</table>

## Integrations

| Service | Required | Role |
| --- | :---: | --- |
| **Jellyfin** | Yes | Libraries, authentication, streaming, transcoding, Trickplay, chapters |
| **Seerr** | No | Discovery, TMDB metadata, and media requests |
| **Sonarr / Radarr** | No | Series, anime, and movie automation and release calendar |
| **Prowlarr** | No | Indexer search and interactive release picker |
| **Bazarr** | No | Subtitle search, downloads, and OpenSubtitles.com account setup |
| **qBittorrent** | No | Download queue and torrent management |
| **Gluetun** | No | VPN status and node switching |
| **Syncplay** | No | Watch parties across web, MPV, and external Syncplay clients |
| **AniList** | No | Per-user anime progress tracking |

Anime on AniList, TheTVDB and TMDB are linked with [anibridge-mappings](https://github.com/anibridge/anibridge-mappings) (MIT).

## Quick Start

Full deployment guides (Docker Compose, NixOS, systemd, Windows Task Scheduler) are in [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

### Docker Compose

Multi-arch images (`linux/amd64`, `linux/arm64`) are published to `ghcr.io/nell-otsuka/yotsuba-clover:latest`.

```bash
cp .env.example .env
cp docker-compose.example.yml docker-compose.yml
# Edit the line marked CHANGE in docker-compose.yml
docker compose up -d
```

Then open `http://<your computer>:5175` and sign in with a Jellyfin admin account. The first time, it asks where Jellyfin is when it cannot reach it, finds the services that run nearby, and asks which library is which, the subtitle language and the download quality. All of it can be changed later in Settings.

### NixOS

```nix
services.yotsuba-clover = {
  enable = true;
  openFirewall = true;
};
```

Services running on the same NixOS host are detected automatically. See [docs/DEPLOYMENT.md#nixos](docs/DEPLOYMENT.md#nixos) for the flake input and remote service options.

### Desktop App

Download an installer from [Releases](https://github.com/nell-otsuka/Yotsuba-Clover/releases) or run via Nix:

- **Windows:** `Yotsuba.Clover_<version>_x64-setup.exe`
- **Linux:** `Yotsuba.Clover_<version>_amd64.AppImage` (Ubuntu 24.04, Fedora 40 or newer) or `.deb` (Ubuntu 22.04, Debian 12 or newer)
- **Nix:** `nix run github:nell-otsuka/Yotsuba-Clover`

The app asks when a new version is ready and installs it. With Nix, update the flake instead.

<details>
<summary><strong>Run from source (Node.js 22+)</strong></summary>

```bash
git clone https://github.com/nell-otsuka/Yotsuba-Clover.git
cd Yotsuba-Clover
cp .env.example .env
npm ci
npm run build
npm start
```

Verify the server:

```bash
curl http://127.0.0.1:5175/api/health
```

</details>

<details>
<summary><strong>Environment variables</strong></summary>

Services can be added, changed and removed in Settings -> Services without a restart. The variables are another way to set them, documented in [`.env.example`](.env.example). The last change wins, in Settings or in `.env`.

| Variable | Default | Description |
| --- | --- | --- |
| `JELLYFIN_URL` | `http://127.0.0.1:8096` | Jellyfin server URL |
| `PORT` / `HOST` | `5175` / `0.0.0.0` | Listen port and bind address |
| `SEERR_URL`, `SONARR_URL`, `RADARR_URL`, `PROWLARR_URL`, `BAZARR_URL`, `QBIT_URL` | - | Addresses of optional services, with matching `*_API_KEY` values. A service without an address is off |
| `QBIT_USERNAME` / `QBIT_PASSWORD` | `admin` / - | Only needed when qBittorrent asks for a login |
| `GLUETUN_URL` / `GLUETUN_API_KEY` | - | Gluetun control server for VPN status without Docker access |
| `SYNCPLAY_SERVER` | - | Syncplay server for watch parties, for example the public `syncplay.pl:8999`. Off when blank |
| `ANILIST_CLIENT_ID` | - | AniList OAuth2 client ID. Off when blank. Settings -> Services shows the redirect URL to enter at AniList |
| `ANILIST_CLIENT_SECRET` | - | Secret of the same client. Lets people sign in on AniList instead of copying a token |
| `OPENSUBTITLES_API_KEY` | - | OpenSubtitles.com app key to verify accounts in Settings |
| `HOMESERVER_ROOT` / `DOCKER_COMPOSE_PROJECT` | cwd / `homeserver` | Service key auto-discovery and VPN node switching |
| `GLUETUN_CONTAINER` / `QBIT_CONTAINER` | `<project>-gluetun-1` / `<project>-qbittorrent-1` | Containers restarted by Reconnect VPN |
| `STORAGE_PATH` | - | Folder or drive for the free space. Sonarr and Radarr are asked when blank |
| `YOTSUBA_DATA_DIR` | `server/data` | Persistent data directory (profiles, artwork, subtitle visibility, state) |

</details>

<details>
<summary><strong>Development &amp; project layout</strong></summary>

```bash
npm run dev          # Vite frontend dev server (port 5175)
npm run dev:server   # Express backend in watch mode (port 5176)
npm run tauri:dev    # Desktop app in dev mode
```

Checks:

```bash
npm run lint && npm run typecheck && npm run test && npm run build
```

```text
src/          React 19 + TypeScript + Tailwind CSS v4 frontend
server/       Express 5 + TypeScript API, Syncplay bridge, and service clients
src-tauri/    Tauri v2 desktop client (server picker, MPV IPC screen, screenshots)
nix/          NixOS server module, desktop package, and VM tests
docs/         Deployment and reference documentation
```

</details>
