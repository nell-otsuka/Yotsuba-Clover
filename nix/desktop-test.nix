# Opens the desktop app, which connects to a server on the same computer by itself
{ desktop }:
{
  name = "yotsuba-clover-desktop";
  enableOCR = true;

  nodes.machine =
    { modulesPath, ... }:
    {
      imports = [ "${modulesPath}/../tests/common/x11.nix" ];
      services.yotsuba-clover.enable = true;
      environment.systemPackages = [ desktop ];
      virtualisation.memorySize = 2048;
    };

  testScript = ''
    machine.wait_for_unit("yotsuba-clover.service")
    machine.wait_for_open_port(5175)
    machine.wait_for_x()
    machine.execute("yotsuba-clover >&2 &")
    machine.wait_for_window("Yotsuba Clover")
    # There is no Jellyfin here, so a new server asks for it first
    machine.wait_for_text("Where Is Jellyfin", timeout=300)
    machine.screenshot("sign-in")
  '';
}
