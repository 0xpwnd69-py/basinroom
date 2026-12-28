import { compareProject } from './engine.mjs';
import { validateProject } from './model.mjs';

self.addEventListener('message', ({ data }) => {
  try {
    const comparison = compareProject(validateProject(data));
    const buffers = Object.values(comparison).flatMap(run => [
      run.peak.buffer, ...run.frames.map(frame => frame.buffer),
    ]);
    self.postMessage({ comparison }, buffers);
  } catch (error) {
    self.postMessage({ error: error.message });
  }
});
