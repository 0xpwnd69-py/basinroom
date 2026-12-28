import { CELL, HEIGHT, SURFACES, WIDTH, validateStorm } from './model.mjs';

const STEPS = 12;
const MINUTE = 60;
const AREA = CELL ** 2;

export function runLandscape(map, input, width = WIDTH, height = HEIGHT) {
  const storm = validateStorm(input);
  const size = width * height;
  const water = new Float64Array(size);
  const infiltrated = new Float64Array(size);
  const peak = new Float64Array(size);
  const moved = new Float64Array(size);
  const heads = new Float64Array(size);
  const soilRate = Float64Array.from(map.surface, material => SURFACES[material].rate / MINUTE / STEPS);
  const soilCapacity = Float64Array.from(map.surface, material => SURFACES[material].capacity);
  const base = Float64Array.from(map.elevation, elevation => elevation * 1000);
  let rainTotal = 0;
  let soakTotal = 0;
  let discharged = 0;
  let peakFlow = 0;
  const frames = [];
  const series = [];

  function record(minute, flow) {
    let stored = 0;
    let wet = 0;
    let peakDepth = 0;
    for (const depth of water) {
      stored += depth;
      if (depth >= 5) wet++;
      peakDepth = Math.max(peakDepth, depth);
    }
    frames.push(Float32Array.from(water));
    series.push({
      minute, rain: rainTotal * AREA / 1000, infiltration: soakTotal * AREA / 1000,
      discharge: discharged * AREA / 1000, storage: stored * AREA / 1000,
      wetArea: wet * AREA, peakDepth, flow,
      residual: (rainTotal - soakTotal - discharged - stored) * AREA / 1000,
    });
  }

  function exchange(a, b) {
    const difference = heads[a] - heads[b];
    if (Math.abs(difference) <= 1e-10) return;
    const from = difference > 0 ? a : b;
    const to = difference > 0 ? b : a;
    // Each donor has at most four faces. The per-face cap keeps the sum of its
    // outgoing transfers below its available depth. Read from one common state.
    const flux = Math.min(water[from] * .22, Math.abs(difference) * .12);
    moved[from] -= flux;
    moved[to] += flux;
  }

  record(0, 0);
  for (let minute = 1; minute <= storm.rain + storm.drain; minute++) {
    const startingDischarge = discharged;
    const rain = minute <= storm.rain ? storm.rate / MINUTE / STEPS : 0;
    for (let step = 0; step < STEPS; step++) {
      rainTotal += rain * size;
      moved.fill(0);
      for (let i = 0; i < size; i++) {
        const available = water[i] + rain;
        const absorbed = Math.min(available, soilRate[i], Math.max(0, soilCapacity[i] - infiltrated[i]));
        water[i] = available - absorbed;
        infiltrated[i] += absorbed;
        soakTotal += absorbed;
        heads[i] = base[i] + water[i];
      }
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const i = y * width + x;
          if (x + 1 < width) exchange(i, i + 1);
          if (y + 1 < height) exchange(i, i + width);
        }
      }
      for (let i = 0; i < size; i++) water[i] += moved[i];
      for (const index of map.outlets) {
        const drain = water[index] * .38;
        water[index] -= drain;
        discharged += drain;
      }
      for (let i = 0; i < size; i++) peak[i] = Math.max(peak[i], water[i]);
    }
    const flow = (discharged - startingDischarge) * AREA / MINUTE;
    peakFlow = Math.max(peakFlow, flow);
    record(minute, flow);
  }
  return { frames, series, peak: Float32Array.from(peak), peakFlow };
}

export function compareProject(project) {
  return {
    baseline: runLandscape(project.baseline, project.storm),
    proposal: runLandscape(project.proposal, project.storm),
  };
}

export function comparisonCsv(comparison) {
  const fields = ['rain', 'infiltration', 'discharge', 'storage', 'flow', 'wetArea', 'peakDepth', 'residual'];
  const units = ['m3', 'm3', 'm3', 'm3', 'lps', 'm2', 'mm', 'm3'];
  const sides = ['baseline', 'proposal'];
  const columns = sides.flatMap(side => fields.map((field, index) => `${side}_${field}_${units[index]}`));
  const rows = comparison.baseline.series.map((value, index) => [
    value.minute, ...sides.flatMap(side => fields.map(field => comparison[side].series[index][field].toFixed(6))),
  ].join(','));
  return ['minute,' + columns.join(','), ...rows].join('\n') + '\n';
}
