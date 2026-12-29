# Design and 3D Alignment

![Quick matrix and channel controls](./media/matrix.png)

## Build a patch in Optode Design

The 2D editor starts with a standard 5 × 3, 30 mm layout. Red circles are Sources (**S**), blue circles are Detectors (**D**), and the small numbered boxes are channels.

- Click an empty spot and choose **Add Source** or **Add Detector** to add an optode. Use **Advanced** to change snapping or place points freely.
- Drag an optode to move it. Drag empty space to pan the canvas.
- Adjust **Advanced → Optode Ø (mm)** when the physical optode diameter differs from the default. Projection uses the finite sphere, not a zero-size point.
- Expand **Quick Matrix** to set columns, rows, and pitch. **Build** replaces the current layout with a regular alternating S/D matrix; **Reverse S / D** swaps all roles.
- In **Channel Solver**, choose **Adjacent S/D** or **Distance (mm)** and click **Solve Channel** below the canvas. Once channels are available, the button changes to **Place in 3D**. Editing optodes or changing pairing criteria requires another solve.
- A dashed gray line passes through another optode. Check the indicated channel numbers. The solver retains the original source and detector endpoints.
- Expand **Channel Index** to edit channel numbers directly. The numbered boxes in the 2D canvas remain selectable, while the list is useful for large or multi-patch numbering schemes.

The editor fits both wide and tall layouts into the available canvas. Use the minus, percentage, and plus controls for manual zoom.

## Solve a dense or irregular array

