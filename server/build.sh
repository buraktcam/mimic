#!/bin/sh
# mimic'i derler: build/mimic.exe (Windows) ve build/mimic-linux (deneme için)
#
#   GITHUB_REPO=kullanici/mimic ./build.sh
#
# GITHUB_REPO verilirse uygulama içi güncelleme o deponun GitHub
# Releases sayfasındaki latest.json dosyasına bakar.
set -e
cd "$(dirname "$0")"
LDFLAGS="-s -w"
if [ -n "$GITHUB_REPO" ]; then
  LDFLAGS="$LDFLAGS -X main.updateURL=https://github.com/$GITHUB_REPO/releases/latest/download/latest.json"
fi
mkdir -p ../build
go vet ./...
go build -ldflags "$LDFLAGS" -o ../build/mimic-linux .
GOOS=windows GOARCH=amd64 go build -trimpath -ldflags "$LDFLAGS -H=windowsgui" -o ../build/mimic.exe .
ls -la ../build
