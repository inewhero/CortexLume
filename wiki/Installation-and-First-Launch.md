# Installation and First Launch

![First launch with the starter array](./media/design.png)

## Choose a download

Open the [latest release](https://github.com/inewhero/CortexLume/releases/latest) and expand **Assets**. Choose the file for your operating system and x64 processor. Both platforms include the scientific runtime and template data.

### Windows

Run `CortexLume-<version>-win-x64-setup.exe`. CortexLume opens after installation. Use the Desktop or Start Menu shortcut for later launches.

CortexLume uses a per-user installation under `%LOCALAPPDATA%\CortexLume`; the installer does not ask for a destination folder. Windows also registers **CortexLume Workstation** under Installed apps. To remove it, use Windows Installed apps or **Uninstall CortexLume** in the Start Menu. Project files are not removed during uninstall.

### Linux

On Ubuntu 22.04 or 24.04 x64, download `CortexLume-<version>-linux-x64-setup.deb`. Open a terminal in the download folder. For version 1.4.1, run

```sh
sudo apt install ./CortexLume-1.4.1-linux-x64-setup.deb
cortexlume
```

Use the filename you downloaded if the version differs. Start the app as your regular desktop user. The package also adds CortexLume to the application menu. See the [Linux guide](https://github.com/inewhero/CortexLume/blob/main/docs/LINUX.md) for updates, removal and MCP configuration.

### Portable ZIP

Extract the entire archive to a permanent folder. Keep the executable, libraries and `resources` together.

- **Windows**. Extract `CortexLume-<version>-win-x64-portable.zip` and launch `CortexLume.exe`.
- **Linux**. Extract `CortexLume-<version>-linux-x64-portable.zip` with `unzip`. Open the extracted `CortexLume-linux-x64` folder and run `./CortexLume`. Use `./install-desktop-entry.sh` there if you want a menu shortcut.

## First launch

The application opens directly into three work areas: **Optode Design**, **3D Align**, and **Info Panel**. The anatomical assets load locally. Wait until the head and cortical surfaces appear before placing patches or exporting scientific results.

CortexLume works offline for layout design and scientific processing. When a network connection is available, it silently checks the GitHub release feed. If a newer stable version exists, the title bar shows the update; selecting it opens the official release page.

## Learn with the optional examples

Download `CortexLume-<version>-examples.zip` from the release page and extract it anywhere outside the application installation folder. Each case is self-contained:

- `01-quick-start`: placed standard 5 × 3 patch;
- `02-irregular-patch`: complex active-cell-mask layout;
- `03-digitizer-five-point`: interactive landmark calibration;
- `04-digitizer-polhemus`: full-array digitizer correspondence;
- `05-nifti-functional-target`: validated NIfTI functional target.

Open a `.cortexlume` file with **Info Panel → Open**.

Next: [Design and 3D Alignment](Design-and-3D-Alignment).
