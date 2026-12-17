# TODONOH

<p align="center">
  <img src="ui/favicon.svg" width="150" alt="todonoh"><br>
  <strong>small offline notes app: packs of notes, stored locally in SQLite, wrapped in a
Tauri 2 desktop window, no local web server</strong>
</p>

## Features

- Packs (named collections) and notes inside them.
- Add, rename, check off, and delete notes. Add, rename, and delete packs.
- Star packs and notes for a gold highlight and star badge; the active starred
  pack also shows its star next to the header title.
- Each note can hold a free-form extra note below it; it stays collapsed until
  hovered or expanded with its chevron.
- One three-dot menu per note (star, edit, extra note, delete) and one per pack
  (star, rename, delete).

## Run in development

```bash
cargo tauri dev
```

## Build

```bash
cargo tauri build
```

On a low-memory machine, limit Cargo's parallelism:

```bash
CARGO_BUILD_JOBS=2 cargo tauri build -- --jobs 2
```

Outputs:

- binary: `src-tauri/target/release/todonoh`
- deb: `src-tauri/target/release/bundle/deb/TODONOH_0.2.0_amd64.deb`
- appimage: `src-tauri/target/release/bundle/appimage/TODONOH_0.2.0_amd64.AppImage`

## Install for the current user

```bash
bash scripts/install-app.sh
```

Installs the AppImage to `~/Applications/todonoh.AppImage`, links the `todonoh`
command into `~/.local/bin` (on PATH), and adds the app menu entry.

## Tests

```bash
cd src-tauri && cargo test
```

Covers adding, renaming, checking, deleting, cascade delete, ordering, and
validation at the database layer.

## Layout

```
ui/                 static HTML/CSS/JS frontend (no build step)
src-tauri/src/      Rust backend: SQLite store + Tauri commands
src-tauri/icons/    desktop icons
scripts/            install helper
```
