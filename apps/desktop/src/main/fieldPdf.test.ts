import { describe, expect, it } from 'vitest';
import { inflateSync } from 'node:zlib';
import { fieldPdf } from './fieldPdf';

describe('A4 placement sheet', () => {
  it('rejects unexpected bitmap sizes', () => {
    expect(() => fieldPdf(Buffer.alloc(16))).toThrow('size');
  });

  it('writes a single A4 page with valid offsets and lossless RGB', () => {
    const pixels = Buffer.alloc(2480 * 3508 * 4, 255);
    pixels.set([8, 30, 190, 255]);
    const pdf = fieldPdf(pixels);
    const raw = pdf.toString('latin1');
    expect(raw).toContain('/MediaBox [0 0 595.276 841.89]');
    expect(raw).toContain('/Kids [3 0 R] /Count 1');
    const offset = Number(raw.match(/startxref\n(\d+)/)![1]);
    expect(raw.slice(offset)).toMatch(/^xref\n0 6/);
    const entries = raw.slice(offset).split('\n').slice(3, 8);
    entries.forEach((line, i) => {
      expect(raw.startsWith(i + 1 + ' 0 obj', Number(line.slice(0, 10)))).toBe(true);
    });
    const start = raw.indexOf('stream\n') + 7;
    const bytes = inflateSync(pdf.subarray(start, raw.indexOf('\nendstream', start)));
    expect([...bytes.subarray(0, 3)]).toEqual([190, 30, 8]);
  });
});
