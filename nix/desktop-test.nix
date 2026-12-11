# Opens the desktop app, which connects to a server on the same computer by itself
{ desktop }:
{
  name = "mieru-stream-desktop";
  enableOCR = true;

  nodes.machine =
    { modulesPath, ... }:
    {
      imports = [ "${modulesPath}/../tests/common/x11.nix" ];
      services.mieru-stream.enable = true;
      environment.systemPackages = [ desktop ];
      virtualisation.memorySize = 2048;
    };

  testScript = ''
    machine.wait_for_unit("mieru-stream.service")
    machine.wait_for_open_port(5175)
    machine.wait_for_x()
    machine.execute("mieru-stream >&2 &")
    machine.wait_for_window("Mieru Stream")
    machine.wait_for_text("Jellyfin account")
    machine.screenshot("sign-in")
  '';
}
