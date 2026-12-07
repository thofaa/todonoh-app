#!/usr/bin/env bash
# Installs the built AppImage as a normal desktop app for the current user:
# stable binary path + hicolor icons + menu entry ("TODONOH").
set -euo pipefail
cd "$(dirname "$0")/.."

APP=$(find src-tauri/target/release/bundle/appimage -maxdepth 1 -name 'TODONOH_*_amd64.AppImage' | head -n 1)
[ -n "$APP" ] || {
    echo "AppImage not found - run 'cargo tauri build' first"
    exit 1
}

mkdir -p ~/Applications ~/.local/bin
install -m 755 "$APP" ~/Applications/todonoh.AppImage
# Keep the command available on PATH (~/.local/bin is normally on it).
ln -sfn ~/Applications/todonoh.AppImage ~/.local/bin/todonoh

for size in 32x32 128x128 256x256; do
    case $size in
        256x256) src=src-tauri/icons/128x128@2x.png ;;
        *) src=src-tauri/icons/$size.png ;;
    esac
    install -D -m 644 "$src" ~/.local/share/icons/hicolor/$size/apps/todonoh.png
done

mkdir -p ~/.local/share/applications
cat >~/.local/share/applications/TODONOH.desktop <<EOF
[Desktop Entry]
Type=Application
Name=TODONOH
Exec=$HOME/Applications/todonoh.AppImage
Icon=todonoh
Terminal=false
Categories=Office;
StartupWMClass=todonoh
Comment=Personal notes and todo packs
EOF

update-desktop-database ~/.local/share/applications 2>/dev/null || true
gtk-update-icon-cache -f -t ~/.local/share/icons/hicolor 2>/dev/null || true
echo "Installed: 'TODONOH' is now in your app menu (~/Applications/todonoh.AppImage)"
