import { HEIGHT, WIDTH } from './model.mjs';

const land = [[80, 87, 78], [107, 130, 92], [98, 150, 113]];
const waterBase = [46, 125, 125];
const waterDeep = [76, 223, 211];

export function drawMap(canvas, map, depth, { layer = 'water', point, reference } = {}) {
  const context = canvas.getContext('2d');
  const sx = canvas.width / WIDTH;
  const sy = canvas.height / HEIGHT;
  context.clearRect(0, 0, canvas.width, canvas.height);
  for (let y = 0; y < HEIGHT; y++) {
    for (let x = 0; x < WIDTH; x++) {
      const i = y * WIDTH + x;
      const z = map.elevation[i];
      const west = x ? map.elevation[i - 1] : z;
      const north = y ? map.elevation[i - WIDTH] : z;
      const light = Math.max(-24, Math.min(37, (z - west + z - north) * 68 + z * 7));
      const flooded = layer === 'water' && depth && depth[i] > .4;
      const amount = flooded ? 1 - Math.exp(-depth[i] / 27) : 0;
      const difference = layer === 'change' && depth && reference ? depth[i] - reference[i] : 0;
      const contrast = Math.abs(difference) > .5 ? .23 + .76 * (1 - Math.exp(-Math.abs(difference) / 15)) : 0;
      const changeColor = difference > 0 ? [248, 166, 105] : [96, 230, 208];
      const material = layer === 'elevation' ? land[1] : land[map.surface[i]];
      const rgb = material.map((value, channel) => {
        const ground = Math.max(0, Math.min(255, value + light));
        if (contrast) return ground * (1 - contrast) + changeColor[channel] * contrast;
        if (!flooded) return ground;
        const mix = .2 + .8 * amount;
        const wet = waterBase[channel] + (waterDeep[channel] - waterBase[channel]) * amount;
        return ground * (1 - mix) + wet * mix;
      });
      context.fillStyle = `rgb(${rgb.map(Math.round).join(',')})`;
      context.fillRect(Math.floor(x * sx), Math.floor(y * sy), Math.ceil((x + 1) * sx) - Math.floor(x * sx),
        Math.ceil((y + 1) * sy) - Math.floor(y * sy));
    }
  }
  context.beginPath();
  context.lineWidth = Math.max(1, sx / 8);
  context.strokeStyle = 'rgba(242,245,208,.21)';
  for (let y = 0; y < HEIGHT; y++) {
    for (let x = 0; x < WIDTH; x++) {
      const i = y * WIDTH + x;
      const band = Math.floor(map.elevation[i] * 4);
      if (x && band !== Math.floor(map.elevation[i - 1] * 4)) {
        context.moveTo(x * sx, y * sy);
        context.lineTo(x * sx, (y + 1) * sy);
      }
      if (y && band !== Math.floor(map.elevation[i - WIDTH] * 4)) {
        context.moveTo(x * sx, y * sy);
        context.lineTo((x + 1) * sx, y * sy);
      }
    }
  }
  context.stroke();
  context.fillStyle = '#d5fb78';
  for (const outlet of map.outlets) {
    const x = outlet % WIDTH;
    const y = Math.floor(outlet / WIDTH);
    context.fillRect((x + .2) * sx, (y + .2) * sy, sx * .6, sy * .6);
  }
  if (point) {
    context.strokeStyle = '#fafbdc';
    context.lineWidth = 2;
    context.strokeRect(point.x * sx + 1, point.y * sy + 1, sx - 2, sy - 2);
  }
}

export function drawHydrograph(canvas, comparison, minute) {
  const context = canvas.getContext('2d');
  const width = canvas.width;
  const height = canvas.height;
  const inset = { left: 58, right: 18, top: 24, bottom: 38 };
  context.clearRect(0, 0, width, height);
  if (!comparison) return;
  const duration = comparison.baseline.series.length - 1;
  const max = Math.max(1, comparison.baseline.peakFlow, comparison.proposal.peakFlow);
  const xFor = time => inset.left + (width - inset.left - inset.right) * time / duration;
  const yFor = flow => height - inset.bottom - (height - inset.top - inset.bottom) * flow / max;
  context.font = '17px monospace';
  context.fillStyle = '#c0c6b4';
  context.strokeStyle = '#46544b';
  context.lineWidth = 1;
  for (let mark = 0; mark <= 4; mark++) {
    const x = xFor(mark * duration / 4);
    const label = String(Math.round(mark * duration / 4));
    context.fillText(label, x - (mark === 4 ? 16 : 0), height - 13);
    const flow = mark * max / 4;
    const y = yFor(flow);
    context.beginPath();
    context.moveTo(inset.left, y);
    context.lineTo(width - inset.right, y);
    context.stroke();
    context.fillText(flow.toFixed(max < 10 ? 1 : 0), 1, y + 5);
  }
  context.strokeStyle = '#758673';
  context.setLineDash([3, 5]);
  context.beginPath();
  context.moveTo(xFor(minute), inset.top);
  context.lineTo(xFor(minute), height - inset.bottom);
  context.stroke();
  context.setLineDash([]);
  for (const [side, color] of [['baseline', '#edbc83'], ['proposal', '#bff478']]) {
    context.strokeStyle = color;
    context.lineWidth = 3;
    context.beginPath();
    for (const [index, row] of comparison[side].series.entries()) {
      if (index) context.lineTo(xFor(row.minute), yFor(row.flow));
      else context.moveTo(xFor(row.minute), yFor(row.flow));
    }
    context.stroke();
  }
}
