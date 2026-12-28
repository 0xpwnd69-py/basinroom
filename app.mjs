import {
  WIDTH, HEIGHT, PRESETS, SURFACES, MAX_IMPORT_BYTES, brush, copyLandscape, makeProject,
  toggleOutlet, validateProject, validateStorm,
} from './model.mjs';
import { comparisonCsv } from './engine.mjs';
import { drawHydrograph, drawMap } from './render.mjs';

const byId = id => document.getElementById(id);
const sides = ['baseline', 'proposal'];
const storageKey = 'basinroom:project:v1';
const undo = [];
const redo = [];
const measure = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });
const saved = restore();
const drafts = saved.drafts;
let project = drafts.get(saved.active) || makeProject();
let comparison = null;
let worker;
let playing;
let minute = 0;
let point = { x: 31, y: 26 };

function restore() {
  const drafts = new Map();
  let active = 'court';
  try {
    const data = JSON.parse(localStorage.getItem(storageKey));
    const candidates = Array.isArray(data?.drafts) ? data.drafts.slice(0, 3) : data ? [data] : [];
    for (const candidate of candidates) {
      try {
        const project = validateProject(candidate);
        drafts.set(project.site, project);
        active = project.site;
      } catch {
        // An incompatible draft does not affect the other sites.
      }
    }
    if (drafts.has(data?.active)) active = data.active;
  } catch {
    // A missing, incompatible or disabled store does not prevent a new experiment.
  }
  return { drafts, active };
}

function persist() {
  drafts.set(project.site, project);
  try {
    localStorage.setItem(storageKey, JSON.stringify({ active: project.site, drafts: [...drafts.values()] }));
  } catch {
    // Project files are available even when the browser disables local storage.
  }
}

function announce(message, error = false) {
  byId('status').textContent = message;
  byId('status').classList.toggle('error', error);
}

function stop() {
  clearInterval(playing);
  playing = undefined;
  byId('play').textContent = 'Play';
}

function invalidate(message = 'Changes are ready. Run the comparison again.') {
  worker?.terminate();
  worker = undefined;
  comparison = null;
  stop();
  minute = 0;
  byId('run').disabled = false;
  render();
  announce(message);
}

function useProject(next) {
  project = next;
  undo.length = 0;
  redo.length = 0;
  populate();
  persist();
  run();
}

function populate() {
  byId('preset').value = project.site;
  byId('preset-description').textContent = PRESETS[project.site].description;
  for (const field of ['rate', 'rain', 'drain']) byId(field).value = project.storm[field];
}

function snapshot() {
  return { baseline: copyLandscape(project.baseline), proposal: copyLandscape(project.proposal) };
}

function remember() {
  undo.push(snapshot());
  if (undo.length > 20) undo.shift();
  redo.length = 0;
}

function navigateHistory(source, destination) {
  if (!source.length) return;
  destination.push(snapshot());
  Object.assign(project, source.pop());
  persist();
  invalidate();
}

function run() {
  let nextStorm;
  try {
    nextStorm = validateStorm(Object.fromEntries(['rate', 'rain', 'drain'].map(key => [key, byId(key).valueAsNumber])));
  } catch (error) {
    announce(error.message, true);
    return;
  }
  project.storm = nextStorm;
  persist();
  stop();
  worker?.terminate();
  byId('run').disabled = true;
  announce('Simulating both landscapes…');
  let current;
  try {
    current = new Worker(new URL('./worker.mjs', import.meta.url), { type: 'module' });
  } catch {
    byId('run').disabled = false;
    announce('Open Basinroom through a web server to run the model.', true);
    return;
  }
  worker = current;
  const settle = callback => {
    if (worker !== current) return;
    current.terminate();
    worker = undefined;
    byId('run').disabled = false;
    callback();
  };
  current.addEventListener('message', ({ data }) => settle(() => {
    if (data.error) {
      announce(data.error, true);
      return;
    }
    comparison = data.comparison;
    minute = project.storm.rain;
    render();
    announce('Both runs are ready. Scrub the timeline to compare them.');
  }));
  current.addEventListener('error', () => settle(() => announce('The simulation worker could not start.', true)));
  current.postMessage(project);
}

