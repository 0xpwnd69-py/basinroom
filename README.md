# Basinroom

Basinroom is a local browser studio for comparing how rain moves across two landscapes. Start from a synthetic site, edit its elevation, land cover, or edge outlets, then apply the same storm to both versions of the site.

[Open Basinroom](https://0xpwnd69-py.github.io/basinroom/) · [Engineering case study](https://0xpwnd69-py.github.io/studies/basinroom/)

![Basinroom running the library courtyard and its planted proposal side by side](docs/workspace.webp)

## Run an experiment

1. Choose a study site. The courtyard starts with paving in the baseline and a shallow rain garden in the proposal.
2. Select a landscape and a tool. Paint surface material, raise or lower terrain, toggle edge outlets, or inspect a cell. The arrow keys move the inspection point on a focused map. Space applies the tool.
3. Set rainfall intensity, duration, and drawdown. Select **Run comparison**.
4. Scrub the shared timeline and inspect water balance and outlet flow. **Depth change** shows where the proposal has more or less water than the baseline at that minute. **Peak depth** shows the maximum modeled depth at each cell over the entire run.
5. Export the two landscapes and the storm as a project file, minute-by-minute results as CSV, or the current comparison as an image.

The latest draft for each study site is stored locally when the browser permits it. Save a project file to keep a named copy, carry the experiment to another browser, or reuse it after importing another draft for the same site. Basinroom makes no network requests with project data.

## Model

The model is a uniform 120 × 80 m grid of 2 m cells, with one 5-second time step and saved frames each minute. Rain is applied uniformly. Each soil type has a fixed maximum infiltration rate and finite cumulative capacity. Cells exchange water across shared faces based on the difference between their water-surface elevations. Each transfer uses the same start-of-transfer state and is capped at 22% of donor depth per face. Selected perimeter cells then drain a fixed fraction of water per step. Other edges are closed.

The volume ledger is rainfall = infiltration + discharge + surface storage + numerical residual. Outlet flow is the average over the preceding minute. The CSV reports a residual so conservation can be checked independently of the visualization.

Basinroom demonstrates surface runoff on synthetic sites. It does not model pipe networks, groundwater, open-channel momentum, calibrated hydraulic coefficients, or real-world flood likelihood. Use a validated model and local data for engineering decisions. [EPA SWMM](https://www.epa.gov/water-research/storm-water-management-model-swmm)

## Architecture

```mermaid
flowchart LR
  A[Terrain editor and storm settings] --> B[Validated project JSON]
  B --> C[Browser worker]
  C --> D[Baseline run]
  C --> E[Proposal run]
  D --> F[Minute frames and volume ledger]
  E --> F
  F --> G[Synchronized maps, chart, CSV and image]
  B --> H[Local storage and shareable files]
```

`model.mjs` owns project validation, terrain presets, and editing. `engine.mjs` runs deterministic comparisons with no DOM or network dependency. The browser worker transfers typed arrays back to the workspace, where `render.mjs` draws the maps and chart. Input is limited to one fixed grid, bounded physical values, and 256 KiB per project file.

## Develop

```sh
npm test
python -m http.server 8080 --bind 127.0.0.1
```

Open `http://127.0.0.1:8080/`. Tests check water conservation, directional flow, soil saturation, deterministic runs, outlet accounting, schema validation, and shared CSV output. No npm dependency installation is required. Published under the MIT license.
