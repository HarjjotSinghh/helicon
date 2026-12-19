# Linux AppImage build

Runbook for building `Helicon_<version>_amd64.AppImage` on this Arch machine.
The plain upstream recipe fails here for two local toolchain reasons (fixed once, documented below).

## Build

From the repo root:

```sh
npm run build --workspace @helicon/daemon --workspace @helicon/ui --workspace @helicon/server
export PATH="$HOME/.cache/tauri:$PATH"
HELICON_NODE_TARGET=x86_64-unknown-linux-gnu npm run tauri --workspace helicon-desktop -- \
  build --target x86_64-unknown-linux-gnu --bundles appimage \
  --config '{"bundle":{"createUpdaterArtifacts":false}}'
```

Result:

```
apps/desktop/src-tauri/target/x86_64-unknown-linux-gnu/release/bundle/appimage/Helicon_<version>_amd64.AppImage
```

Notes:

- `PATH` must include `~/.cache/tauri`, otherwise the bundler fails with
  `Could not find plugin: gtk`.
- `HELICON_NODE_TARGET` picks the Node sidecar (`binaries/helicon-node-*`); without it
  the wrong platform runtime can be bundled.
- `createUpdaterArtifacts: false` skips updater signing (no key on a dev machine).
  Release builds via CI sign as usual.

## Verify a built AppImage

```sh
./Helicon_<version>_amd64.AppImage --appimage-extract  # -> squashfs-root/
squashfs-root/usr/bin/helicon-node --version
grep -c "museEcho" squashfs-root/usr/lib/Helicon/resources/server.cjs  # 0 unless the title change is in the tree
diff -rq apps/web/dist squashfs-root/usr/lib/Helicon/resources/frontend  # must match a fresh web build
```

Serving smoke test (no display needed):

```sh
squashfs-root/usr/bin/helicon-node squashfs-root/usr/lib/Helicon/resources/server.cjs \
  --port 18081 --data-dir :memory: --static squashfs-root/usr/lib/Helicon/resources/frontend &
curl -s -o /dev/null -w "%{http_code}\n" http://127.0.0.1:18081/  # want 200
```

## One-time local fixes (already applied on this machine)

Both live in `~/.cache/tauri` (Tauri re-downloads anything deleted there, so
revert = delete the file).

1. **Old `strip` in cached linuxdeploy.**
   `linuxdeploy-x86_64.AppImage` (2024) bundles a `strip` that cannot read
   `.relr.dyn` sections in current system libs, so bundling dies with
   `Strip call failed ... unknown type [0x13]`.
   Fix: the AppImage was extracted to `~/.cache/tauri/linuxdeploy-fixed/`,
   its `usr/bin/strip` replaced with the system strip, and the cached
   `linuxdeploy-x86_64.AppImage` replaced with a tiny trampoline binary that
   drops Tauri's `--appimage-extract-and-run` flag and execs the fixed tree.
   (A shell-script wrapper does not work: Tauri/Node spawn it with `ENOENT`.)
   Trampoline source (`tramp.c`):
   ```c
   #include <unistd.h>
   int main(int argc, char *argv[]) {
   if (argc > 1) { argv[1] = argv[0]; argv++; }
   execv("/home/peter/.cache/tauri/linuxdeploy-fixed/AppRun", argv);
   return 127;
   }
   ```
   The pre-fix binary is kept at `~/.cache/tauri/linuxdeploy-x86_64.AppImage.orig`.
2. **GTK plugin assumes a pixbuf loaders dir.**
   `linuxdeploy-plugin-gtk.sh` copies `/usr/lib/gdk-pixbuf-2.0/2.10.0`, which does
   not exist on Arch (loaders are built into the lib). The cached plugin is
   patched with a `[ -d ... ]` guard that skips the copy with a warning.

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| `Strip call failed ... unknown type [0x13]` | Old bundled `strip` (see fix 1) | Re-apply fix 1 |
| `Failed to run plugin: gtk`, missing `gdk-pixbuf-2.0/2.10.0` | Unpatched GTK plugin (see fix 2) | Re-apply fix 2 |
| `Could not find plugin: gtk` | Tools dir not on `PATH` | `export PATH="$HOME/.cache/tauri:$PATH"` and rebuild |
| `No such file or directory (os error 2)` at bundle step | Cached `linuxdeploy-x86_64.AppImage` is a shell script | Replace with the compiled trampoline (see fix 1) |
