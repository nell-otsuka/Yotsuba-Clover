{
  description = "Mieru Stream, a self-hosted streaming and homeserver app";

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

      packages = forAllSystems (pkgs: {
        server = pkgs.callPackage ./nix/server.nix { };
      });

      checks = forAllSystems (pkgs: {
        server = pkgs.testers.runNixOSTest {
          imports = [ ./nix/test.nix ];
          defaults.imports = [ self.nixosModules.default ];
        };
      });

      formatter = forAllSystems (pkgs: pkgs.nixfmt);
    };
}
