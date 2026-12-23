{
  lib,
  buildNpmPackage,
  importNpmLock,
  makeWrapper,
  nodejs_22,
}:
let
  srcFiles = lib.fileset.unions [
    ../index.html
    ../package.json
    ../package-lock.json
    ../public
    ../server
    ../src
    ../tsconfig.json
    ../tsconfig.server.json
    ../vite.config.ts
  ];
  # Exclude runtime data and tests so local tokens never enter the Nix store
  excludedFiles = lib.fileset.unions [
    (lib.fileset.maybeMissing ../server/data)
    (lib.fileset.maybeMissing ../server/__tests__)
    (lib.fileset.maybeMissing ../src/__tests__)
    (lib.fileset.maybeMissing ../src/api/__tests__)
    (lib.fileset.maybeMissing ../src/components/downloads/__tests__)
    (lib.fileset.maybeMissing ../src/hooks/__tests__)
    (lib.fileset.maybeMissing ../src/utils/__tests__)
  ];
in
buildNpmPackage {
  pname = "yotsuba-clover-server";
  inherit (lib.importJSON ../package.json) version;

  src = lib.fileset.toSource {
    root = ../.;
    fileset = lib.fileset.difference srcFiles excludedFiles;
  };

  nodejs = nodejs_22;

  # Reads the hashes from package-lock.json, so dependency updates need no change here
  npmDeps = importNpmLock { npmRoot = ../.; };
  npmConfigHook = importNpmLock.npmConfigHook;

  nativeBuildInputs = [ makeWrapper ];

  installPhase = ''
    runHook preInstall

    npm prune --omit=dev --no-audit --no-fund
    mkdir -p $out/lib/yotsuba-clover
    cp -r package.json node_modules dist dist-server $out/lib/yotsuba-clover
    makeWrapper ${lib.getExe nodejs_22} $out/bin/yotsuba-clover-server \
      --add-flags $out/lib/yotsuba-clover/dist-server/index.js \
      --set NODE_ENV production

    runHook postInstall
  '';

  meta = {
    description = "Self-hosted streaming and homeserver app for Jellyfin";
    homepage = "https://github.com/nell-otsuka/Yotsuba-Clover";
    mainProgram = "yotsuba-clover-server";
    platforms = lib.platforms.linux;
  };
}
