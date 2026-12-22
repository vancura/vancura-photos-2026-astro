#!/usr/bin/env bash
# Builds ultrahdr_app exactly as recorded in docs/spikes/pipeline.md (Step 1):
# libultrahdr v2.0.2 + upstream NEON colour fix 2472ff7a + scripts/patches/offsets-1-64.patch (Lightroom's 1/64
# gain-map offsets), with XMP output on.
# Needs: git, cmake, and Homebrew jpeg-turbo (brew install cmake jpeg-turbo).
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
dest="$root/tools/libultrahdr"
rm -rf "$dest"
mkdir -p "$dest"
git clone https://github.com/google/libultrahdr.git "$dest/src"
# pinned by full commit SHA (v2.0.2 and the NEON colour fix), not by tag or short hash
git -C "$dest/src" checkout e5f5a022fe96fc4dc2ee35c19f733a50df807abe
git -C "$dest/src" -c user.name=build -c user.email=build@localhost cherry-pick -n 2472ff7ad1f204f802495980c61b6a8c12fc1df0
git -C "$dest/src" apply "$root/scripts/patches/offsets-1-64.patch"
cmake -S "$dest/src" -B "$dest/build" -G "Unix Makefiles" -DCMAKE_BUILD_TYPE=Release -DUHDR_BUILD_TESTS=OFF \
    -DUHDR_BUILD_EXAMPLES=ON -DUHDR_WRITE_XMP=ON -DCMAKE_PREFIX_PATH="$(brew --prefix jpeg-turbo)"
cmake --build "$dest/build" -j 8
mkdir -p "$dest/bin"
cp "$dest/build/ultrahdr_app" "$dest/bin/ultrahdr_app"
echo "installed $dest/bin/ultrahdr_app"
