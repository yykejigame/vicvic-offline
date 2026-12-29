#!/usr/bin/env bash
# Build the offline / no-login / third-party-API VicVic app for macOS.
#
# Usage:
#   ./scripts/build.sh                # arm64 (default)
#   ARCH=x64 ./scripts/build.sh       # x64
#   BASE_DMG=/path/to/VicVic.dmg ./scripts/build.sh
#
# Requirements: macOS, node/npx (for @electron/asar), Xcode command line tools, hdiutil, codesign, curl.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
ARCH="${ARCH:-arm64}"
BASE_DMG="${BASE_DMG:-}"
WORK="$ROOT/.build"
DIST="$ROOT/dist"
mkdir -p "$WORK" "$DIST"

# 1. Download the original VicVic 2.3.5 DMG if not provided.
if [ -z "$BASE_DMG" ]; then
  BASE_DMG="$WORK/VicVic-2.3.5-${ARCH}.dmg"
  if [ ! -f "$BASE_DMG" ]; then
    echo "==> Downloading original VicVic 2.3.5 (${ARCH}) from official CDN..."
    curl -fL "https://cdn.vicvic.im/dmg/VicVic-2.3.5-${ARCH}.dmg" -o "$BASE_DMG"
  fi
fi
[ -f "$BASE_DMG" ] || { echo "Base DMG not found: $BASE_DMG" >&2; exit 1; }

# 2. Pack patched app source into 2.3.5.asar.
echo "==> Packing app/ -> 2.3.5.asar ..."
npx --yes @electron/asar pack "$ROOT/app" "$WORK/2.3.5.asar"

# 3. Mount original DMG and copy the Electron runtime shell.
ATTACH_OUT="$(hdiutil attach "$BASE_DMG" -nobrowse -readonly)"
MNT="$(printf '%s\n' "$ATTACH_OUT" | tail -n 1 | awk -F '\t' '{print $NF}')"
cleanup_mnt() { [ -n "${MNT:-}" ] && hdiutil detach "$MNT" >/dev/null 2>&1 || true; }
trap cleanup_mnt EXIT
APP="$WORK/VicVic.app"
rm -rf "$APP"
cp -RX "$MNT/VicVic.app" "$APP"

# 4. Inject our patched asar and ad-hoc sign.
cp "$WORK/2.3.5.asar" "$APP/Contents/Resources/app/2.3.5.asar"
# Local Vision analysis: shipped alongside the ASAR, no runtime compiler needed.
CPU="$ARCH"
[ "$CPU" != x64 ] || CPU=x86_64
mkdir -p "$APP/Contents/Helpers"
xcrun swiftc -O -target "$CPU-apple-macos13.0" "$ROOT/scripts/art_probe.swift" -o "$APP/Contents/Helpers/VicVicArtProbe"
codesign --force --sign - "$APP/Contents/Helpers/VicVicArtProbe"
xcrun swiftc -O -target "$CPU-apple-macos13.0" "$ROOT/scripts/motion_probe.swift" -o "$APP/Contents/Helpers/VicVicMotionProbe"
codesign --force --sign - "$APP/Contents/Helpers/VicVicMotionProbe"
xcrun swiftc -O -target "$CPU-apple-macos13.0" "$ROOT/scripts/cast_probe.swift" -o "$APP/Contents/Helpers/VicVicCastProbe"
codesign --force --sign - "$APP/Contents/Helpers/VicVicCastProbe"
xcrun swiftc -O -target "$CPU-apple-macos13.0" "$ROOT/scripts/dialogue_probe.swift" -o "$APP/Contents/Helpers/VicVicDialogueProbe"
codesign --force --sign - "$APP/Contents/Helpers/VicVicDialogueProbe"
codesign --force --deep --sign - "$APP" >/dev/null
codesign --verify --deep --strict "$APP"
codesign --verify --verbose=1 "$APP" 2>&1 | tail -1

# 5. Build distributable DMG.
STAGE="$WORK/dmg"
rm -rf "$STAGE"
mkdir -p "$STAGE"
cp -RX "$APP" "$STAGE/VicVic.app"
ln -s /Applications "$STAGE/Applications"
OUT="$DIST/VicVic-2.3.5-${ARCH}-offline.dmg"
hdiutil create -volname "VicVic" -srcfolder "$STAGE" -ov -format UDZO "$OUT" >/dev/null
echo "==> Done: $OUT"
