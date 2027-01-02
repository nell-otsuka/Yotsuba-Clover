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
    ../scripts/vitePwaPlugin.mjs
    ../server
    ../src
    ../tsconfig.json
    ../tsconfig.server.json
    ../vite.config.ts
  ];
  # Exclude runtime data and tests so local tokens never enter the Nix store
  serverSrc = lib.cleanSourceWith {
    src = lib.fileset.toSource {
      root = ../.;
      fileset = lib.fileset.difference srcFiles (lib.fileset.maybeMissing ../server/data);
    };
    filter = path: _type: baseNameOf path != "__tests__";
  };
in
buildNpmPackage {
  pname = "yotsuba-clover-server";
  inherit (lib.importJSON ../package.json) version;

  src = serverSrc;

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