Open the [irregular patch example](Example-Dataset#2-complex-irregular-patch) to try this on an asymmetric layout. Save a working copy before changing channel rules.

1. Choose a snapping pattern in **Advanced** that matches the holder. For a staggered row, try triangular snapping. Use free placement for a measured offset that falls between grid points.
2. Start with **Adjacent S/D** to inspect the local pattern. Look along the outside edge and around gaps where a missing neighbor changes the pattern.
3. Switch to **Distance (mm)** when the protocol specifies physical separation. Set the bounds, solve again and compare the endpoints in **Channel Index**. A wider range can introduce long diagonals even when none of the optodes moved.
4. On a crowded line, select the channel by number. Follow its source and detector IDs through the drawing. A long S to D path can run directly through a third optode and look like two short links. The intermediate point is not a channel endpoint.
5. After placement, check the separation in 3D. Keep a record of the final channel IDs alongside the acquisition system's wiring order.

For a concrete distance check, open the single LUMO tile. Its nine 10 mm and three 20 mm pairs form two groups. A 5 to 15 mm range selects the shorter group. A 5 to 25 mm range includes both. Compare the channel counts before changing any optode positions.

## Number multiple patches

**Advanced → Continue optode and channel numbering** is on by default. Each new placement offsets S, D and CH separately using the highest existing numbers, including hidden patches. For example, after S1–S8, D1–D7 and CH1–CH22, a second starter patch begins at S9, D8 and CH23.

Turn the option off before placement to keep the original numbers. Existing instances and library definitions stay unchanged. Use the patch ID to distinguish repeated numbers.

## Store and load reusable patches

### Built-in patches

Search **Patch Library** by device or array name. **Edit** copies the geometry and selects a matching channel range. The colored thumbnail shows the source and detector pattern. Loading a patch leaves the project's acquisition metadata unchanged.

| Preset | Geometry |
| --- | --- |
| Shimadzu LIGHTNIRS | [2 × 8 and single 2 × 4 holder examples](https://www.shimadzu.com/an/sites/shimadzu.com.an/files/pim/pim_document_file/brochures/10359/333_c297e103b.pdf#page=4) with nominal 30 mm pitch. |
| NIRx | [Prefrontal 8S/7D example](https://pmc.ncbi.nlm.nih.gov/articles/PMC7892769/) with approximate planar Fp, AF and F rows. [NIRx caps](https://nirx.net/nirscap) allow multiple configurations. |
| ninjaNIRS | Local 19-site example using the [18 mm hexagonal pattern](https://pmc.ncbi.nlm.nih.gov/articles/PMC11482177/). |
| LUMO | [Single tile](https://www.gowerlabs.co.uk/lumospecs) with three sources and four detectors. The [hexagonal geometry](https://pmc.ncbi.nlm.nih.gov/articles/PMC7995199/) gives nine 10 mm and three 20 mm channels. |
| HD diamond and ring | CortexLume examples with two source–detector distances per layout. |

These presets define editable 2D geometry. Check device wiring, channel order and individual fit before acquisition. Use [digitization](Digitizer-and-Five-Point-Calibration) for measured positions.

### Placement

Click **Place in 3D** to use the current design directly. To reuse it later, choose **Store patch**. In **Patch Library**, choose **3D** or drag the patch into **3D Align**. All three placement actions use the [active target](Functional-Targeting) when one is selected.

Multiple instances can be loaded on one head. Each P01, P02, and later instance has independent placement and local optode edits. Use ◉ to hide a patch and ∅ to show it again. Use × to delete that instance.

Built-in entries are read-only. To keep a variation, edit a copy and store it. Removing a saved library entry requires confirmation.

## Place a patch in 3D Align

The camera focuses on the first placement in an empty scene. Later placements preserve your view. If the best target position is occupied, check the placement message and inspect the alternative fit.

The 3D workspace separates camera control from patch control:

- drag the background to rotate the anatomical view;
- use **Array Control** to select **Patch** or **Single** editing;
- use the A/L/P/R controls to move the active patch over the head;
- use **−5°, −1°, +1°, +5°** to rotate its mapping in measured steps;
- enable **Single** only when one optode must be adjusted independently.

CortexLume warns when optodes from different patches are closer than the cross-patch overlap threshold. Move or rotate the active patch until it clears its neighbors. If you hide a patch for inspection, show it again before checking clearance.

## Reuse one holder on both sides

Store the solved design once. Place two copies and select each patch ID in turn. Name the placed instances in **Selection** so the side is clear, for example *Left temporal* and *Right temporal*. Use the 2D title to name the design and the library name field to rename a saved custom definition. Press Enter to commit or Escape to cancel.

Use **Patch** for a whole-holder adjustment. For a local correction, select an optode and switch to **Single**. Recheck its connected channels after the move. If a rigid holder cannot accommodate that correction, adjust the whole patch instead.

Show both copies, inspect the closest pair across the boundary and verify the IDs against the recording system. Save this two-sided arrangement as a project. A library entry stores the flat design.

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

Select an optode or channel in the 3D view to inspect scalp MNI, cortical MNI, distance, and the strongest Harvard–Oxford region probabilities in **Selection**. Both the tooltip and Selection show channel probabilities averaged along the channel path. For an optode, they use the cortical contact voxel. These probabilities can sum to less than 100% and are independent of regional coverage.

## Inspect anatomical coverage

Load at least one visible patch, then choose one of the mutually exclusive modes under **Anatomical Coverage**:

- **Overall Mosaic** colors the principal Harvard–Oxford cortical regions intersected by the channel geometry.
- **Single Region** isolates one region selected from the resulting list.

![Overall mosaic with a projected patch](./media/coverage.png)

Selecting the active mode again turns coverage off. Functional Map and Anatomical Coverage are alternative overlays; their underlying data remains available when you switch views.

## Read three different results for one channel

1. **Functional map.** Locate a channel over a prominent part of the target. The color belongs to the selected map. Read its own legend.
2. **Selection.** Click that channel and compare its atlas probabilities with those at each endpoint. A path crossing a regional boundary can have a different leading region from either optode. The midpoint label only identifies the channel.
3. **Single Region.** Inspect how much of the selected region the array reaches. A channel can lie well inside a large gyrus while the patch covers only a small part of it.

These views can agree even when the percentages differ. Use the channel result to describe local anatomical attribution and the coverage view to compare the extent of two designs. Neither value estimates the probability of observing a task response.

Next: [Functional Targeting](Functional-Targeting).
