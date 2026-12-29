# Working with an AI Agent

> I’m studying music perception. Can you show me three ways to place our array?

Start with a question like that. Give your agent a paper, a cap drawing or an existing project if you have one. You can refine the design in conversation as soon as you see the first result.

![An array open for visual review in CortexLume](./media/aligned.png)

## Connect once

> Install CortexLume and connect it to this agent using the [Agent Guide](https://github.com/inewhero/CortexLume/blob/main/AGENT_README.md).

Choose a study folder for CortexLume to read and write. Let the agent configure the connection and verify the installation. If a tool fails later, ask the agent to diagnose it and retry within that folder. Keep the original design constraints intact.

## From a paper to a target

> Where did this paper find the strongest response to music? Show me the evidence.

An agent with access to the paper can extract the contrast, hemisphere, coordinate space and peak table. Ask to see the source table or figure before using the coordinates. A peak for music versus silence may differ from a peak for music versus speech.

> Try their right temporal peak. How does that compare with the Music map?

Use the reported peak only after confirming its space and axis convention. The planner accepts RAS+ MNI coordinates. If the paper says Talairach or leaves the space unclear, ask the agent to flag that gap. You can explore the Neurosynth map separately without claiming to reproduce the paper.

A peak, a Harvard–Oxford region and a statistical map answer different questions. Keep a separate project for each target you want to compare. See [Functional Targeting](Functional-Targeting#choose-the-evidence-for-placement).

## Try a design before specifying every detail

> We have one LIGHTNIRS 2 × 4 holder. What fits over that target?

The agent can look up the preset and compare placements without asking you to enter every optode. If you leave the hardware open, the standard starting point is one alternating 5 × 3 patch at 30 mm pitch, with 25 to 40 mm channels and no short channels. Tell the agent early if the cap or acquisition system imposes a limit.

> Show me the best fit and the one least affected by a small shift.

Ask for the coverage and robustness results side by side. The same candidate may lead on both. For a fair comparison, keep the target, geometry and channel rules fixed. Check the proposed location against hair, ear clearance and holder access on the actual cap.

> Open the second one. Keep the first as a backup.

The agent can save separate editable projects. Open the chosen one in **3D Align**, check the channel paths and save any changes. The original planning scores describe the proposed placement. After moving optodes, review the edited geometry again.

![Inspecting cortical contacts before deciding on a placement](./media/cortex.png)

## Make a figure from the saved design

> Show me the whole workspace first.

The agent can return a preview of all three panels from the saved project. Use it to check the layout, target and selection of layers. Save any desktop edits before requesting another preview.

> Make a transparent right-side view and a top view for Figure 2.

Scientific PNGs omit the interface, background and legend. For a comparison across designs, keep camera poses, dimensions and visible layers consistent. Ask the agent to record them with the project filename and hash. With access to plotting tools it can assemble the panels and add a shared legend using the actual map scale.

> Draft a caption and cite the source of the target.

Identify the template, target source, projection and channel criteria. Distinguish planned locations from digitized measurements. A literature map on the template shows the design rationale. It does not show an experimental response from your participants.

## Take the design to the lab

> Prepare the probe for AtlasViewer and the nodes for BrainNet.

The agent can create both [export bundles](Projects-and-Exports#export-with-an-ai-agent) and report their paths and warnings. Open them in the appropriate downstream software. For the technician, use **Export → Setup PDF** in CortexLume. After acquisition, compare the [digitized positions](Digitizer-and-Five-Point-Calibration) with the saved plan.

Paper retrieval, bibliography management and figure assembly depend on the tools connected to your agent. CortexLume supplies the planning, project, capture and export steps.
