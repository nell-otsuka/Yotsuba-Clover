# AGENTS.md - Yotsuba Clover

Repository engineering contract and architectural reference for **Yotsuba Clover**.

## 0. Hard Rules (Never Violate)
1. **NEVER Commit Anything Private (this repository is public):**
   - **NEVER** put private data in any file, test, picture, commit message, branch name, issue, pull request, comment or release: IP addresses, Tailscale or other host names, email addresses, real names, account names of real people, Windows or Linux user names, personal folder paths, passwords, keys, tokens, or what someone watches.
   - This also covers `docs/HANDOFF.md`. Everything about this one computer goes in `CLAUDE.local.md`, which is never committed.
   - Use made-up values instead: `192.0.2.10`, `server.example.com`, `user@example.com`, `C:\Tools`, `Mika`. Pictures only show made-up titles and accounts from `npm run ui-check`.
   - **Turn on the check once per computer:** `git config core.hooksPath .githooks`. It stops every commit whose added lines or message look private (`scripts/check-private.sh`). Put names that only matter to you, such as host and account names, in `.private-words`, one per line. That file is never committed.
   - **Never go around the check** with `--no-verify`. Use a made-up value instead. It cannot read pictures, so look at those yourself.
   - **Before EVERY commit**, still read the whole staged diff.
   - Check the text of issues, pull requests and releases the same way before posting it: `sh scripts/check-private.sh < text.md`.
   - If something private is already public, stop, say so right away in plain words at the top of the message, and fix it before any other work.
2. **Zero AI / Tool Attribution or Mentions:**
   - **NEVER** mention AI, LLMs, assistants, agents, or tool/model names anywhere in git commit messages/trailers (NO `Co-Authored-By:` lines, ever), PR titles/descriptions/comments (NO `Generated with ...` footers, ever), source code, comments, tests, UI copy, README, or docs.
   - Write all commits, PRs, code, and docs cleanly as standard human-authored engineering work.
3. **No Em-Dashes or En-Dashes Anywhere:**
   - **NEVER** use em-dashes (U+2014) or en-dashes (U+2013) anywhere in UI text, API strings, commit messages, PR descriptions, or docs.
   - Only use standard ASCII hyphens (`-`) when a dash is needed.
4. **No Dev-Like Comments in the Interface:**
   - **NEVER** put internal architecture notes, permission specs, or developer-comment phrasing into visible UI subtitles, helper text, tooltips, banners, or empty states (e.g., never write `"Members are Watchers only - only Admins can..."` or `"Read-only mode enforced by backend"`).
   - Keep interface text short, natural, and human. If a section is self-explanatory, omit the subtitle completely.

## 1. Project Overview
Yotsuba Clover is an obsidian-minimal (`#08080b`), all-in-one self-hosted streaming and homeserver management app (Web + Tauri v2 desktop wrapper) unifying:
- **Media & Playback:** Jellyfin (Direct Play + HLS/NVENC transcoding + Trickplay seekbar previews + MKV chapter/MediaSegments OP & ED skip)
- **Discovery & Requests:** Seerr (TMDB metadata, live season/episode hydration, requests)
- **Media Automation:** Sonarr (Anime & TV), Radarr (Movies & Anime Movies), Prowlarr (Indexers), Bazarr (subtitles), qBittorrent (Downloads), Gluetun (ProtonVPN WireGuard)
- **Social & Tracking:** Built-in WebSocket Syncplay bridge (works in browser without Syncplay.exe) + per-user AniList OAuth tracking

## 2. Architecture & Directory Map
- `src/` - React 19 + TypeScript + Tailwind CSS v4 frontend (Vite)
  - `src/api/` - Typed HTTP clients (`authApi`, `libraryApi`, `playbackApi`, `arrApi`, `downloadsApi`, `systemApi`, `anilistApi`)
  - `src/hooks/` - Domain state hooks (`useAccounts`, `useLibrary`, `useDownloads`, `useReleaseSearch`, `usePlayer`, `useSyncplay`, `useSystemState`, `useToasts`, `usePresence`, `useClickOutside`)
  - `src/features/` - Feature modules (`auth`, `home`, `detail`, `watch`, `discover`, `downloads`, `schedule`, `system`, `settings`)
  - `src/components/` - Shared layout (`Sidebar`, `TopBar`, `AccountMenu`), modals (`CommandPalette`, `ReleasePickerModal`), `downloads/` and `releases/` cards, primitives (`PopoverPanel`, `SelectMenu`, `SliderBar`, `ToggleSwitch`, `ToastStack`, `PosterCard`, `UserAvatar`)
  - `src/types/` - Shared frontend types (`user.ts`, `media.ts`, `downloads.ts`, `ui.ts`)
  - `src/utils/` - Pure helpers (`format.ts`, `seasons.ts`, `downloads.ts`, `releases.ts`, `mediaFilters.ts`, `tauriDesktop.ts`)
