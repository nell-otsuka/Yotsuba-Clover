{
  config,
  lib,
  pkgs,
  ...
}:
let
  cfg = config.services.yotsuba-clover;

  # Where each service listens and keeps its API key. Option names differ between NixOS releases.
  servarr = name: service: {
    url = "http://127.0.0.1:${toString service.settings.server.port}";
    keyFile = "${service.dataDir}/config.xml";
    target = "${name}/config.xml";
  };
  known = {
    jellyfin = _: { url = "http://127.0.0.1:8096"; };
    sonarr = servarr "sonarr";
    radarr = servarr "radarr";
    prowlarr = servarr "prowlarr";
    bazarr = service: {
      url = "http://127.0.0.1:${toString (service.settings.general.port or service.listenPort)}";
      keyFile = "${service.dataDir or "/var/lib/bazarr"}/config/config.yaml";
      target = "bazarr/config/config.yaml";
    };
    seerr = service: {
      url = "http://127.0.0.1:${toString service.port}";
      keyFile = "${service.configDir}/settings.json";
      target = "seerr/settings.json";
    };
    qbit = service: {
      url = "http://127.0.0.1:${
        toString (if service.webuiPort == null then 8080 else service.webuiPort)
      }";
    };
  };

  installed = config.services // {
    qbit = config.services.qbittorrent or { };
    seerr =
      if config.services.seerr.enable or false then
        config.services.seerr
      else
        config.services.jellyseerr or { };
  };
  found = lib.mapAttrs (name: describe: describe installed.${name}) (
    lib.filterAttrs (name: _: installed.${name}.enable or false) known
  );
  withKey = lib.filter (service: service ? keyFile) (lib.attrValues found);

  # Only each service can read its own key, so root hands them over. On a first boot the services may
  # take minutes to create them, which is why Yotsuba Clover does not wait for this.
  copyKeys = pkgs.writeShellScript "yotsuba-clover-keys" ''
    PATH=${
      lib.makeBinPath [
        pkgs.coreutils
        pkgs.gnugrep
      ]
    }
    owner=$(stat -c %u /run/yotsuba-clover/)
    copy() {
      until grep -qis apikey "$1"; do sleep 2; done
      install -D -m 0400 -o "$owner" "$1" "/run/yotsuba-clover/config/$2"
    }
    ${lib.concatMapStrings (
      service: "copy ${lib.escapeShellArg service.keyFile} ${lib.escapeShellArg service.target} &\n"
    ) withKey}
    wait
  '';
in
{
  options.services.yotsuba-clover = {
    enable = lib.mkEnableOption "Yotsuba Clover";

    package = lib.mkOption {
      type = lib.types.package;
      default = pkgs.callPackage ./server.nix { };
      defaultText = lib.literalMD "the server from this repository";
      description = "The Yotsuba Clover server to run.";
    };

    port = lib.mkOption {
      type = lib.types.port;
      default = 5175;
      description = "Port of the web app.";
    };

    openFirewall = lib.mkOption {
      type = lib.types.bool;
      default = false;
      description = "Let other devices on the network open Yotsuba Clover.";
    };

    autoDiscover = lib.mkOption {
      type = lib.types.bool;
      default = true;
      description = ''
        Find the address and API key of Jellyfin, Seerr, Sonarr, Radarr, Prowlarr, Bazarr and
        qBittorrent when they are enabled in the same NixOS configuration.
      '';
    };

    settings = lib.mkOption {
      type = lib.types.attrsOf (lib.types.either lib.types.str lib.types.int);
      default = { };
      example = {
        STORAGE_PATH = "/mnt/media";
        SONARR_URL = "http://192.168.1.20:8989";
      };
      description = ''
        Any setting from `.env.example`. These are readable by every user on the computer, so API
        keys belong in {option}`services.yotsuba-clover.environmentFile`.
      '';
    };

    environmentFile = lib.mkOption {
      type = lib.types.nullOr lib.types.externalPath;
      default = null;
      example = "/etc/yotsuba-clover.env";
      description = ''
        File with API keys that could not be found automatically, one `NAME=value` per line.
      '';
    };
  };

  config = lib.mkIf cfg.enable {
    assertions = [
      {
        assertion = !lib.any (lib.hasSuffix "_API_KEY") (lib.attrNames cfg.settings);
        message = "services.yotsuba-clover.settings is readable by everyone. Put API keys in services.yotsuba-clover.environmentFile.";
      }
    ];

    services.yotsuba-clover.settings = lib.mkMerge [
      {
        STORAGE_PATH = lib.mkDefault "/";
        SYNCPLAY_SERVER = lib.mkDefault "syncplay.pl:8999";
      }
      (lib.mkIf cfg.autoDiscover (
        lib.mapAttrs' (
          name: service: lib.nameValuePair "${lib.toUpper name}_URL" (lib.mkDefault service.url)
        ) found
      ))
    ];

    systemd.services.yotsuba-clover = {
      description = "Yotsuba Clover";
      wantedBy = [ "multi-user.target" ];
      wants = [ "network-online.target" ];
      after = [ "network-online.target" ];

      environment =
        lib.optionalAttrs cfg.autoDiscover { HOMESERVER_ROOT = "/run/yotsuba-clover"; }
        // lib.mapAttrs (_: toString) cfg.settings
        // {
          PORT = toString cfg.port;
          YOTSUBA_DATA_DIR = "/var/lib/yotsuba-clover";
        };

      serviceConfig = {
        ExecStart = lib.getExe cfg.package;
        EnvironmentFile = lib.mkIf (cfg.environmentFile != null) cfg.environmentFile;
        Restart = "always";
        RestartSec = 5;

        DynamicUser = true;
        StateDirectory = "yotsuba-clover";
        StateDirectoryMode = "0700";
        RuntimeDirectory = "yotsuba-clover";
        RuntimeDirectoryMode = "0700";
        RuntimeDirectoryPreserve = "restart";
        WorkingDirectory = "/var/lib/yotsuba-clover";

        CapabilityBoundingSet = "";
        LockPersonality = true;
        NoNewPrivileges = true;
        PrivateDevices = true;
        ProtectClock = true;
        ProtectControlGroups = true;
        ProtectHome = "read-only";
        ProtectHostname = true;
        ProtectKernelLogs = true;
        ProtectKernelModules = true;
        ProtectKernelTunables = true;
        ProtectProc = "invisible";
        RestrictAddressFamilies = [
          "AF_INET"
          "AF_INET6"
          "AF_UNIX"
        ];
        RestrictNamespaces = true;
        RestrictRealtime = true;
        SystemCallArchitectures = "native";
        SystemCallFilter = [
          "@system-service"
          "~@privileged"
        ];
      };
    };

    systemd.services.yotsuba-clover-keys = lib.mkIf (cfg.autoDiscover && withKey != [ ]) {
      description = "API keys for Yotsuba Clover";
      wantedBy = [ "yotsuba-clover.service" ];
      partOf = [ "yotsuba-clover.service" ];
      after = [ "yotsuba-clover.service" ];
      serviceConfig = {
        Type = "exec";
        ExecStart = copyKeys;
        RemainAfterExit = true;
        NoNewPrivileges = true;
        PrivateDevices = true;
        PrivateNetwork = true;
        PrivateTmp = true;
        ProtectSystem = "full";
      };
    };

    networking.firewall.allowedTCPPorts = lib.mkIf cfg.openFirewall [ cfg.port ];
  };
}
