#!/bin/sh
# Packs the built app and server into one archive that only needs Node.js 22 to run.
# Run after `npm run build`: scripts/package-server.sh <version>
set -eu
version="$1"
name="yotsuba-clover-server-$version"
out="release/$name"

rm -rf "$out" "release/$name.tar.gz"
mkdir -p "$out"
cp -R dist dist-server "$out/"
cp package.json package-lock.json .env.example README.md "$out/"
(cd "$out" && npm ci --omit=dev --ignore-scripts --no-audit --no-fund)
tar -czf "release/$name.tar.gz" -C release "$name"
rm -rf "$out"
echo "release/$name.tar.gz"
