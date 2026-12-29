import { afterEach, expect, it, vi } from 'vitest';
import type { Vec3 } from '@cortexlume/contracts';
import { selectionAtlas } from './selectionAtlas';

afterEach(() => { vi.unstubAllGlobals(); });

it('routes the full channel path and reserves point lookup for optodes', () => {
  const science = { atlasLookup: vi.fn(), atlasLookupPath: vi.fn() };
  vi.stubGlobal('window', { cortexlume: { science } });
  const contact: Vec3 = [5, 2, 4];
  const path: Vec3[] = [[0, 1, 3], [5, 3, 6], [10, 4, 8]];
  selectionAtlas(contact, path, 0.05);
  expect(science.atlasLookupPath).toHaveBeenCalledWith(path, 0.05);
  expect(science.atlasLookup).not.toHaveBeenCalled();
  selectionAtlas(contact, undefined, 0.1);
  expect(science.atlasLookup).toHaveBeenCalledWith(contact, 0.1);
  expect(science.atlasLookupPath).toHaveBeenCalledTimes(1);
});
