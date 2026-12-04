#!/bin/sh
# Yeni sürüm paketi hazırlar: release/mimic.exe + release/latest.json
#
#   GITHUB_REPO=kullanici/mimic ./release.sh "Bu sürümde neler değişti"
#
# Sürüm numarası main.go'daki `version` sabitinden alınır. Çıkan iki dosyayı
# GitHub'da "v<sürüm>" etiketli yeni bir Release'e yükle.
set -e
cd "$(dirname "$0")"
[ -n "$GITHUB_REPO" ] || { echo "GITHUB_REPO=kullanici/depo vermelisin"; exit 1; }
VERSION=$(sed -n 's/^const version = "\(.*\)"$/\1/p' main.go)
[ -n "$VERSION" ] || { echo "main.go içinde sürüm bulunamadı"; exit 1; }
NOTES=${1:-""}
./build.sh
mkdir -p ../release
cp ../build/mimic.exe ../release/mimic.exe
SUM=$(sha256sum ../release/mimic.exe | cut -d' ' -f1)
python3 - "$VERSION" "$GITHUB_REPO" "$SUM" "$NOTES" > ../release/latest.json <<'PY'
import json, sys
v, repo, s, notes = sys.argv[1:5]
print(json.dumps({"version": v, "url": f"https://github.com/{repo}/releases/download/v{v}/mimic.exe", "sha256": s, "notes": notes}, ensure_ascii=False, indent=2))
PY
echo "Hazır: release/mimic.exe ve release/latest.json (sürüm $VERSION, etiket v$VERSION)"
