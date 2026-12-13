{
  description = "Yotsuba Clover, a self-hosted streaming and homeserver app";

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";

  outputs =
    { self, nixpkgs }:
    let
      forAllSystems =
        f:
        nixpkgs.lib.genAttrs [ "x86_64-linux" "aarch64-linux" ] (
          system: f nixpkgs.legacyPackages.${system}
        );
    in
    {
      nixosModules.default = ./nix/module.nix;

      packages = forAllSystems (pkgs: rec {
        default = desktop;
        desktop = pkgs.callPackage ./nix/desktop.nix { };
        server = pkgs.callPackage ./nix/server.nix { };
      });

      checks = forAllSystems (pkgs: {
        server = pkgs.testers.runNixOSTest {
          imports = [ ./nix/test.nix ];
          defaults.imports = [ self.nixosModules.default ];
        };
        desktop = pkgs.testers.runNixOSTest {
          imports = [
            (import ./nix/desktop-test.nix {
              inherit (self.packages.${pkgs.stdenv.hostPlatform.system}) desktop;
            })
          ];
          defaults.imports = [ self.nixosModules.default ];
        };
      });

      formatter = forAllSystems (pkgs: pkgs.nixfmt);
    };
}