- `server/` - Express 5 + TypeScript backend (`tsc -p tsconfig.server.json` -> `dist-server/`)
  - `server/routes/` - REST endpoints (`auth`, `user`, `library`, `playback`, `discover`, `downloads`, `schedule`, `system`, `anilist`, `health`)
  - `server/services/` - Upstream clients (`jellyfinClient`, `seerrClient`, `arrClient`, `qbitClient`, `anilistClient`, `systemService`, `syncplayBridge`, `chapterSegments`, `serviceKeyLoader`, `streamTickets`)
    - `server/services/downloads/` - The whole download: `releaseSearch` (Prowlarr), `releaseReader` (names), `releaseRanking` (choice), `torrentInspector` (files), `downloadManager` (steps), `libraryImporter`, `subtitleFollower`, `downloadOverview` (status)
    - `server/services/subtitles/` - Checks subtitles against the sound: `speech` (loudness), `subtitleFit` (comparison), `subtitleGuard` (repair and replacement)
  - `server/store/` - File-backed JSON stores in `server/data/` (`sessionStore`, `userProfileStore`, `catalogStore`, `downloadStore`)
  - `server/middleware/auth.ts` - Cookie session + role enforcement
- `.githooks/`, `scripts/check-private.sh` - Stop commits that hold something private
- `scripts/ui-check/` - The visual check (`npm run ui-check`): stand-in server (`server.mjs`), hidden Chrome (`device.mjs`), balance check (`audit.mjs`), loading check (`jumps.mjs`), list of views and dialogs (`views.mjs`)
- `flake.nix`, `nix/` - NixOS support: server package (`server.nix`), service module (`module.nix`), desktop app (`desktop.nix`) and virtual machine tests (`test.nix`, `desktop-test.nix`)
- `src-tauri/` - Tauri v2 desktop wrapper (connects to any Yotsuba Clover server URL; `external_players.rs` starts MPV/Syncplay on the viewer's computer and never accepts a program path from the page)

## 3. Non-Negotiable Engineering & UI Rules
- **Strict Separation of Concerns (SoC):** Views render UI only; keep network/business logic in `src/api/`, `src/hooks/`, `src/utils/`, and `server/services/`. No god components, god hooks, or dead code.
- **Single Canonical Path (No Code Divergence):** When upgrading, fixing, or replacing a behavior, migrate every entry point and call site to the single canonical implementation and remove obsolete parallel paths. Never leave one screen calling an old path while another uses the new one.
- **No Codebase or Test Bloat:** Keep diffs minimal and proportional to the task. Never introduce extra wrapper layers, duplicate abstractions, speculative hooks, or defensive ceremony that solve no real problem; prefer deleting code over adding code. Do not write static-markup class-string assertions (e.g. `renderToStaticMarkup` checks grepping Tailwind class names) as a substitute for testing real behavior.
- **No Zero-Hook `use*` API Wrappers:** Every `src/hooks/use*.ts` file must call real React hooks. Plain API callers and stateless helpers belong in `src/api/` or `src/utils/` without a `use` prefix.
- **No Circular `useRef` Render-Order Bridges:** Design sibling hooks as a strict top-down dependency DAG via a shared session/state hook instead of wiring cyclic `useRef` bridges between sibling hooks.
- **Cohesive Prop Contracts (No Prop Grab-Bags):** Never hide >12 unrelated concerns behind a single opaque grab-bag object to bypass prop limits. Group only related, cohesive contracts, or split the component.
- **Real Behavioral Tests Only:** Never write `vi.mock('react')` hook-slot simulations or `readFileSync` source-grepping tests. Every bug fix must include real behavioral tests (`happy-dom` + Testing Library for UI/hooks, real function/route tests for server).
- **100% Open-Source Portability:** Never commit personal paths, local machine names, API keys, client IDs, `.env`, `server/data/`, or `CLAUDE.local.md`. Everything a host can choose is set in the app (first setup and Settings, with the same parts) and applies without a restart. `.env` (documented in `.env.example`) can set services too, and is the only place for what has to be known before the server starts.
- **UI & Aesthetic Discipline:**
  - Obsidian glass palette (`#08080b`, `.glass-panel`, `.glass-pill`, per-user `--accent` / `--accent-fg`).
  - **Zero layout or button shifts:** Never toggle `border` on/off between active/inactive states (keep `border` on base class and switch `border-transparent` vs `border-white/...`), never change `font-weight` between active/inactive tabs/pills, prefer `transition-colors` over `transition-all` on interactive controls, and avoid `active:scale-*` jiggle.
  - **Instant page navigation:** Page/tab switches use `window.scrollTo(0, 0)` (never `behavior: 'smooth'`).
  - **Cursor pointers:** Handled globally via `@layer base` in `src/index.css`; do not scatter inline `cursor-pointer`.
  - **Autofill hygiene:** Non-login inputs use `autoComplete="off"` or `"new-password"` + `data-lpignore="true"` + `data-1p-ignore="true"`.
  - **Browser vs Desktop:** Hide desktop-only features (local `.exe` paths, external MPV/Syncplay launch) outside `isTauriRuntime()`.
  - **No noisy toasts:** Only show toasts for meaningful state changes or errors (never on trivial actions like shuffle).
  - **Polish without regressions:** UI and accessibility polish must stay minimal and never degrade normal mouse or touch interactions. On hover-triggered panels or overlays (such as the sidebar or poster action overlays), never use `:focus-within` (which locks elements open after a mouse click); use `:focus-visible` / `has-[:focus-visible]` so keyboard focus works while mouse clicks collapse cleanly.
  - **Balanced rows:** Never leave a button, filter or tile alone next to an empty half, and never put one full-width button above a row of smaller ones. Put them in one row of equal parts, or one main button with small icon buttons beside it.
  - **Same thing, same place:** In a list, every row has the same height and shows its status, buttons and details at the same spot, whatever the text length. A dropdown list is exactly as wide as its button. Where something stands is said once, in one calm line, never as a colored tick plus a label plus a bar.
  - **One look per kind of element:** Cards use `CardCover` and `CARD_BUTTON_CLASS`, so buttons, zoom and hover are the same everywhere. Card buttons show on hover only, never by themselves on touch screens. Dark grey text (`text-zinc-500`) on a button means it cannot be used, so never put it on one that works. Buttons, inputs, menus and close buttons reuse the classes of their neighbours. Headings, buttons, options and toasts use Title Case, and an action has one name everywhere.
  - **Never invent one-off visual patterns:** Before adding any border color, active state, badge, section header, track background, or button variant, grep `src/` to confirm the exact pattern already exists in the app. Every selected control uses `bg-accent text-accent-fg` (never neutral grey for default selections). Never add accent borders or outlines to inputs or `SelectMenu` triggers, and never put counter badges inside modal headers. Segmented tracks always match `TabStrip` (`rounded-xl border border-white/[0.08] bg-white/[0.025] p-1`, `font-semibold`, `bg-accent text-accent-fg` active, `text-zinc-400 hover:text-zinc-100` inactive). Inline clickable text actions use a plain underline (`underline decoration-white/35 underline-offset-4`), never extra boxed buttons. Sort direction uses a compact Asc/Desc icon toggle beside the sort dropdown, never verbose two-button text bars.
  - **Rows that scroll sideways:** What is cut off fades out (`useScrollEdges` with `edge-fade`), on phones too. Only a cut at the edge of the screen itself needs no fade, so check both sides of a row.
  - **Line up and animate:** Everything in a row sits on the same middle line. Every hover effect is animated: `hover:scale-*` needs `transition-transform` or `scale` in the transition list.
  - **Lists get the screen:** On every screen size (phones, tablets and desktop), a modal scrolls as one page under its slim title header. Never keep provider checklists, Best Choice cards, filter bars or search toolbars fixed above a list that is left with a small strip.
  - **Swipe to close:** On touch screens, ONLY edge-anchored sheets and drawers (`SheetPanel`, `ModalShell variant="sheet"` below `640px`, mobile `nav-drawer`) may use `useSwipeToClose`, in the direction they came from. Never enable swipe-to-close on centered middle modals, desktop modals (`>= 640px`), or full-screen modals.
  - **Working buttons stay:** Never remove, move into a menu or turn into text a button that works, unless the owner asked for exactly that. A finding of an audit is not a request. When a button is unclear, fix its name, icon or look and leave it where it is.
  - **Nothing moves while loading:** What arrives later has its place from the start (a skeleton in the final size), comes below what is already there, or waits so that everything shows at once. A window or menu opens in its final size.
  - **Settings explain themselves:** Someone who sees the app for the first time knows what a setting does from its name. If a name cannot say it, `SettingRow` gets one short line with the result for the viewer, not how it works.
  - **Texts:** A line of help only stands where the name cannot say it, never repeats the name, and says what it means for the person, never how it works inside. Buttons are a verb and the thing (`Remove Picture`). Errors say what is wrong and what to do, and never show a code word, a raw message or `Server error`. One full sentence in a toast or error has no full stop, two do.
  - **One word per thing:** `<Service> does not answer`, and `Yotsuba does not answer` for our own server. An AniList `entry`. `Torrent site` and `subtitle site`, never indexer or provider. `Picture` for people, `artwork` for titles. `Installed`, `In Library` and `Not Installed`. The way out of a question is `Cancel`, and only cancelling a download has `Back`. Deleting is a red trash icon.
  - **Say it once:** Never show the same title, status or number twice near each other, such as a card title under a tab with the same name.
  - **No separators:** Never put `·`, `•`, `|`, ` - ` or `+` between facts. Facts in a row use `MetaLine`, which keeps them apart by space alone, and a weaker color where two numbers meet. An episode is `S1 Episode 5`, or `S1 Ep 5` where that does not fit, never `E5`. A season stands under the title of the show, never beside it, next to a button or under the name of a window. Plain text such as toasts and menu options uses normal words, or a comma when it needs one. `5 / 12` is only for a real count. Lines are for lists of rows and for the edge of something that scrolls, never between two parts of one card.
  - **Player buttons are icons only:** No text or letter badges on them (such as `JP`), at any screen size. The name goes in the tooltip and `aria-label`.
  - **Header:** Its background is always visible, also at the top of a page. It is dark frosted glass. Pictures start below it, so it never hides a part of them, and only their top edge is stretched up behind it (`BannerImage`).
  - **Test screenshots:** Set the test account to the crimson accent before taking screenshots of the app.

### Architecture & Design-System Gates (`npm run check:arch`)
Automated AST + TypeChecker + CSS checks under `scripts/arch-check/` run as part of `npm run lint` and CI (self-dogfooded at zero debt across all 14 gate modules, 45 rules total):
- **Design system (`ds/*`, 12 rules):** `ds/no-arbitrary-hex-color` (hex, `rgb`/`rgba`/`hsl`/`oklch`, and raw CSS hex outside `:root`/`@theme`/autofill/`::cue`), `ds/no-hardcoded-brand-palette` (`pink`/`rose`/`fuchsia`/`purple`/`violet`/`indigo`), `ds/no-raw-overlay-backdrop` (including unblurred `fixed inset-0 bg-black/...`), `ds/no-raw-select-or-dialog`, `ds/no-invented-selection-styles`, `ds/no-focus-within-hover-lock` (TS/TSX and CSS), `ds/no-layout-shift-transitions` (TS/TSX and CSS), `ds/no-inline-cursor-pointer`, `ds/no-arbitrary-z-index` (outside layout/overlay primitives, and `z-[>=100]` everywhere), `ds/no-smooth-page-scroll` (`scrollTo`/`scrollIntoView` everywhere, `scrollBy` outside `ScrollRow`), `ds/swipe-only-on-sheets` (`useSwipeToClose` restricted to edge-anchored sheets/drawers/toasts), `ds/no-inline-meta-separators` (no literal middot/bullet/pipe in JSX text). Only explicit token/primitive files are exempt (not all of `src/components/ui/`). Once Phase 1 adds canonical `<Button>`/`<TextInput>`/`<Card>` primitives, raw styled control gates will be added here too.
- **Separation of concerns (`soc/*`, 12 rules):** `soc/no-circular-deps`, `soc/no-pass-through-api-hook` (a `use*` file that only passes on an API call), `soc/no-cross-feature-internals` (features import other features only via `index.ts`/`index.tsx` or `import type`), `soc/ui-no-domain-imports`, `soc/components-no-feature-imports`, `soc/view-no-direct-api` (includes `src/App.tsx`), `soc/no-raw-fetch-outside-api`, `soc/hooks-no-ui-imports`, `soc/pure-layer-imports`, `soc/routes-stay-thin`, `soc/server-layer-boundaries` (blocks `store->routes`, `services->routes`, `routes->routes`, `utils->higher`), `soc/no-cross-runtime-imports` (no `src->server`/`node:`, no `server->src`/browser globals). Inspects static imports, re-exports (`export ... from`), and dynamic `import()`.
- **Balanced modularity & complexity (`mod/*`, 8 rules):** `mod/max-file-lines` (`tsx <= 350`, `src ts/arch mjs <= 300`, `server ts <= 400`), `mod/max-function-lines` (`<= 80`, components `<= 150`), `mod/max-complexity` (`<= 15`, components `<= 20`, including JSX expressions), `mod/max-nesting-depth` (`<= 4`), `mod/max-view-hooks` (`<= 8`, including `useRef`, `memo`, and `forwardRef` components), `mod/max-component-props` (`<= 12`, checked via TypeChecker and destructuring), `mod/max-params` (`<= 6` on non-component functions), `mod/no-tiny-single-use-module` (`< 15` non-trivial lines, `<= 1` importer).
- **Smart duplication (`dup/*`, 1 rule):** `dup/no-copy-paste-blocks` (TypeScript scanner token-normalized maximal clones of 60+ tokens extending across 10+ lines, catching renamed variables and intra-file copies).
- **Dead code (`dead/*`, 2 rules):** `dead/no-orphan-files`, `dead/no-unused-exports` (respects dynamic `import()`, re-exports, namespace imports, and test imports).
- **Type & async safety (`ts/*`, 7 rules):** `ts/no-explicit-any`, `ts/no-double-cast` (`as unknown as T`), `ts/no-floating-promises` (TypeChecker-verified, including logical `&&`/`||`/`??` expressions), `ts/no-misused-promises` (always-Promise boolean conditions and async `.forEach` callbacks), `ts/no-silent-empty-catch`, `ts/no-unexplained-disable` (rule-specific `eslint-disable` requires `-- <reason>`), `ts/consistent-type-imports`.
- **Strictly shrinking baseline v2 & tamper guard (`arch-baseline.json`):** Stores `{ version: 2, rules, counts }`. Existing debt is printed loudly on every run. Any new/increased violation OR any stale baseline entry fails CI. On pull requests, CI passes `--base-ref origin/${{ github.base_ref }} --require-base-ref`, and `meta/no-baseline-increase` hard-fails if any existing rule count increases, a new file is added under an existing rule, the schema is downgraded, or a baseline is recreated after reaching zero debt. After fixing debt, run `npm run check:arch:ratchet` to shrink `arch-baseline.json` strictly downward; when total debt hits `0`, the baseline file is permanently deleted (zero-debt hard-block mode).
- **Audited escape hatch (`meta/*`, never baselined):** Blanket `eslint-disable`, disables targeting `ds/`, `soc/`, `mod/`, `dup/`, `dead/`, `ts/`, or `arch-` rules, `@ts-ignore`, `@ts-nocheck`, and unexplained `@ts-expect-error` are banned (`meta/no-silent-disable`). When a genuine exception is unavoidable, add `// arch-exception(<exact-rule-id>): <detailed explanation>` on the violating line/file (minimum 25 chars and 4 words, no wildcards, no boilerplate like `todo`/`legacy`/`needed`/`workaround`). Non-file-level exceptions are strictly line-scoped (never blanket file-wide from the header). Stale/unused exceptions fail CI (`meta/invalid-exception`). Every active exception, valid `@ts-expect-error`, explained `eslint-disable`, and newly added exception is printed prominently by `npm run check:arch` and CI Step Summary.

## 4. Settled Product Decisions (Do Not Re-Litigate)
- **Web Player First:** Standard HTML5/HLS player backed by Jellyfin Direct Play + NVENC transcoding is primary. Do not reintroduce transparent WebView + native HWND MPV overlays.
- **Audio & Subtitles:** Always default to original audio (no `preferredAudio` setting, no `Forced Only` sub mode). Unified anime-style subtitle rendering (clean text stroke/shadow, no dark box background). Auto-select full dialogue subs in the subtitle language of the server (English unless an admin changes it), never Signs & Songs.
- **Accounts:** Admin creates Jellyfin accounts inside Settings; users change their own password via Jellyfin's native `POST /Users/Password?userId=` endpoint, and Admins can reset Watcher passwords. No self-registration. The sign-in screen is username and password only: never list account names to signed-out visitors.
- **AniList:** People sign in on AniList or copy a token, as the host chose in Settings -> Services. Each title is matched to an AniList entry per user and shown in the player's `AniListPanel` and on the title page. Only sure matches or ones the user confirmed are ever synced, and an entry is never moved backwards (never downgrade a status or progress). What the user sets by hand in the AniList dialog always counts, also when it goes back. The only automatic exception is a rewatch: starting one sets a Completed entry to Rewatching from the first episode, and stopping it sets it back. What AniList says was seen can be marked here (`Use My AniList History`), never the other way around by guessing: a rewatch is never detected, only started, by the user or by Rewatching on AniList. It keeps its own progress and never touches what was seen. When auto-sync is OFF, the panel holds the manual Update AniList button.
- **Trickplay Previews:** Jellyfin 10.10+ requires `Authorization: MediaBrowser Token="..."` header (NOT `?api_key=`) on `/Videos/:id/Trickplay/:width/:tile.jpg`. Use `Math.round` for nearest-frame lookup.

## 5. Git, PR & Verification Workflow
**Fully autonomous:** There is no manual review step. Branch, commit, push, open the PR, fix CI failures, squash-merge once CI is green, and pull `main` without asking for approval. Never merge with failing or pending checks.

**Live first, CI after:** As soon as the local checks and the visual and behaviour checks pass, put app changes live from the branch: `npm run build`, restart the running server if backend code changed, confirm `/api/health` responds, and say right away that it can be tried. Do not ask first and never make the owner wait for CI, which only decides about merging. If CI fails, fix it on the branch and build again. The one exception is a change to how saved data is stored, which waits for green CI because going back could lose data. After the merge, build again only if `main` holds something the live build does not. Docs-only changes need no deploy.

**Never wait for CI between tasks:** Once a PR is open and live, start the next piece of work right away (on its own branch off `main` or in a worktree). Do not sit idle waiting for CI runs; check and merge them when they finish.

**Auto mode required:** This workflow depends on auto mode. If the session is not in auto mode, or an approval prompt blocks a step above, say so right away and ask directly for auto mode to be switched on before continuing.

**Keep the task list current:** If you make a task list for a piece of work, ALWAYS keep it up to date. Mark each step the moment it starts or finishes, and rewrite the list when the plan changes. Never leave it showing an old state.

**Work in order:** Finish the running issue, then take the next one in the list. When the owner reports something new or says "new issue", only create the issue, add it to the end of the list, and go on with the running work. Start it earlier only when the owner says so. This also counts for audits and plans.

**Issues before the investigation:** An issue may be created before anything was looked into. Say in it that it will be investigated later, write down what was seen, the ideas and the open questions, and never name a cause that was not checked in the code.

**Track work as GitHub Issues:** Create clean, well-scoped GitHub Issues (`gh issue create`) for all planned features, bugs, and non-trivial changes unless a tweak is truly too tiny to be worth tracking. Link PRs with `Closes #<number>` so issues stay synced automatically.

1. Always branch off up-to-date `main` (`feat/...`, `fix/...`, `docs/...`, `refactor/...`).
2. Use Conventional Commits (`feat(scope): ...`, `fix(scope): ...`).
3. Before opening a PR, run all four checks locally and ensure 100% pass:
   - `npm run lint` (0 errors, 0 warnings)
   - `npm run typecheck` (frontend + backend)
   - `npm run test` (Vitest)
   - `npm run build` (`tsc -b && vite build && tsc -p tsconfig.server.json`)
4. Open a concise PR with `gh pr create`, wait for GitHub Actions CI (`Lint, Typecheck, Test & Build`) to pass, squash-merge (`gh pr merge <n> --squash --delete-branch`), and pull `main`.
5. **Delete stale branches:** A branch is stale as soon as it is merged into `main`. Always delete merged branches both on `origin` (`--delete-branch` on merge, or `git push origin --delete <branch>`) and locally (`git branch -D <branch>` after pulling `main`), and run `git fetch --prune origin` so no merged branches linger. Keep `updates`: installed desktop apps look there for new versions.
6. Keep `docs/HANDOFF.md` updated at the end of a work session.

### Working Setup (Follow Exactly)
Every session works the same way, in this order. Values in `<...>` depend on the computer: take them from `CLAUDE.local.md`, and add them there if they are missing.

1. **Start:** Read `docs/HANDOFF.md`, `CLAUDE.local.md` and `git log -n 5 --oneline`. Put Node on the path with `export PATH="<NODE_DIR>:$PATH"`. If the check does not find them by itself, set `CHROME_PATH=<CHROME_PATH>` and `FFMPEG_PATH=<FFMPEG_PATH>`.
2. **Plan:** Write the task list with one step for each thing that was asked, open the issue, and branch off `main`.
3. **Before pictures:** For any visible change, run `npm run ui-check -- <sizes> <views>` before editing and copy the pictures you need out of `ui-check-out/`, since every run clears it.
4. **Change:** Fix the cause in the shared component, so every view gets the fix. Apply each change to portrait, landscape, tablet, desktop and fullscreen.
5. **Visual check:** Run `npm run ui-check` (about two minutes, all sizes and views). While working, narrow it down, for example `npm run ui-check -- phone,land title,player`.
   - It makes its own build in `ui-check-out/dist`, so the live app is not touched, and uses made-up titles, a crimson admin account and a silent video. It needs no running services and never signs in to the live app.
   - Sizes: `phone` 390x844, `small` 360x640, `land` 844x390, `tablet` 820x1180 (all touch), `desktop` 1440x900, `wide` 1920x1080 (mouse).
   - **Open every `ui-check-out/sheet-*.png` and look at it.** `report.txt` only helps: `ROWS` is a last row with fewer items, `HEIGHTS` is uneven rows, `CUT` is cut text, `ALIGN` is content off the middle of its row, `JUMPS` is a hover effect without animation. Poster grids and days in the schedule end unevenly because of their content, everything else gets fixed.
   - Fix, run again, and repeat until nothing reads as uneven.
   - Add every new view or dialog to `PAGES`, `HOVERS` or `DIALOGS` in `views.mjs`, and its data to `server.mjs`.
   - After a change to anything that loads, run `npm run ui-check:jumps`. It answers slowly, opens every view and lists what moves once the rest arrives. It has to say `Nothing moves`. Repeat a single finding alone, since a busy computer can cause one.
6. **Behaviour check:** Pictures do not prove touch, animation or playback. Write a throwaway script on top of `device.mjs` (`tap`, `touch`, `js`, `shot`) that does what a person would do and reads positions while it happens. The cookie `stall=1` makes the video hang, and `guest=1` shows the signed-out app. Delete the script afterwards.
7. **Code check:** Run the four checks from step 3 above. Run the tests alone, since some of them are sensitive to a busy computer.
8. **Ship:** Update `docs/HANDOFF.md`, build, restart if the backend changed, check `/api/health`, and say that it is live. Then PR, green CI, squash-merge, pull `main`, delete the branch.
9. **Report:** Show crimson pictures, before and after for visible changes, and say in short plain words what changed and what was not tested. Delete `ui-check-out/`.

### End-to-End & Throwaway Stack Verification
Unit tests (Vitest) cover pure logic, parsers, state machines, and mocked API routes, while CI's NixOS VMs (`nix/test.nix`, `nix/desktop-test.nix`) cover service boot, key discovery, and sign-in. Neither proves real browser interaction or media-stack timing.
- **Test real behavior, not just mocks:** Any change touching interactive CSS/focus/hover/modal/fullscreen behavior, playback, subtitles, downloads, or real Jellyfin/*arr integration must be verified end-to-end against real running services and a real browser before shipping, not assumed working from Vitest mocks or static HTML assertions.
- **ALWAYS test everything yourself, for real, before you call it done.** "Not tested" is not an acceptable ending for anything a throwaway can cover. Only leave out what truly needs a person or a real device (a real phone, two people in a room, the owner's own accounts), and name it.
- **ALWAYS test in throwaways, never on the owner's computer or library:** Containers for Linux, a virtual machine for NixOS, and a GitHub Actions `windows-latest` machine on a temporary branch for Windows. Never install a release on the owner's computer to try it.
- **Read the open test items in `docs/HANDOFF.md` first.** Test them too when the work touches them, and remove them once they pass.
- **Use a throwaway Linux container/VM stack when testing stateful media flows:** Spin up an isolated Linux container stack (fresh Jellyfin and the relevant *arr/Bazarr/Seerr/qBittorrent containers on a dedicated throwaway network and data dir) so tests never mutate or pollute the user's live library.
- **Silent placeholder media only:** When generating placeholder videos with `ffmpeg` for throwaway playback/subtitle/import tests, always use silent audio (`anullsrc`, never audible tones like `sine=`) and keep browser test playback muted (`video.muted = true`), closing or muting test tabs immediately after checks.
- **Cleanup:** Tear down throwaway containers, networks, and temporary media/data directories after verification so no leftover containers or disk usage remain.

## 6. Versioning & Releases

### Versioning Scheme (SemVer 2.0.0)
Use `MAJOR.MINOR.PATCH[-STAGE.N]` with matching git tags `v<version>`:
- **Alpha (`0.Y.0-alpha.N`, e.g. `0.5.0-alpha.1`):** Current stage. Active pre-1.0 development where UI, settings, or Syncplay behavior may still change. Always published as a GitHub Pre-release.
- **Beta (`0.Y.0-beta.N`):** Feature-complete for the target milestone; only bugfixes, performance, and polish before `1.0.0`. Published as a GitHub Pre-release.
- **Release Candidate (`1.0.0-rc.N`):** Freeze before a stable release. Published as a GitHub Pre-release.
- **Stable (`1.0.0+`):** `MAJOR` = breaking config/data/protocol changes, `MINOR` = backwards-compatible features, `PATCH` = bugfixes only.

**When to bump which segment (during pre-1.0 alpha/beta):**
- **Increment `alpha.N` / `beta.N`** (`0.5.0-alpha.1` -> `0.5.0-alpha.2`): bugfixes, incremental features, or polish within the current milestone.
- **Increment `MINOR`** (`0.5.0-alpha.N` -> `0.6.0-alpha.1`): a new milestone or breaking change to `.env`, `server/data/` formats, or the desktop/server IPC contract.
- **Never bump versions on every PR.** Keep `main` on the last released version between releases, and bump in one dedicated commit (`chore(release): vX.Y.Z-alpha.N`) right before tagging.

### Synchronized Version Files
Every release bump must update all version files together so the server, desktop app, Nix packages, and Docker image match:
1. `package.json` and `package-lock.json` (`server/version.ts`, `nix/server.nix`, and `nix/desktop.nix` read `package.json` automatically)
2. `src-tauri/tauri.conf.json`
3. `src-tauri/Cargo.toml` and `src-tauri/Cargo.lock`

### When to Cut a Release (`v*` tag)
Pushing a `v*` tag triggers `.github/workflows/release.yml`, which builds and publishes the multi-arch GHCR Docker image, the Node.js server tarball, Windows/Linux Tauri installers, and `SHA256SUMS`.
- **Do NOT cut a release** for single PRs, docs-only edits, refactors, or minor UI tweaks.
- **DO cut a release** when any of these apply:
  1. **Desktop code (`src-tauri/`) changed** (new IPC commands, MPV/Syncplay launcher updates, or Tauri dependency upgrades), since desktop users only receive updates via tagged installers.
  2. **A meaningful milestone or batch of user-facing features / critical fixes** has landed on `main` for Docker, NixOS, and tarball deployments (for example, major playback or Syncplay changes, or security/data fixes).
  3. **Explicitly requested** by the repository owner.
- **Pre-tag checklist:**
  1. All CI checks on `main` are green.
  2. All synchronized version files match the tag (`v<version>`).
  3. Tag and push (`git tag vX.Y.Z-alpha.N && git push origin vX.Y.Z-alpha.N`). Pre-release tags (`-alpha.*`, `-beta.*`, `-rc.*`) automatically publish as GitHub Pre-releases and tag GHCR with `:alpha`/`:beta` (updating `:latest` during `v0.*`, and leaving stable `:latest` untouched once `v1.0.0` ships).
- **After publishing, install and use every published file in a throwaway.** **EVERY release, on EVERY system: Docker, Windows, Ubuntu, Fedora and NixOS.** Never skip one because nothing changed there, because it passed last time, or because CI is green: CI only checks that NixOS starts. A release is not done, and not called done, before all of these pass:
  1. The Docker image and the server download start, connect to a fresh Jellyfin, sign in and list the library.
  2. The desktop app from the Windows installer, the `.deb` (Ubuntu), the AppImage (Fedora) and the flake (NixOS) opens, connects, signs in, plays, jumps, saves a screenshot that is not empty, and remembers the server.
  3. The previous Windows installer, `.deb` and AppImage update themselves to the new version, open again and still know the server.
  4. MPV in each of them: opens at the right time with sound and subtitles, pause and jump work both ways, the position is saved, and closing the app closes MPV.
