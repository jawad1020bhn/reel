#!/usr/bin/env bash
# Build the Blood/WebAssembly app (package `saves`) into blood/web/dist/.
#
# Modeled on anomalyco/blood's tools/ui-preview/build.sh: stage a throwaway
# workspace with std + the pkg/ui* libraries next to a copy of this package as
# pkg/saves, then `blood build saves --cdylib --target wasm32-unknown-unknown`.
# Blood compiles to LLVM IR and drives Clang 16+ / wasm-ld, so a working
# `blood` binary and a Clang toolchain must be on PATH (or set BLOOD=/path/to/blood).
#
#   BLOOD_SRC=/path/to/blood-checkout ./blood/web/build.sh [outdir]
#
# BLOOD_SRC defaults to blood/web/.stage/blood-src and is cloned from GitHub
# when missing. Output: surface.wasm, the vendored pkg/ui/web host JS, main.js,
# index.html and ui.wgsl. Serve dist/ over http(s) (any static server works);
# the app looks for library JSON in ../../data, ../data or ./data relative to
# the page, or at ?data=<url>.
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"          # blood/web
pkg_root="$(cd "$here/.." && pwd)"              # blood/
blood="${BLOOD:-blood}"
out="${1:-$here/dist}"
stage="$here/.stage/workspace"
blood_src="${BLOOD_SRC:-$here/.stage/blood-src}"

command -v "$blood" >/dev/null 2>&1 || {
    echo "error: '$blood' not found. Install Blood (see https://github.com/anomalyco/blood)" >&2
    echo "       and Clang 16+ for the wasm32 link, or set BLOOD=/path/to/blood." >&2
    exit 1
}
for lib in std pkg/verify pkg/abi pkg/color pkg/gpu pkg/motion pkg/ui; do
    [[ -d "$blood_src/$lib" ]] || {
        echo "error: $blood_src/$lib missing. Clone Blood or set BLOOD_SRC to a checkout:" >&2
        echo "       git clone https://github.com/anomalyco/blood \"$blood_src\"" >&2
        exit 1
    }
done

rm -rf "$stage"
mkdir -p "$stage/pkg/saves" "$out"

# Stage the libraries (same set as tools/ui-preview/build.sh) …
libs=(std pkg/verify pkg/abi pkg/color pkg/gpu pkg/motion pkg/ui)
for lib in "${libs[@]}"; do
    mkdir -p "$stage/$lib"
    cp -R "$blood_src/$lib/." "$stage/$lib/"
done
# … plus this app as pkg/saves (sources only: no web/, .stage/ or dist/).
for entry in "$pkg_root"/*; do
    base="$(basename "$entry")"
    case "$base" in web) continue ;; esac
    cp -R "$entry" "$stage/pkg/saves/$base"
done

printf 'Workspace { members: [%s, %s, %s] }\n' \
    '"std", "pkg/verify", "pkg/abi", "pkg/color", "pkg/gpu", "pkg/motion", "pkg/ui"' \
    '"pkg/ui/tokens", "pkg/ui/authority", "pkg/ui/doc", "pkg/ui/handoff", "pkg/ui/render_plan"' \
    '"pkg/ui/web", "pkg/saves"' > "$stage/workspace.blood"

(
    cd "$stage"
    export BLOOD_STD_STORE=0
    "$blood" --db db load . --all-errors
    "$blood" --db db build saves --cdylib --target wasm32-unknown-unknown -o surface.wasm
)

cp "$here"/{abi.js,editor.js,host.js,render.js,touch.js,trap.js,viewport.js,window.js,main.js,index.html,sw.js,manifest.webmanifest,site.config.js} "$out/"
mkdir -p "$out/assets/icons"
cp "$here"/assets/icons/* "$out/assets/icons/"
# hls.js (MSE fallback for .m3u8 on non-Safari) is a lazy-loaded vendor file;
# the release keeps one copy at the repo root (vendor/hls.min.js).
if [[ -f "$pkg_root/../vendor/hls.min.js" ]]; then
    cp "$pkg_root/../vendor/hls.min.js" "$out/hls.min.js"
else
    echo "warning: vendor/hls.min.js not found — HLS playback will fall back to native (Safari only)" >&2
fi
cp "$stage/surface.wasm" "$out/"
cp "$blood_src/pkg/ui/linux/shaders.wgsl.inc" "$out/ui.wgsl"

echo "built: $out (serve over http, e.g. python3 -m http.server --directory \"$out\" 8000)"