function node(tag, text) {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = text;
  return element;
}

function renderBalance() {
  const tbody = byId('balance');
  if (!comparison) {
    const row = node('tr');
    const cell = node('td', 'Run a comparison to see the water balance.');
    cell.colSpan = 4;
    row.append(cell);
    tbody.replaceChildren(row);
    byId('chart-note').textContent = 'Average litres per second in each minute.';
    return;
  }
  const baseline = comparison.baseline.series[minute];
  const proposal = comparison.proposal.series[minute];
  const rows = [
    ['rain', 'Rainfall', 'm³'], ['infiltration', 'Infiltrated', 'm³'],
    ['storage', 'On the surface', 'm³'], ['discharge', 'Outlet volume', 'm³'],
    ['wetArea', 'Area with ≥ 5 mm', 'm²'],
  ];
  tbody.replaceChildren(...rows.map(([key, label, unit]) => {
    const row = node('tr');
    const title = node('th', label);
    title.scope = 'row';
    const roundedDelta = Math.round((proposal[key] - baseline[key]) * 10) / 10;
    row.append(
      title, node('td', `${measure.format(baseline[key])} ${unit}`),
      node('td', `${measure.format(proposal[key])} ${unit}`),
      node('td', `${roundedDelta > 0 ? '+' : ''}${measure.format(roundedDelta)} ${unit}`),
    );
    return row;
  }));
  byId('chart-note').textContent = `Peak flow: ${measure.format(comparison.baseline.peakFlow)} L/s baseline · ${measure.format(comparison.proposal.peakFlow)} L/s proposal`;
}

function layerDepth(side, layer) {
  if (!comparison) return undefined;
  return layer === 'peak' ? comparison[side].peak : comparison[side].frames[minute];
}

function renderMaps() {
  const layer = byId('layer').value;
  for (const side of sides) {
    const canvas = byId(`${side}-map`);
    const chosen = byId('target').value === side;
    canvas.toggleAttribute('data-editable', chosen && byId('tool').value !== 'probe');
    const shown = layer === 'peak' || (layer === 'change' && side === 'baseline') ? 'water' : layer;
    drawMap(canvas, project[side], layerDepth(side, layer), {
      layer: shown, point, reference: comparison?.baseline.frames[minute],
    });
    document.querySelector(`[data-scene="${side}"]`).classList.toggle('chosen', chosen);
  }
  const index = point.y * WIDTH + point.x;
  const active = byId('target').value;
  const depths = comparison
    ? ` · water ${measure.format(comparison.baseline.frames[minute][index])} → ${measure.format(comparison.proposal.frames[minute][index])} mm` : '';
  byId('cell').textContent = `Cell ${point.x + 1}, ${point.y + 1} · ${SURFACES[project[active].surface[index]].label} · ${measure.format(project[active].elevation[index])} m elevation${depths}`;
  const legend = byId('legend');
  if (layer === 'water' || layer === 'peak') {
    const ramp = node('i');
    ramp.className = 'legend-water';
    ramp.setAttribute('aria-hidden', 'true');
    legend.replaceChildren(node('span', layer === 'peak' ? 'Peak depth' : 'Water depth'), ramp, node('span', 'Shallow to deep'));
  } else if (layer === 'change') {
    const lower = node('i');
    lower.className = 'dot lower';
    const higher = node('i');
    higher.className = 'dot higher';
    const lowerLabel = node('span');
    lowerLabel.append(lower, 'Shallower proposal');
    const higherLabel = node('span');
    higherLabel.append(higher, 'Deeper proposal');
    legend.replaceChildren(node('span', 'Proposal relative to baseline'), lowerLabel, higherLabel);
  } else {
    legend.replaceChildren(node('span', layer === 'surface' ? 'Paving · Grass · Rain garden' : 'Contour interval 0.25 m'));
  }
  const marker = node('i');
  marker.className = 'dot outlet';
  const outlet = node('span');
  outlet.append(marker, 'Outlet');
  legend.append(outlet);
}

