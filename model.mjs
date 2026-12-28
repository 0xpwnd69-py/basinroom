export const WIDTH = 60;
export const HEIGHT = 40;
export const CELL = 2;
export const SURFACES = [
  { label: 'Paving', rate: 0, capacity: 0 },
  { label: 'Grass', rate: 18, capacity: 20 },
  { label: 'Rain garden', rate: 84, capacity: 75 },
];
export const PRESETS = {
  court: { name: 'Library courtyard', description: 'Runoff from a broad paved court feeds a low channel by the south edge.' },
  hillside: { name: 'Hillside commons', description: 'A winding slope carries rain from a paved path into a low meadow.' },
  yard: { name: 'Workshop yard', description: 'Two paved aprons feed an uneven yard with a shallow central depression.' },
};
export const MAX_IMPORT_BYTES = 256 * 1024;
export const DEFAULT_STORM = { rate: 72, rain: 30, drain: 30 };

const validNumber = (value, low, high) => typeof value === 'number' && Number.isFinite(value)
  && value >= low && value <= high;
const rounded = value => Math.round(value * 1000) / 1000;

export function copyLandscape(map) {
  return { elevation: [...map.elevation], surface: [...map.surface], outlets: [...map.outlets] };
}

export function makeProject(key = 'court') {
  if (!Object.hasOwn(PRESETS, key)) throw new Error('Unknown landscape.');
  const elevation = [];
  const surface = [];
  const outlets = [];
  const garden = [];
  for (let y = 0; y < HEIGHT; y++) {
    const v = y / (HEIGHT - 1);
    for (let x = 0; x < WIDTH; x++) {
      const u = x / (WIDTH - 1);
      const center = key === 'hillside' ? .5 + .11 * Math.sin(v * 6)
        : key === 'yard' ? .62 - .14 * v : .53 + .06 * Math.sin(v * 4.8);
      const offset = Math.abs(u - center);
      const ridge = key === 'hillside' ? .22 * Math.sin(u * 11 + v * 8)
        : .13 * Math.cos(u * 15 - v * 7);
      const tilt = key === 'yard' ? .95 : key === 'hillside' ? 2.25 : 1.7;
      const hollow = key === 'yard' ? .52 * Math.exp(-((u - .51) ** 2 + (v - .56) ** 2) / .019) : 0;
      elevation.push(rounded(Math.max(0, .48 + (1 - v) * tilt + offset ** 1.35 * 5 + ridge - hollow)));
      const paving = key === 'hillside' ? Math.abs(v - (.27 + .2 * u)) < .075
        : key === 'yard' ? (u < .46 && v < .48) || (u > .65 && v > .23 && v < .75)
          : (u > .18 && u < .80 && v > .18 && v < .56) || Math.abs(u - .52) < .038;
      surface.push(paving ? 0 : 1);
      if (y === HEIGHT - 1 && offset < .065) outlets.push(y * WIDTH + x);
      if (offset < (key === 'hillside' ? .085 : .095) && v > .53 && v < .87) garden.push(y * WIDTH + x);
    }
  }
  const baseline = { elevation, surface, outlets };
  const proposal = copyLandscape(baseline);
  for (const index of garden) {
    proposal.surface[index] = 2;
    proposal.elevation[index] = rounded(Math.max(0, proposal.elevation[index] - .08));
  }
  return { schemaVersion: 1, site: key, storm: { ...DEFAULT_STORM }, baseline, proposal };
}

export function validateStorm(storm) {
  if (!storm || !validNumber(storm.rate, 0, 180) || !validNumber(storm.rain, 5, 90)
    || !Number.isInteger(storm.rain) || !validNumber(storm.drain, 0, 60) || !Number.isInteger(storm.drain)) {
    throw new Error('Use 0–180 mm/h, 5–90 whole rain minutes, and 0–60 whole drawdown minutes.');
  }
  return { rate: storm.rate, rain: storm.rain, drain: storm.drain };
}

function validateLandscape(map) {
  const size = WIDTH * HEIGHT;
  if (!map || !Array.isArray(map.elevation) || map.elevation.length !== size
    || !map.elevation.every(value => validNumber(value, 0, 12))
    || !Array.isArray(map.surface) || map.surface.length !== size
    || !map.surface.every(value => Number.isInteger(value) && validNumber(value, 0, SURFACES.length - 1))
    || !Array.isArray(map.outlets) || map.outlets.length > 2 * (WIDTH + HEIGHT)
    || new Set(map.outlets).size !== map.outlets.length
    || !map.outlets.every(index => {
      if (!Number.isInteger(index) || !validNumber(index, 0, size - 1)) return false;
      const x = index % WIDTH;
      const y = Math.floor(index / WIDTH);
      return x === 0 || x === WIDTH - 1 || y === 0 || y === HEIGHT - 1;
    })) throw new Error('A landscape has an invalid grid, elevation, surface, or outlet.');
  return copyLandscape(map);
}

export function validateProject(input) {
  if (!input || input.schemaVersion !== 1 || !Object.hasOwn(PRESETS, input.site)) {
    throw new Error('Choose a Basinroom project with schema version 1.');
  }
  return {
    schemaVersion: 1, site: input.site, storm: validateStorm(input.storm),
    baseline: validateLandscape(input.baseline), proposal: validateLandscape(input.proposal),
  };
}

export function brush(map, x, y, tool, radius) {
  for (let row = Math.max(0, y - radius); row <= Math.min(HEIGHT - 1, y + radius); row++) {
    for (let col = Math.max(0, x - radius); col <= Math.min(WIDTH - 1, x + radius); col++) {
      if ((col - x) ** 2 + (row - y) ** 2 > radius ** 2) continue;
      const index = row * WIDTH + col;
      if (tool === 'raise' || tool === 'lower') {
        const delta = tool === 'raise' ? .04 : -.04;
        map.elevation[index] = rounded(Math.max(0, Math.min(12, map.elevation[index] + delta)));
      } else {
        map.surface[index] = tool;
      }
    }
  }
}

export function toggleOutlet(map, x, y) {
  if (x !== 0 && x !== WIDTH - 1 && y !== 0 && y !== HEIGHT - 1) return false;
  const index = y * WIDTH + x;
  if (map.outlets.includes(index)) map.outlets = map.outlets.filter(outlet => outlet !== index);
  else map.outlets.push(index);
  return true;
}
