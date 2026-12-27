# Deployment

Four ways to keep Yotsuba Clover running: [NixOS](#nixos), [Linux with systemd](#linux-with-systemd), [Docker Compose](#docker-compose), or [Windows Task Scheduler](#windows-with-task-scheduler).

Linux and Windows need the server files and a `.env` file first. Download `yotsuba-clover-server-<version>.tar.gz` from the newest entry in [Releases](https://github.com/nell-otsuka/Yotsuba-Clover/releases). It is ready to run and only needs Node.js 22:

```bash
tar -xzf yotsuba-clover-server-*.tar.gz
mv yotsuba-clover-server-*/ Yotsuba-Clover
cd Yotsuba-Clover
cp .env.example .env
```

To build from source instead, run `git clone https://github.com/nell-otsuka/Yotsuba-Clover.git`, then `npm ci` and `npm run build` in the folder.

Check any setup with `curl http://127.0.0.1:5175/api/health`. It should answer `"ok":true` and `"jellyfin":"connected"`.

## First start

Open `http://<your computer>:5175` soon after the installation. When Yotsuba Clover cannot reach Jellyfin, it asks for the address first. Anyone who can open the page can answer that until the first person has signed in.

Then sign in with a Jellyfin admin account. The setup goes through:

- **Services:** the ones that run nearby are found by themselves. Add the others with their address and API key. Each one is tried before it is saved.
- **Libraries:** movie and TV libraries are found by their type, whatever they are called. Choose `Anime` for the ones with anime, and `Hidden` for the ones that should not show up.
- **Subtitle Language:** used in the player, for releases and for missing subtitles.
- **Download Quality** and **Keep Seeding**, when the services for downloads are set.

The app hides what missing services are needed for. Everything can be changed later in Settings, and services apply at once, without a restart.

Services can also be set in `.env`. The last change wins: what is saved in Settings is used until the same line in `.env` changes. It is kept in `services.json` in the data folder, together with the keys, so keep that folder private. The port, the data folder, `HOMESERVER_ROOT` and `DOCKER_COMPOSE_PROJECT` can only be set in `.env`.

**Using Seerr?** Sign in as an admin and open the System page. If it says that the seasons do not match Sonarr, press **Use Sonarr Seasons**. It changes the metadata provider for series and anime in Seerr to TVDB, the numbering Sonarr uses. You can also change it in Seerr under Settings -> Metadata Providers.

## NixOS

**1.** Add Yotsuba Clover to your system `flake.nix`. Replace `my-computer` with the name you already use there:

```nix
{
  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";
    yotsuba-clover.url = "github:nell-otsuka/Yotsuba-Clover";
  };

  outputs = { nixpkgs, yotsuba-clover, ... }: {
    nixosConfigurations.my-computer = nixpkgs.lib.nixosSystem {
      modules = [
        ./configuration.nix
        yotsuba-clover.nixosModules.default
      ];
    };
  };
}
```

**2.** Turn it on in `configuration.nix`:

```nix
services.yotsuba-clover = {
  enable = true;
  openFirewall = true; # Let other devices on your network open it
};
```

**3.** Run `sudo nixos-rebuild switch`, open `http://<your computer>:5175` and sign in with your Jellyfin account.

Jellyfin, Seerr, Sonarr, Radarr, Prowlarr, Bazarr and qBittorrent are found automatically, including their API keys, when they are enabled in the same NixOS configuration. Only Jellyfin is required.

**qBittorrent** needs one more step: in its web page, open Options -> WebUI and turn on "Bypass authentication for clients on localhost". If you already manage its settings with `services.qbittorrent.serverConfig`, set `Preferences.WebUI.LocalHostAuth = false` there instead.

### Services in Docker or on another computer
Enter their addresses yourself. All settings from [`.env.example`](../.env.example) work here:

```nix
services.yotsuba-clover = {
  enable = true;
  settings = {
    JELLYFIN_URL = "http://192.168.1.20:8096";
    SONARR_URL = "http://192.168.1.20:8989";
  };
  environmentFile = "/etc/yotsuba-clover.env";
};
```

API keys go in the `environmentFile`, because everything in `settings` can be read by all users of the computer. Create the file before rebuilding, and allow only root to read it (`sudo chmod 600 /etc/yotsuba-clover.env`):

```
SONARR_API_KEY=your-key
```

### Good to know
- **Update:** `nix flake update yotsuba-clover`, then `sudo nixos-rebuild switch`.
- **Logs:** `journalctl -u yotsuba-clover -f`
- **Data:** accounts, sessions and the catalog are kept in `/var/lib/yotsuba-clover`.
- **Other options:** `port` (default 5175), and `autoDiscover = false` to enter every address yourself.
- **VPN status:** set `GLUETUN_URL` if you use Gluetun. The Switch VPN Node button needs Docker and is hidden.
- **Without flakes:** add `"${fetchTarball "https://github.com/nell-otsuka/Yotsuba-Clover/archive/main.tar.gz"}/nix/module.nix"` to `imports` instead of step 1.

## Linux with systemd

Needs Node.js 22. These steps install to `/opt/yotsuba-clover` and run the server as its own user.

```bash
sudo useradd --system --home-dir /opt/yotsuba-clover --shell /usr/sbin/nologin yotsuba
sudo mv Yotsuba-Clover /opt/yotsuba-clover
cd /opt/yotsuba-clover
sudo mkdir -p server/data
sudo chown -R yotsuba: /opt/yotsuba-clover
sudo chmod 600 .env
```

When you built from source, also run `sudo -u yotsuba npm ci` and `sudo -u yotsuba npm run build` there.

Create `/etc/systemd/system/yotsuba-clover.service`:

```ini
[Unit]
Description=Yotsuba Clover
Wants=network-online.target
After=network-online.target

[Service]
User=yotsuba
WorkingDirectory=/opt/yotsuba-clover
ExecStart=/usr/bin/env node dist-server/index.js
Restart=always
RestartSec=5
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=read-only
ReadWritePaths=/opt/yotsuba-clover/server/data

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now yotsuba-clover
journalctl -u yotsuba-clover -f    # Logs
```

If Node.js was installed with a version manager, replace `/usr/bin/env node` with the full path to `node`.

To update, unpack the new download over the old files. Your `.env` and `server/data` stay as they are:

```bash
sudo tar -xzf yotsuba-clover-server-*.tar.gz -C /opt/yotsuba-clover --strip-components=1
sudo chown -R yotsuba: /opt/yotsuba-clover
sudo systemctl restart yotsuba-clover
```

When you built from source, run this in the folder instead: `sudo -u yotsuba git pull`, then `npm ci` and `npm run build` in the same way, and restart the service.

### VPN status and API keys on Linux
The `yotsuba` user has no access to Docker, so set these in `.env`:
- The API key of each service you use.
- `GLUETUN_URL` for the VPN status. Publish the Gluetun control port on the host first, for local use only: `127.0.0.1:8000:8000`.

Adding `yotsuba` to the `docker` group also enables key auto-discovery and the Switch VPN Node button. Members of that group have full control of the machine, so only do this if you accept that.

## Docker Compose

Works on any Docker host, including Unraid and TrueNAS.

Nothing needs to be built. Get [`docker-compose.example.yml`](../docker-compose.example.yml) and [`.env.example`](../.env.example) from the repository, then:

```bash
mv docker-compose.example.yml docker-compose.yml
mv .env.example .env
docker network ls                  # Find the network of your media stack
docker compose up -d
```

The image `ghcr.io/nell-otsuka/yotsuba-clover` runs on PCs and on ARM boards such as the Raspberry Pi. `latest` is the newest release. To stay on one version, use its number instead, for example `:0.4`.

Edit the line marked `CHANGE` in `docker-compose.yml` before starting. As addresses, use the names of the services in your own stack, for example `http://jellyfin:8096` and `http://sonarr:8989`. If qBittorrent runs through Gluetun, use the name of Gluetun: `http://gluetun:8080`. Services with the usual names are found by themselves.

- **API keys:** enter the key of each service you use, and one of Jellyfin, in the setup or in `.env`. A container cannot look them up by itself.
- **Data:** accounts, sessions and the catalog are kept in the `yotsuba-data` volume. The container runs as user 1000. If you use a folder instead of the volume, make it writable for that user, or set `user:` to the owner of the folder.
- **System page links:** they open the same port on the address you use for Yotsuba Clover, so publish the ports of the services you want to open from there.
- **Update:** `docker compose pull`, then `docker compose up -d`.
- **Build from source:** in a clone of the repository, replace the `image:` line with `build: .` and add `--build` to the commands.

### Switch VPN Node in Docker
Yotsuba Clover never needs the Docker socket itself. The optional `docker-proxy` service only lets it restart or stop existing containers. To turn it on, uncomment `DOCKER_HOST` in `docker-compose.yml`, then run:

```bash
docker compose --profile vpn-switch up -d
```

`DOCKER_COMPOSE_PROJECT` in `.env` must be the project name of your media stack, so that the containers are called `<project>-gluetun-1` and `<project>-qbittorrent-1`. If yours have other names, set them as `GLUETUN_CONTAINER` and `QBIT_CONTAINER`. Without the proxy everything else works and the button is hidden.

Keep `CONTAINERS: 0` in the proxy settings. Together with `POST: 1` it would allow new containers to be created, which gives full control of the host. The proxy can stop any container, so keep it on its internal network and never publish its port.

### Gluetun with a key
If the Gluetun control server asks for a key, enter the same one in Settings -> Services, or as `GLUETUN_API_KEY` in `.env`.

## Windows with Task Scheduler

Needs Node.js 22. Run this in PowerShell from the server folder (when you built from source: after `npm install` and `npm run build`). The server starts hidden when you sign in, and comes back within a minute if it stops.

```powershell
$node = (Get-Command node).Source
$action = New-ScheduledTaskAction -Execute "$env:SystemRoot\System32\conhost.exe" `
  -Argument "--headless `"$node`" dist-server\index.js" -WorkingDirectory (Get-Location).Path
$triggers = @(
  New-ScheduledTaskTrigger -AtLogOn -User "$env:USERDOMAIN\$env:USERNAME"
  New-ScheduledTaskTrigger -Once -At (Get-Date).Date -RepetitionInterval (New-TimeSpan -Minutes 1)
)
$settings = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -StartWhenAvailable `
  -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero)
Register-ScheduledTask -TaskName 'Yotsuba-Clover' -Action $action -Trigger $triggers -Settings $settings
Start-ScheduledTask -TaskName 'Yotsuba-Clover'
```

After an update, stop the process that uses the port. The task starts the new version:

```powershell
Stop-Process -Id (Get-NetTCPConnection -LocalPort 5175 -State Listen).OwningProcess -Force
```

To keep the server off, run `Disable-ScheduledTask -TaskName 'Yotsuba-Clover'` before stopping the process.

## Behind a reverse proxy

Use a whole host name such as `yotsuba.example.com`, since a path like `example.com/yotsuba` does not work. The proxy must pass WebSockets on, or watching together does not work. With Caddy, this is all it takes:

```
yotsuba.example.com {
  reverse_proxy 127.0.0.1:5175
}
```

With nginx, pass WebSockets on yourself and do not hold back the video:

```nginx
location / {
  proxy_pass http://127.0.0.1:5175;
  proxy_http_version 1.1;
  proxy_set_header Host $host;
  proxy_set_header X-Forwarded-Proto $scheme;
  proxy_set_header Upgrade $http_upgrade;
  proxy_set_header Connection "upgrade";
  proxy_buffering off;
  client_max_body_size 20m;
}
```

Browsers install the app on a phone, copy screenshots and cast only over `https`.

## Download settings

Downloads need Prowlarr with a torrent site, qBittorrent, and Sonarr (series) or Radarr (movies). Usenet is not supported. Seerr is optional. Set them up once:

- **Folders and quality profiles:** choose the defaults for series, anime and movies in Seerr under Settings -> Services. New titles are added with them. Without Seerr, they go where most of your other titles are.
- **qBittorrent login:** enter it in Settings -> Services, or allow the address of Yotsuba Clover without a login in qBittorrent under Options -> WebUI.
- **Shared folder:** Sonarr and Radarr must see the download folder of qBittorrent under the same path, for example `/data/torrents` in all of them. It should be on the same disk as the library, so that files are linked instead of copied when torrents keep seeding.
- **Subtitle files:** in Sonarr and Radarr, turn on Settings -> Media Management -> Import Extra Files and enter `srt,ass`.
- **Minimum seeders:** set it in Prowlarr on your torrent indexers or app profile. Automatic downloads read that value.

Download opens Pick Release, which lists every release of the title. Its Best choice is the most seeded release in your quality, with the original audio and subtitles in your language, that fits on the disk. For a season that is still airing, Pick Release shows one aired episode at a time.

### New episodes

Sonarr and Radarr download new episodes and movies by themselves when they come out, with their own rules. To get the same result there, for example with 1080p and English subtitles:

1. **Quality:** in the quality profile, allow only `WEB 1080p` and `Bluray-1080p`.
2. **Original audio:** add a custom format with the condition Language: Original, and give it a high score in the profile.
3. **Dub only:** add a custom format for release names with `Dubbed` or `English Dub`, and give it a score of `-10000`.
4. **English subtitles:** add a custom format for release names with `Spanish`, `VOSTFR` or `Legendado`, and give it a negative score.

Sonarr cannot read the subtitles inside a file. Set a language profile in Bazarr so that it finds missing ones afterwards.

### Subtitles

Bazarr downloads missing subtitles. A subtitle made for another release of the same movie can run seconds early or late, so set Bazarr up like this:

- **Language profile:** the same language as in Yotsuba Clover, used for series, anime and movies.
- **Subtitle sync:** turn on Settings -> Subtitles -> Automatic Subtitles Synchronization. Bazarr then lines up every new subtitle with the audio.
- **Providers:** add OpenSubtitles.com with your own account. It knows which release a subtitle belongs to, which gives better matches than sites that only go by title. YIFY Subtitles alone often picks subtitles made for other releases.

Yotsuba Clover compares every subtitle file with the sound, corrects its timing and replaces files that belong to another release. Turn off Fix Out-of-Sync Subtitles in Settings -> Downloads & Subtitles when nothing should change your files.

In the player, an admin can use Replace Subtitle in the subtitle menu when a downloaded subtitle does not fit. Bazarr then blacklists it, so it is never picked again, and downloads another one. Subtitles inside the video file cannot be replaced this way.
