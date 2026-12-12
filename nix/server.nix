{
  lib,
  buildNpmPackage,
  importNpmLock,
  makeWrapper,
  nodejs_22,
}:
buildNpmPackage {
  pname = "mieru-stream-server";
  inherit (lib.importJSON ../package.json) version;

  src = lib.fileset.toSource {
    root = ../.;
    fileset = lib.fileset.unions [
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
  };

  nodejs = nodejs_22;

  # Reads the hashes from package-lock.json, so dependency updates need no change here
  npmDeps = importNpmLock { npmRoot = ../.; };
  npmConfigHook = importNpmLock.npmConfigHook;

  nativeBuildInputs = [ makeWrapper ];

  installPhase = ''
    runHook preInstall

    npm prune --omit=dev --no-audit --no-fund
    mkdir -p $out/lib/mieru-stream
    cp -r package.json node_modules dist dist-server $out/lib/mieru-stream
    makeWrapper ${lib.getExe nodejs_22} $out/bin/mieru-stream-server \
      --add-flags $out/lib/mieru-stream/dist-server/index.js \
      --set NODE_ENV production

    runHook postInstall
  '';

  meta = {
    description = "Self-hosted streaming and homeserver app for Jellyfin";
    homepage = "https://github.com/nell-otsuka/Mieru-Stream";
    mainProgram = "mieru-stream-server";
    platforms = lib.platforms.linux;
  };
}
