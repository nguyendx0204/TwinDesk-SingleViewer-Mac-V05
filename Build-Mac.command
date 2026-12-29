#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
if [[ $(uname -s) != Darwin ]]; then echo 'Run this script on a Mac.'; exit 1; fi
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
for tool in node npm xcrun python3 rsync; do
  command -v "$tool" >/dev/null || { echo "Missing $tool. See SINGLE_VIEWER.md"; exit 1; }
done
xcrun --find swiftc >/dev/null
arch=${1:-$(uname -m)}
case "$arch" in x86_64) arch=x64;; arm64|x64) ;; *) exit 2;; esac
chmod +x mac/build-*.sh mac-helper/build.sh ios-control/build.sh ios-signer/build.sh mac/scripts/*.sh
cd mac
version=$(node -p 'require("./package.json").version')
npm ci
./build-app.sh "$arch"
app=dist/TwinDesk.app
for file in mac/mesh/virtual-ipc.js mac/mesh/virtual-space.html shared/virtual-space/coordinator.js; do
  cmp "../$file" "$app/Contents/Resources/app/$file"
done
test -x "$app/Contents/Resources/app/mac-helper/.build/release/macshare-helper-multi"
codesign --verify --deep "$app"
echo "Built $PWD/$app"
./build-dmg.sh "TwinDesk-SingleViewer-V0.5-$version-$arch.dmg"
hdiutil verify "dist/TwinDesk-SingleViewer-V0.5-$version-$arch.dmg"
if [[ -z "${CI:-}" ]]; then open -R "$app"; fi
