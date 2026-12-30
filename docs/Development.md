# Development and scientific resources

## Related projects

CortexLume focuses on pre-acquisition layout design, anatomy-aware placement, and geometry QC. It complements rather than replaces the wider fNIRS and neuroimaging toolchain:

- [Cedalion](https://github.com/ibs-lab/cedalion) is a Python framework for fNIRS/DOT analysis and the upstream source of CortexLume's pinned ICBM152 surface-correspondence assets.
- [AtlasViewer](https://github.com/BUNPC/AtlasViewer) and [Homer3](https://github.com/BUNPC/Homer3) provide MATLAB workflows for probe registration, head modelling, photon simulation, and fNIRS analysis. CortexLume exports verified probe geometry as an AtlasViewer-compatible `.SD` bundle.
- [BrainNet Viewer](https://www.nitrc.org/projects/bnv/) visualizes brain surfaces, nodes, and networks. CortexLume exports cortical MNI optode coordinates as BrainNet node data.
- [MNE-NIRS](https://mne.tools/mne-nirs/stable/index.html) provides Python preprocessing, quality control, GLM analysis, and visualization for acquired fNIRS data; CortexLume's BIDS geometry can accompany the recording dataset used downstream.
- [Neurosynth Compose](https://neurostuff.github.io/compose-docs/) and [NiMARE](https://nimare.readthedocs.io/) support reproducible neuroimaging meta-analysis. Their statistical NIfTI outputs can be imported as CortexLume functional targets, while Quick Target provides a curated Neurosynth-derived starting point.
- [NIRS-BIDS](https://bids-specification.readthedocs.io/en/stable/modality-specific-files/near-infrared-spectroscopy.html) and [SNIRF](https://github.com/fNIRS/snirf) are community interoperability standards. CortexLume exports geometry and coordinate-system metadata but does not invent measurement time series.

## Scientific foundation

CortexLume uses pinned MNI152NLin6Asym, Cedalion ICBM152, Cedalion 25k surface-correspondence, and Harvard–Oxford probability-atlas assets. The same correspondence-backed geometry drives targeting, projection, atlas lookup, coverage, desktop interaction, and Agent planning.

Scientific assets are integrity-checked during build and at runtime. Reproducible asset preparation and validation are documented in [SCIENTIFIC_ASSET_PIPELINE.md](./SCIENTIFIC_ASSET_PIPELINE.md), [Quick Target data](./quick-target-data.md), and the [Quick Target QC report](./quick-target-qc-v1.md).

## Development

Requirements: Node.js 24, pnpm 10.30.0, and Python 3.12. The following setup is for Windows; see [Linux development](./LINUX.md#develop) for POSIX commands. Python development, build, and test scripts select the platform automatically.

```powershell
pnpm install
py -3.12 -m venv .venv
.\.venv\Scripts\python -m pip install -e "services/science[dev]"
$env:CORTEXLUME_PYTHON = "$PWD\.venv\Scripts\python.exe"
pnpm dev
```

Run checks with:

```powershell
pnpm typecheck
pnpm test
pnpm build
```

Create the Windows installer and portable package with `pnpm package:win`. On Linux, use `pnpm package:linux` to build the portable ZIP. See [Linux packaging and release checks](./LINUX.md#verify-and-package) for the Debian package. Build artifacts are written under `apps/desktop/out/make`.
