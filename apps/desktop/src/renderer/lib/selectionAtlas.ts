import type { Vec3 } from '@cortexlume/contracts';

// A channel samples its centerline, while a single optode has one contact.
export function selectionAtlas(point: Vec3, path: Vec3[] | undefined, threshold: number) {
  const science = window.cortexlume?.science;
  return path ? science?.atlasLookupPath(path, threshold) : science?.atlasLookup(point, threshold);
}
