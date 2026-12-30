# CortexLume User Guide

CortexLume is a Windows and Linux desktop application for designing fNIRS source–detector arrays, placing them on a template head, checking functional and anatomical coverage, validating digitized geometry, and exporting results for downstream analysis.

[Watch the desktop demo (1080p)](./media/CortexLume.mp4)

![Optode Design, 3D Align and Info Panel with a Motor patch](./media/aligned.png)

## Start here

1. [Install CortexLume and complete the first launch](Installation-and-First-Launch).
2. Choose a [Neurosynth, atlas or NIfTI target](Functional-Targeting) if you want guided placement.
3. [Design an array and align it in 3D](Design-and-3D-Alignment).
4. If measured coordinates are available, [calibrate and match digitizer data](Digitizer-and-Five-Point-Calibration).
5. [Save the project or print a Setup PDF or export CSV, BIDS-NIRS, BrainNet, and AtlasViewer files](Projects-and-Exports).

## Research workflows

- [Turn a published peak into candidate layouts](Working-with-an-AI-Agent#from-a-paper-to-a-target)
- [Compare two contrasts with one holder](Functional-Targeting#compare-two-targets-with-the-same-holder)
- [Check short and long channels on a dense array](Design-and-3D-Alignment#solve-a-dense-or-irregular-array)
- [Interpret atlas probabilities alongside coverage](Design-and-3D-Alignment#read-three-different-results-for-one-channel)
- [Check a possible optode swap](Digitizer-and-Five-Point-Calibration#separate-registration-error-from-a-swapped-optode)
- [Prepare consistent views for a paper](Working-with-an-AI-Agent#make-a-figure-from-the-saved-design)

## The three work areas

- **Optode Design** is the 2D layout editor. Build S/D geometry, solve channels, edit channel numbers, and store reusable patch definitions here.
- **3D Align** is the anatomical workspace. Load one or more patches, place them independently, inspect projections, and compare geometry with functional or anatomical overlays.
- **Info Panel** controls the project, imports, exports, anatomy layers, projection settings, anatomical coverage, and the current selection.

The sidebars can be collapsed from the dividers. This gives the 3D workspace more room without changing the project.

## Recommended first session

Download the optional `CortexLume-*-examples.zip` from the same release page as the installer. Start with `01-quick-start/quick-start.cortexlume`, then use the other cases for irregular patches, digitizer matching, five-point entry, and NIfTI targeting. Follow the [Example Dataset guide](Example-Dataset) for the files, steps, and expected result of every case.

## Guides

- [Working with an AI Agent](Working-with-an-AI-Agent)
- [Installation and First Launch](Installation-and-First-Launch)
- [Example Dataset](Example-Dataset)
- [Design and 3D Alignment](Design-and-3D-Alignment)
- [Functional Targeting](Functional-Targeting)
- [Digitizer and Five-Point Calibration](Digitizer-and-Five-Point-Calibration)
- [Projects and Exports](Projects-and-Exports)

The human workflow for AI-assisted planning is covered in [Working with an AI Agent](Working-with-an-AI-Agent). Client configuration and tool-level operating rules remain in the repository's [Agent Guide](https://github.com/inewhero/CortexLume/blob/main/AGENT_README.md).
