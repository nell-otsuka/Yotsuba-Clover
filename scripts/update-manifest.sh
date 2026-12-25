#!/bin/sh
# Prints the file that tells installed desktop apps about a new version.
# scripts/update-manifest.sh <version> <folder with the apps and their .sig files> <download address>
set -eu
version="$1" dir="$2" address="$3"

platform() {
  jq -n --arg target "$1" --arg url "$address/$2" --rawfile signature "$dir/$2.sig" \
    '{($target): {url: $url, signature: ($signature | rtrimstr("\n"))}}'
}

{
  platform windows-x86_64-nsis "Yotsuba.Clover_${version}_x64-setup.exe"
  platform linux-x86_64-appimage "Yotsuba.Clover_${version}_amd64.AppImage"
  platform linux-x86_64-deb "Yotsuba.Clover_${version}_amd64.deb"
} | jq -s --arg version "$version" '{version: $version, platforms: add}'
