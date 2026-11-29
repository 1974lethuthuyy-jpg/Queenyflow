#!/usr/bin/env bash
# Đóng gói bản phát hành cho Windows của Minh Phát: dist/quanlykho-<version>.zip
set -euo pipefail
cd "$(dirname "$0")/.."
VERSION=$(grep -m1 -oE '^## [0-9]+\.[0-9]+\.[0-9]+' CHANGELOG.md | cut -c4-)
mkdir -p dist
rm -f "dist/quanlykho-$VERSION.zip"
zip -qr "dist/quanlykho-$VERSION.zip" quanlykho.py data scripts/install-windows.bat README.md CHANGELOG.md
echo "dist/quanlykho-$VERSION.zip"
