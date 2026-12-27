# Runs the server next to the real services, and on a second machine that only connects to them
{
  name = "yotsuba-clover";

  nodes.machine =
    { pkgs, ... }:
    {
      services = {
        yotsuba-clover.enable = true;
        yotsuba-clover.openFirewall = true;
        jellyfin.enable = true;
        jellyfin.openFirewall = true;
        seerr.enable = true;
        sonarr.enable = true;
        sonarr.openFirewall = true;
        # A custom port shows that addresses come from the configuration
        sonarr.settings.server.port = 9999;
        radarr.enable = true;
        prowlarr.enable = true;
        bazarr.enable = true;
        qbittorrent.enable = true;
        qbittorrent.serverConfig.Preferences.WebUI.LocalHostAuth = false;
      };
      environment.systemPackages = [ pkgs.jq ];
      virtualisation = {
        memorySize = 4096;
        cores = 2;
        # Jellyfin needs 2 GB of free space to start
        diskSize = 4096;
      };
    };

  nodes.elsewhere = {
    services.yotsuba-clover = {
      enable = true;
      settings.JELLYFIN_URL = "http://machine:8096";
      settings.SONARR_URL = "http://machine:9999";
      environmentFile = "/etc/yotsuba-clover.env";
    };
  };

  testScript = ''
    import json

    app = "http://127.0.0.1:5175"
    jellyfin = "http://127.0.0.1:8096"
    client = 'Authorization: MediaBrowser Client="Test", Device="Test", DeviceId="test", Version="1"'

    machine.start()
    machine.wait_for_unit("yotsuba-clover.service")
    machine.wait_until_succeeds(f"curl -fsS {app}/api/health | grep '\"jellyfin\":\"connected\"'", timeout=300)
    machine.succeed(f"curl -fsS {app}/ | grep '<div id=\"root\">'")

    with subtest("sign in with a Jellyfin account"):
        machine.wait_until_succeeds(f"curl -fsS {jellyfin}/Startup/User -H '{client}'", timeout=300)
        post = f"curl -fsS -X POST -H 'Content-Type: application/json' -H '{client}'"
        machine.succeed(f"{post} {jellyfin}/Startup/User -d '{{\"Name\":\"admin\",\"Password\":\"test-only\"}}'")
        machine.succeed(f"{post} {jellyfin}/Startup/Complete")
        login = "{\"username\":\"admin\",\"password\":\"test-only\"}"
        machine.succeed(
            f"curl -fsS -c /tmp/cookies -H 'Content-Type: application/json' {app}/api/auth/login -d '{login}'"
        )

    def answering(node):
        status = json.loads(node.succeed(f"curl -fsS -b /tmp/cookies {app}/api/system/status"))
        # A new Prowlarr or Bazarr answers with "No ..." until sites are added there
        return {
            s["id"]
            for s in status["services"]
            if s["status"] == "healthy" or s["detail"].startswith("No ")
        }

    everything = {"jellyfin", "seerr", "sonarr", "radarr", "prowlarr", "bazarr", "qbit"}

    with subtest("find every service and its key without any settings"):
        for port in [9999, 7878, 9696, 6767, 5055, 8080]:
            machine.wait_for_open_port(port, timeout=300)
        with machine.nested("waiting for all services"):
            retry(lambda _: everything <= answering(machine), timeout_seconds=240)

    with subtest("keep the keys private"):
        machine.succeed("test -s /run/yotsuba-clover/config/sonarr/config.xml")
        machine.fail("runuser -u nobody -- cat /run/yotsuba-clover/config/sonarr/config.xml")
        machine.fail("runuser -u nobody -- ls /var/lib/yotsuba-clover/")

    with subtest("stay signed in after a restart"):
        machine.succeed("systemctl restart yotsuba-clover.service")
        machine.wait_for_open_port(5175)
        machine.succeed(f"curl -fsS -b /tmp/cookies {app}/api/auth/me | grep admin")
        retry(lambda _: everything <= answering(machine), timeout_seconds=60)

    with subtest("connect to services on another computer"):
        key = machine.succeed("grep -oP '(?<=<ApiKey>)[^<]+' /var/lib/sonarr/.config/NzbDrone/config.xml").strip()
        elsewhere.start()
        elsewhere.wait_for_unit("multi-user.target")
        elsewhere.succeed(f"echo SONARR_API_KEY={key} > /etc/yotsuba-clover.env && systemctl restart yotsuba-clover")
        elsewhere.wait_for_open_port(5175)
        elsewhere.succeed(
            f"curl -fsS -c /tmp/cookies -H 'Content-Type: application/json' {app}/api/auth/login -d '{login}'"
        )
        assert answering(elsewhere) == {"jellyfin", "sonarr"}, answering(elsewhere)
  '';
}