function render() {
  renderMaps();
  renderBalance();
  drawHydrograph(byId('chart'), comparison, minute);
  byId('time').max = project.storm.rain + project.storm.drain;
  byId('time').value = minute;
  byId('minute').textContent = `${minute} min`;
  for (const id of ['time', 'play', 'csv', 'plate']) byId(id).disabled = !comparison;
  byId('undo').disabled = undo.length === 0;
  byId('redo').disabled = redo.length === 0;
}

function selectedTool() {
  const tool = byId('tool').value;
  return /^[012]$/.test(tool) ? Number(tool) : tool;
}

function applyAt(side, x, y, rememberChange = true, defer = false) {
  point = { x, y };
  const tool = selectedTool();
  if (tool === 'probe' || byId('target').value !== side) {
    if (!defer) renderMaps();
    return false;
  }
  if (tool === 'outlet' && x !== 0 && x !== WIDTH - 1 && y !== 0 && y !== HEIGHT - 1) {
    announce('Outlets can only be added or removed on the edge of the map.', true);
    renderMaps();
    return false;
  }
  if (rememberChange) remember();
  if (tool === 'outlet') toggleOutlet(project[side], x, y);
  else brush(project[side], x, y, tool, Number(byId('radius').value));
  if (!defer) invalidate();
  return true;
}

for (const side of sides) {
  const canvas = byId(`${side}-map`);
  let stroke;
  function locate(event) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(WIDTH - 1, Math.floor((event.clientX - rect.left) * WIDTH / rect.width))),
      y: Math.max(0, Math.min(HEIGHT - 1, Math.floor((event.clientY - rect.top) * HEIGHT / rect.height))),
    };
  }
  canvas.addEventListener('pointerdown', event => {
    if (stroke || event.button !== 0) return;
    const cell = locate(event);
    canvas.setPointerCapture(event.pointerId);
    const changed = applyAt(side, cell.x, cell.y);
    stroke = { pointer: event.pointerId, ...cell, changed };
    if (changed) persist();
  });
  canvas.addEventListener('pointermove', event => {
    if (!stroke || event.pointerId !== stroke.pointer || selectedTool() === 'outlet') return;
    const cell = locate(event);
    if (cell.x === stroke.x && cell.y === stroke.y) return;
    const dx = cell.x - stroke.x;
    const dy = cell.y - stroke.y;
    const steps = Math.max(Math.abs(dx), Math.abs(dy));
    for (let n = 1; n <= steps; n++) {
      const changed = applyAt(side, Math.round(stroke.x + dx * n / steps), Math.round(stroke.y + dy * n / steps), !stroke.changed, true);
      stroke.changed ||= changed;
    }
    Object.assign(stroke, cell);
    if (stroke.changed) invalidate();
    else renderMaps();
  });
  function end(event) {
    if (!stroke || event.pointerId !== stroke.pointer) return;
    if (stroke.changed) persist();
    stroke = undefined;
  }
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('lostpointercapture', end);
  canvas.addEventListener('keydown', event => {
    const move = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (move) {
      event.preventDefault();
      point.x = Math.max(0, Math.min(WIDTH - 1, point.x + move[0]));
      point.y = Math.max(0, Math.min(HEIGHT - 1, point.y + move[1]));
      renderMaps();
    } else if (event.key === ' ') {
      event.preventDefault();
      if (applyAt(side, point.x, point.y)) persist();
    }
  });
}

