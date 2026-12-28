import assert from 'node:assert/strict';
import test from 'node:test';
import { compareProject, comparisonCsv, runLandscape } from '../engine.mjs';
import { HEIGHT, WIDTH, brush, makeProject, toggleOutlet, validateProject } from '../model.mjs';

const minuteStorm = { rate: 60, rain: 5, drain: 5 };
const grid = (elevation, surface, outlets = []) => ({ elevation, surface, outlets });
const near = (value, expected, tolerance = 1e-8) => assert.ok(Math.abs(value - expected) < tolerance, `${value} ≠ ${expected}`);

test('a closed paved cell retains all uniformly applied rain', () => {
  const run = runLandscape(grid([0], [0]), minuteStorm, 1, 1);
  assert.equal(run.frames.length, 11);
  near(run.frames.at(-1)[0], 5);
  near(run.series.at(-1).rain, .02);
  near(run.series.at(-1).storage, .02);
  near(run.series.at(-1).residual, 0);
});

test('a grass cell absorbs water up to capacity, then stores the remainder', () => {
  const run = runLandscape(grid([0], [1]), { rate: 24, rain: 90, drain: 40 }, 1, 1);
  const final = run.series.at(-1);
  near(final.infiltration, .08);
  near(final.storage, .064);
  near(final.residual, 0);
});

test('head differences move water downslope without making any cell negative', () => {
  const run = runLandscape(grid([3, 1, 0], [0, 0, 0]), minuteStorm, 3, 1);
  assert.ok(run.frames.at(-1)[2] > run.frames.at(-1)[0]);
  assert.ok(run.frames.every(frame => frame.every(value => value >= 0)));
  near(run.series.at(-1).residual, 0);
});

test('equal terrain with identical surfaces remains symmetric', () => {
  const run = runLandscape(grid([0, 0, 0, 0], [0, 0, 0, 0]), minuteStorm, 2, 2);
  assert.deepEqual([...run.frames.at(-1)], [5, 5, 5, 5]);
});

test('an edge outlet records runoff in cubic metres and rate in litres per second', () => {
  const noOutlet = runLandscape(grid([1, 0], [0, 0]), minuteStorm, 2, 1);
  const run = runLandscape(grid([1, 0], [0, 0], [1]), minuteStorm, 2, 1);
  near(noOutlet.series.at(-1).discharge, 0);
  assert.ok(run.series.at(-1).discharge > .038);
  assert.ok(run.peakFlow > 0);
  near(run.series.at(-1).residual, 0);
});

test('all presets conserve water through a high-intensity storm, and stay deterministic', () => {
  for (const key of ['court', 'hillside', 'yard']) {
    const project = makeProject(key);
    project.storm = { rate: 180, rain: 32, drain: 20 };
    const results = compareProject(project);
    for (const run of Object.values(results)) {
      assert.ok(run.series.every(frame => Math.abs(frame.residual) < 1e-7), key);
      assert.ok(run.frames.every(frame => frame.every(depth => depth >= 0)), key);
    }
    assert.deepEqual(compareProject(project).proposal.series, results.proposal.series);
  }
});

test('the default courtyard proposal absorbs more water and discharges less', () => {
  const { baseline, proposal } = compareProject(makeProject('court'));
  assert.ok(proposal.series.at(-1).infiltration > baseline.series.at(-1).infiltration);
  assert.ok(proposal.series.at(-1).discharge < baseline.series.at(-1).discharge);
});

test('project files round-trip and reject invalid terrain, storm, and interior outlets', () => {
  const project = makeProject('court');
  assert.deepEqual(validateProject(JSON.parse(JSON.stringify(project))), project);
  assert.throws(() => validateProject({ ...project, storm: { ...project.storm, rain: Infinity } }), /rain minutes/);
  assert.throws(() => validateProject({ ...project, proposal: { ...project.proposal, outlets: [WIDTH + 2] } }), /outlet/);
  assert.throws(() => validateProject({ ...project, baseline: { ...project.baseline, surface: [] } }), /grid/);
});

test('brush edits respect grid bounds and affect only the selected landscape', () => {
  const project = makeProject();
  const before = project.proposal.elevation[0];
  brush(project.proposal, 0, 0, 'raise', 2);
  near(project.proposal.elevation[0], before + .04);
  near(project.baseline.elevation[0], before);
  assert.equal(project.proposal.elevation.length, WIDTH * HEIGHT);
  assert.equal(toggleOutlet(project.proposal, 2, 3), false);
  assert.equal(toggleOutlet(project.proposal, 0, 0), true);
  assert.ok(project.proposal.outlets.includes(0));
  toggleOutlet(project.proposal, 0, 0);
  assert.ok(!project.proposal.outlets.includes(0));
});

test('CSV includes every synchronized minute and explicit measurement units', () => {
  const csv = comparisonCsv(compareProject(makeProject()));
  const lines = csv.trim().split('\n');
  assert.equal(lines.length, 62);
  assert.match(lines[0], /baseline_flow_lps/);
  assert.match(lines[0], /proposal_residual_m3/);
  assert.equal(lines.at(-1).split(',').length, lines[0].split(',').length);
});
