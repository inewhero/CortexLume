# CortexLume for Linux

Download the x86-64 build from [GitHub Releases](https://github.com/inewhero/CortexLume/releases/latest). CortexLume ships a Debian package and a portable ZIP. Both include the scientific runtime and template data. Use a graphical session. The packages run without a separate Python or Node.js installation.

The [portable build](https://github.com/inewhero/CortexLume/actions/runs/52601544291) and [installed Debian package](https://github.com/inewhero/CortexLume/actions/runs/52686504671) for v1.4.0 passed runtime tests on Ubuntu 22.04 and 24.04 x64. Other distributions may have different system library or sandbox requirements. The release has no ARM64 binary or AppImage.

## Install the Debian package

Choose `CortexLume-<version>-linux-x64-setup.deb` for an application menu entry and a system command. Open a terminal in the download folder. The examples below use v1.4.1. Substitute the filename of the release you downloaded.

```sh
sudo apt install ./CortexLume-1.4.1-linux-x64-setup.deb
cortexlume
```

Launch CortexLume as your regular user. The package installs under `/opt/CortexLume` and provides `/usr/bin/cortexlume`. To upgrade, close the app and run the same installation command with the newer file. To uninstall, run `sudo apt remove cortexlume`.

## Run the portable ZIP

Choose `CortexLume-<version>-linux-x64-portable.zip` for a standalone folder. Extract it on Linux so the executable permissions and symlinks survive.

```sh
unzip CortexLume-1.4.1-linux-x64-portable.zip
cd CortexLume-linux-x64
./CortexLume
```

Keep the entire directory together, including `resources`. To add a launcher for your account, run `./install-desktop-entry.sh` in that directory. After moving or replacing the folder, run the script from its new location. It installs a desktop file under `${XDG_DATA_HOME:-$HOME/.local/share}/applications` and an icon under the same data root in `icons/hicolor/512x512/apps`.

## Open a project

Choose **Info Panel → Open** and select a `.cortexlume` file. File associations are not installed. For a first session, extract the optional examples ZIP and open `01-quick-start/quick-start.cortexlume`. See the [example guide](https://github.com/inewhero/CortexLume/wiki/Example-Dataset).

## Local MCP

Use `/usr/bin/cortexlume` for the Debian package or the absolute path to the extracted `CortexLume` executable. Configure `--mcp-stdio` and one `--mcp-root=/absolute/authorized/projects` argument per approved folder. See the [Agent Guide](../AGENT_README.md#install-and-connect).

Electron needs a display even in MCP mode. On a server with Xvfb, use `xvfb-run` as the command and put `-a` and the executable path before the MCP arguments. Do not set `ELECTRON_RUN_AS_NODE`. Check that `get_capabilities` reports assets ready before planning.

## Desktop requirements

Electron needs a graphical desktop and its native libraries. Typical Debian
packages include `libgtk-3-0t64`, `libnss3`, `libasound2t64`, `libgbm1`,
`libxss1`, and `libatk-bridge2.0-0t64`. For unattended testing, install `xvfb`
and run the smoke test under `xvfb-run -a`. Do not disable Chromium's sandbox
as an installation workaround; run the application as a regular user on a
system with working unprivileged user namespaces or correctly configured
Electron sandbox support. Ubuntu 24.04 can restrict unprivileged user namespaces
through AppArmor: a sandbox failure is an environment prerequisite failure, not
a reason to add `--no-sandbox`, disable AppArmor, or change system-wide sysctls.
The Ubuntu 24.04 CI runner installs an AppArmor profile granting `userns` only
to the extracted CortexLume executable, following the
[Ubuntu release guidance](https://discourse.ubuntu.com/t/ubuntu-24-04-lts-noble-numbat-release-notes/39890).
Chromium's sandbox and system-wide AppArmor restrictions remain enabled.

The Debian package configures an application-specific profile on systems with AppArmor 4 support. If local policy blocks the portable executable, prefer the Debian package or ask the system administrator to review the executable path.

## Develop

Use Node.js 24, the pinned pnpm 10.30.0, and Python **3.12**. Debian 13's default
Python may be newer; provide Python 3.12 separately rather than replacing the
system Python. For example, with an existing trusted `uv` installation:

```sh
uv python install 3.12
uv venv --python 3.12 .venv
uv pip install --python .venv/bin/python -e 'services/science[dev]'
pnpm install --frozen-lockfile
pnpm dev
```

If `python3.12` is already available, `python3.12 -m venv .venv` followed by
`.venv/bin/python -m pip install -e 'services/science[dev]'` works too.
The GUI and MCP automatically use `.venv/bin/python`. Set `CORTEXLUME_PYTHON`
to a Python 3.12 executable to override this; paths containing spaces are supported.

## Verify and package

```sh
pnpm typecheck
pnpm test
pnpm build
pnpm package:linux
xvfb-run -a pnpm smoke:packaged:mcp
# Requires a functional GL/software-rendering stack in the display session:
xvfb-run -a pnpm smoke:packaged:mcp-screenshot
```

`package:linux` builds the native science sidecar and a portable Electron ZIP:
`apps/desktop/out/make/zip/linux/<arch>/CortexLume-<version>-linux-<arch>-portable.zip`.

### Publish Linux release assets

After the GitHub Release exists, dispatch **Publish verified Linux release** with the tag and the successful **Linux CI** push run ID for the exact tagged commit. The workflow builds the Debian package from the tested portable ZIP and verifies installation, planning, exports, screenshots, GUI startup and removal on both supported Ubuntu versions. It then uploads both packages to the release.

Set `TAG` and `RUN_ID` to the release tag and matching Linux CI run ID before dispatching.

```sh
gh workflow run publish-linux-release.yml -f tag="$TAG" -f run_id="$RUN_ID"
```

The packaging script can also be run on Linux against an extracted portable app:
`sh scripts/package-linux-deb.sh <app-directory> <version> <output-directory>`.