function download(filename, blob) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function imagePlate() {
  if (!comparison) return;
  const canvas = document.createElement('canvas');
  canvas.width = 1254;
  canvas.height = 575;
  const context = canvas.getContext('2d');
  context.fillStyle = '#151d17';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = '#f5f4e5';
  context.font = '700 34px system-ui';
  context.fillText(`Basinroom · ${PRESETS[project.site].name}`, 26, 54);
  context.font = '17px monospace';
  context.fillStyle = '#bbc8b4';
  context.fillText(`${project.storm.rate} mm/h · ${project.storm.rain} min of rain · minute ${minute} · 120 × 80 m`, 26, 83);
  for (const [index, side] of sides.entries()) {
    const x = 26 + index * 610;
    const map = document.createElement('canvas');
    map.width = 590;
    map.height = 394;
    drawMap(map, project[side], comparison[side].frames[minute]);
    context.drawImage(map, x, 127);
    context.fillStyle = index ? '#c9f877' : '#edbc83';
    context.fillText(side === 'baseline' ? 'BASELINE' : 'PROPOSAL', x, 116);
    const stats = comparison[side].series[minute];
    context.fillText(`Outlet ${stats.discharge.toFixed(1)} m³  ·  Infiltrated ${stats.infiltration.toFixed(1)} m³`, x, 548);
  }
  canvas.toBlob(blob => { if (blob) download('basinroom-comparison.png', blob); });
}

byId('preset').addEventListener('change', () => {
  const site = byId('preset').value;
  useProject(drafts.get(site) || makeProject(site));
});
byId('target').addEventListener('change', renderMaps);
byId('tool').addEventListener('change', renderMaps);
byId('layer').addEventListener('change', renderMaps);
byId('radius').addEventListener('input', () => { byId('radius-value').textContent = byId('radius').value; });
for (const key of ['rate', 'rain', 'drain']) {
  byId(key).addEventListener('change', () => {
    try {
      project.storm = validateStorm({ ...project.storm, [key]: byId(key).valueAsNumber });
      persist();
      invalidate();
    } catch (error) {
      byId(key).value = project.storm[key];
      announce(error.message, true);
    }
  });
}
byId('run').addEventListener('click', run);
byId('undo').addEventListener('click', () => navigateHistory(undo, redo));
byId('redo').addEventListener('click', () => navigateHistory(redo, undo));
byId('match').addEventListener('click', () => {
  remember();
  project.proposal = copyLandscape(project.baseline);
  persist();
  invalidate('Baseline copied to proposal. Run the comparison to update the results.');
});
byId('time').addEventListener('input', () => {
  stop();
  minute = Number(byId('time').value);
  render();
});
byId('play').addEventListener('click', () => {
  if (playing) return stop();
  if (minute === comparison.baseline.frames.length - 1) minute = 0;
  byId('play').textContent = 'Pause';
  playing = setInterval(() => {
    minute++;
    render();
    if (minute >= comparison.baseline.frames.length - 1) stop();
  }, 125);
});
byId('open').addEventListener('click', () => byId('import').click());
let importVersion = 0;
byId('import').addEventListener('change', async () => {
  const version = ++importVersion;
  const file = byId('import').files[0];
  try {
    if (!file) return;
    if (file.size > MAX_IMPORT_BYTES) throw new Error('Use a Basinroom project smaller than 256 KiB.');
    const text = await file.text();
    if (version === importVersion) useProject(validateProject(JSON.parse(text)));
  } catch (error) {
    if (version === importVersion) announce(error instanceof SyntaxError ? 'This file is not a JSON project.' : error.message, true);
  } finally {
    if (version === importVersion) byId('import').value = '';
  }
});
byId('save').addEventListener('click', () => download('basinroom-project.json', new Blob([JSON.stringify(project)], { type: 'application/json' })));
byId('csv').addEventListener('click', () => comparison && download('basinroom-water-balance.csv', new Blob([comparisonCsv(comparison)], { type: 'text/csv' })));
byId('plate').addEventListener('click', imagePlate);
populate();
render();
run();
