# Mieru Stream

Obsidian-minimal all-in-one homeserver media streaming & management client for Jellyfin, Seerr, Sonarr, Radarr, Prowlarr, Bazarr, qBittorrent, Gluetun, Syncplay, and AniList.

## Features
- **Per-Category Libraries:** Dedicated homepages for **Anime** (Series & Movies unified), **Movies**, and **TV Shows** with hybrid **Installed** and **Not Installed (`0 MB`)** server catalog browsing.
- **Integrated Cinema Player:** Built-in modern player with Theater Mode, custom seek/volume controls, keyboard shortcuts (`Space`, `M`, `T`, `F`, `←`/`→`), multi-season episode switching, watched tracking, and native Syncplay party panel — plus optional external `mpv.exe` & `Syncplay.exe` launchers.
- **Multi-User & Role Permissions:** Jellyfin-backed **Admin** vs. **Member** roles, custom display names, avatars, per-user **Accent Colors**, playback preferences, and **AniList** auto-tracking.
- **One-Hit Admin Control:** Admin-only **Discover**, **Downloads** (auto-swap torrent, release picker, cancel & wipe), **Schedule**, and **System** health/VPN/storage management.

## Architecture
```text
src/
├── types/          # Domain interfaces (media, user, ui)
├── utils/          # Pure domain logic (formatting, seasons, filtering) + unit tests
├── hooks/          # Isolated state & side-effect hooks
├── components/
│   ├── ui/         # Reusable presentational primitives
│   ├── layout/     # Shell chrome (Sidebar, TopBar, AccountMenu)
│   └── modals/     # CommandPalette, ReleasePickerModal
├── features/       # Feature views split into small focused components
└── data/           # Mock datasets (replaced by live API services in Phase 2)
```

## Development
```bash
npm install
npm run dev        # http://127.0.0.1:5175
npm run lint       # ESLint
npm run typecheck  # TypeScript strict check
npm run test       # Vitest unit tests
npm run build      # Production bundle
```

See [ROADMAP.md](./ROADMAP.md) for the Phase 2 live backend specification.
