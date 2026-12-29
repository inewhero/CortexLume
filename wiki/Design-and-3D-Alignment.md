# Design and 3D Alignment

## Build a patch in Optode Design

The 2D editor starts with a standard 5 × 3, 30 mm layout. Red circles are Sources (**S**), blue circles are Detectors (**D**), and the small numbered boxes are channels.

- Click an empty spot and choose **Add Source** or **Add Detector** to add an optode. Use **Advanced** to change snapping or place points freely.
- Drag an optode to move it. Drag empty space to pan the canvas.
- Adjust **Advanced → Optode Ø mm** when the physical optode diameter differs from the default. Projection uses the finite sphere, not a zero-size point.
- Expand **Quick Matrix** to set columns, rows, and pitch. **Build** replaces the current layout with a regular alternating S/D matrix; **Reverse S / D** swaps all roles.
- In **Channel Solver**, choose **Adjacent S/D** or **Distance (mm)** and click **Solve Channel** below the canvas. Once channels are available, the button changes to **Place in 3D**. Editing optodes or changing pairing criteria requires another solve.
- A dashed gray line passes through another optode. Check the indicated channel numbers. The solver retains the original source and detector endpoints.
- Expand **Channel Index** to edit channel numbers directly. The numbered boxes in the 2D canvas remain selectable, while the list is useful for large or multi-patch numbering schemes.

The editor fits both wide and tall layouts into the available canvas. Use the minus, percentage, and plus controls for manual zoom.

## Store and load reusable patches

### Built-in patches

Search **Patch Library** by system or site. **Edit** copies the geometry and selects a matching channel range. The colored thumbnail shows the source and detector pattern. Loading a patch leaves the project's acquisition metadata unchanged.

| Preset | Geometry and placement |
| --- | --- |
| 10-20 Motor | Separate 3 × 3 arrays centered on C3 and C4. Load both for bilateral coverage. Each uses five sources and four detectors at 30 mm, following a [published motor task](https://link.springer.com/article/10.1186/s12984-020-00803-1). |
| 10-20 Frontal | The middle source of the lowest row sits at Fpz. The other two rows extend toward the crown, following a [3 × 5 example](https://faculty.ecnu.edu.cn/_upload/article/files/4b/24/7e1cf238467bbca92c457060f747/13d53112-7faa-4611-aa33-41ef992dd8ad.pdf#page=4). |
| 10-20 Occipital | CortexLume 3 × 3 example centered on [Oz](https://orca.cardiff.ac.uk/id/eprint/132436/1/2020estererphd.pdf#page=152). |
| 10-20 Cz cross | Fz, C3, Cz, C4 and Pz with intermediate sources at FCz, C1, C2 and CPz. |
| 10-10 and 10-5 | Nine template sites from FC1 to CP2 around Cz. The 10-5 example adds 16 interpolated positions at half steps in local coordinates. |
| Shimadzu LIGHTNIRS | [Forehead and bilateral holder examples](https://www.shimadzu.com/an/sites/shimadzu.com.an/files/pim/pim_document_file/brochures/10359/333_c297e103b.pdf#page=4) with nominal 30 mm pitch. The split layout uses a 60 mm gap. |
| NIRx | [Prefrontal 8S/7D example](https://pmc.ncbi.nlm.nih.gov/articles/PMC7892769/) with approximate planar Fp, AF and F rows. [NIRx caps](https://nirx.net/nirscap) allow multiple configurations. |
| ninjaNIRS | Local 19-site example using the [18 mm hexagonal pattern](https://pmc.ncbi.nlm.nih.gov/articles/PMC11482177/). |
| LUMO | [Single tile](https://www.gowerlabs.co.uk/lumospecs) with three sources and four detectors. The [hexagonal geometry](https://pmc.ncbi.nlm.nih.gov/articles/PMC7995199/) gives nine 10 mm and three 20 mm channels. |
| HD diamond and ring | CortexLume examples with two source–detector distances per layout. |

Standard site anchors apply on the bundled MNI152NLin6Asym scalp when no target is active. Actual cap positions vary with head circumference. Check device wiring, channel order and individual fit before acquisition. Use [digitization](Digitizer-and-Five-Point-Calibration) for measured positions.

### Placement

Click **Place in 3D** to use the current design directly. To reuse it later, choose **Store patch**. In **Patch Library**, choose **Load to 3D** or drag the patch into **3D Align**. All three placement actions use the [active target](Functional-Targeting) when one is selected.

Multiple instances can be loaded on one head. Each P01, P02, and later instance has independent placement and local optode edits. The eye control changes visibility; the × control deletes that instance.

## Place a patch in 3D Align

The 3D workspace separates camera control from patch control:

- drag the background to rotate the anatomical view;
- use **Array Control** to select **Patch** or **Single** editing;
- use the A/L/P/R controls to move the active patch over the head;
- use **−5°, −1°, +1°, +5°** to rotate its mapping in measured steps;
- enable **Single** only when one optode must be adjusted independently.

CortexLume warns when optodes from different patches are closer than the cross-patch overlap threshold. Resolve an overlap by moving or rotating the active patch, hiding a patch for inspection, or deleting the unwanted instance.

## Capture the scientific 3D view

Save the `.cortexlume` project first, arrange the camera, and set **Anatomy Layers** to the view you want to review. Choose the compact camera button in the upper-right corner of **3D Align**. An unsaved project is rejected because CortexLume has no safe project-relative destination yet.

The PNG is written beside the saved project under `CortexLume_Screenshots/`. Names include a timestamp and resolution; an existing file is never replaced. The capture uses the current 3D camera and current scientific visibility: anatomy surfaces, visible patches and channel edges, functional or anatomical-coverage surfaces, visible digitizer geometry, and enabled scientific point/channel labels are retained. The workspace background, ground grid, selection tooltips, controls, legends, progress messages, and other DOM interface elements are always omitted.

Screenshots are transparent, non-quantized 8-bit RGBA PNGs. PNG's required DEFLATE stage is lossless; CortexLume does not palette-quantize or apply JPEG-style lossy compression. Capture does not depend on WebGL `preserveDrawingBuffer`, and bounded pixel-ratio, edge-length, and total-pixel limits prevent accidental oversized allocations.

## Inspect anatomy and projection

Use **Info Panel → Anatomy Layers** to show or hide the scalp, gray matter, white matter, five-point references, 10–10 positions, position labels, channel numbers, and an active functional map. Gray- and white-matter color and opacity controls open from their color swatches.

Under **Projection**:

- **Scalp** keeps optode geometry on the scalp surface;
- **Cortex** places optode markers on the cortical surface.
- Enable **Anatomical Coverage** to adjust the automatic depth cap. Select a channel to see its effective depth or override it in **Selection**. Depth changes the sensitivity model and depth target. The cortical contact stays fixed.

Select an optode or channel in the 3D view to inspect scalp MNI, cortical MNI, distance, and the strongest Harvard–Oxford region probabilities in **Selection**. Atlas probability uses the cortical contact voxel for both optodes and channels. Values retain the atlas scale and may sum to less than 100%. Channel path averages in exports can differ.

## Inspect anatomical coverage

Load at least one visible patch, then choose one of the mutually exclusive modes under **Anatomical Coverage**:

- **Overall Mosaic** colors the principal Harvard–Oxford cortical regions intersected by the channel geometry.
- **Single Region** isolates one region selected from the resulting list.

Selecting the active mode again turns coverage off. Functional Map and Anatomical Coverage are alternative overlays; their underlying data remains available when you switch views.

Next: [Functional Targeting](Functional-Targeting).
