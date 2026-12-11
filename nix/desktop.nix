{
  lib,
  rustPlatform,
  cargo-tauri,
  glib-networking,
  gst_all_1,
  gtk3,
  libsoup_3,
  pkg-config,
  webkitgtk_4_1,
  wrapGAppsHook3,
}:
rustPlatform.buildRustPackage {
  pname = "mieru-stream";
  inherit (lib.importJSON ../package.json) version;

  src = lib.fileset.toSource {
    root = ../src-tauri;
    fileset = lib.fileset.unions [
      ../src-tauri/Cargo.lock
      ../src-tauri/Cargo.toml
      ../src-tauri/build.rs
      ../src-tauri/capabilities
      ../src-tauri/gen
      ../src-tauri/icons
      ../src-tauri/launcher
      ../src-tauri/src
      ../src-tauri/tauri.conf.json
      ../src-tauri/tauri.linux.conf.json
    ];
  };

  cargoLock.lockFile = ../src-tauri/Cargo.lock;

  nativeBuildInputs = [
    cargo-tauri.hook
    pkg-config
    wrapGAppsHook3
  ];

  buildInputs = [
    # Secure connections
    glib-networking
    gtk3
    libsoup_3
    webkitgtk_4_1
  ]
  # Video and sound
  ++ (with gst_all_1; [
    gst-libav
    gst-plugins-bad
    gst-plugins-base
    gst-plugins-good
    gstreamer
  ]);

  meta = {
    description = "Desktop app for Mieru Stream servers";
    homepage = "https://github.com/nell-otsuka/Mieru-Stream";
    mainProgram = "mieru-stream";
    platforms = lib.platforms.linux;
  };
}
