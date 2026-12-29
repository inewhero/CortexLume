import type { CortexLumeProject } from '@cortexlume/contracts';
import { buildAnatomicalCoverageRequest, requestAnatomicalCoverage } from './anatomicalCoverage';
import { FIVE_POINT_LABELS } from './digitizer';
import { buildFieldMeasurements } from './fieldMeasurements';
import { getFieldModel } from './fieldModel';
import { drawFieldViews } from './fieldViews';

const mm = (v: number | null) => (v == null ? '—' : v.toFixed(1));
export async function placementSheet(project: CortexLumeProject, selected: string | null, target?: string) {
  const { markers } = getFieldModel();
  const visible = project.instances.filter((p) => p.visible);
  if (!visible.length) throw new Error('Show a patch in 3D Align first.');
  const request = buildAnatomicalCoverageRequest(project);
  const coverage =
    request &&
    (await requestAnatomicalCoverage(request, (r) => window.cortexlume.science.anatomicalCoverage(r)).catch(
      () => null,
    ));
  const data = buildFieldMeasurements(
    project,
    Object.fromEntries(markers.map((m) => [m.label, m.rasMm])),
    coverage,
  );
  const canvas = document.createElement('canvas');
  canvas.width = 2480;
  canvas.height = 3508;
  const c = canvas.getContext('2d')!;
  c.fillStyle = 'white';
  c.fillRect(0, 0, 2480, 3508);
  const ink = '#17262b',
    accent = '#134c59';
  const text = (value: string, x: number, y: number, size = 36, bold = false, width = 2240, color = ink) => {
    c.font = (bold ? 'bold ' : '') + size + 'px Arial, sans-serif';
    c.textAlign = 'left';
    c.textBaseline = 'alphabetic';
    c.fillStyle = color;
    if (c.measureText(value).width > width * 1.18) {
      while (value && c.measureText(value + '…').width > width * 1.18) value = value.slice(0, -1);
      value += '…';
    }
    c.fillText(value, x, y, width);
  };
  const rule = (y: number, x = 120, end = 2360, strong = false) => {
    c.strokeStyle = strong ? accent : '#849397';
    c.lineWidth = strong ? 5 : 2;
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(end, y);
    c.stroke();
  };
  text(project.name, 120, 181, 62, true, target ? 1510 : 2240);
  if (target) {
    const title = target.charAt(0).toUpperCase() + target.slice(1);
    c.font = '42px Arial';
    text(title, 2360 - Math.min(c.measureText(title).width, 660), 177, 42, false, 660, accent);
  }
  rule(222, 120, 2360, true);
  drawFieldViews(c, project, data, selected);

  const patches = [...data.patches].sort(
    (a, b) => Number(b.instanceId === selected) - Number(a.instanceId === selected),
  );
  const shown = patches.slice(0, 8);
  const cols = [120, 700, 850, 1015, 1180, 1345, 1510, 1680];
  const top = 1850;
  const d = data.digitizer;
  const step = Math.min(155, Math.floor((d ? 680 : 745) / shown.length));
  text('Scalp estimates (mm)', 120, 1740, 43, true, 1000, accent);
  if (patches.length > 8) text('8 / ' + patches.length + ' patches', 1900, 1740, 35, true, 450);
  const labels = ['Patch', 'Optode', ...FIVE_POINT_LABELS, 'Atlas region'];
  labels.forEach((label, i) => text(label, cols[i]!, top - 26, 36, true));
  rule(top, 120, 2360, true);
  shown.forEach((patch, i) => {
    const y = top + i * step;
    const name = patch.name.replace(/^P(\d) /, 'P0$1 ').replace(/ P\d+$/, '');
    const baseline = (line: number) => y + step * (0.4 + line * 0.44);
    // Wrap names at word boundaries, including unbroken IDs and CJK text.
    c.font = 'bold 37px Arial, sans-serif';
    const chars = Array.from(name);
    let end = chars.length;
    while (end > 1 && c.measureText(chars.slice(0, end).join('')).width > 540) end--;
    if (end === chars.length) text(name, 120, y + step * 0.6, 37, true, 540);
    else {
      const split = chars.slice(0, end + 1).lastIndexOf(' ');
      if (split > Math.floor(end / 2)) end = split;
      text(chars.slice(0, end).join(''), 120, baseline(0), 37, true, 540);
      text(chars.slice(end).join('').trim(), 120, baseline(1), 37, true, 540);
    }
    const region = patch.regions[0]?.label ?? '—';
    c.font = '36px Arial, sans-serif';
    const words = region.split(' ');
    let first = words.shift()!;
    while (words.length && c.measureText(first + ' ' + words[0]).width < 675) first += ' ' + words.shift();
    text(first, 1680, words.length ? baseline(0) : y + step * 0.6, 36, false, 675);
    if (words.length) text(words.join(' '), 1680, baseline(1), 36, false, 675);
    patch.optodes.forEach((o, j) => {
      text(o.label, 700, baseline(j), 36, true, 133);
      FIVE_POINT_LABELS.forEach((p, k) =>
        text(mm(o.distancesMm[p]), cols[k + 2]!, baseline(j), 36, false, 150),
      );
    });
    rule(y + step);
  });
  const bottom = top + shown.length * step;
  if (d)
    text(
      'Digitizer     RMS ' +
        mm(d.rmsMm) +
        ' mm     Max ' +
        mm(d.maxMm) +
        ' mm     ' +
        d.mappedCount +
        ' mapped',
      120,
      bottom + 56,
      36,
      false,
      2240,
    );
  const start = Math.max(2430, bottom + (d ? 160 : 90));
  const height = (3350 - start) / 5;
  const axes = [120, 560, 1160, 1760, 2360];
  ['Landmark (mm)', 'X', 'Y', 'Z'].forEach((label, i) =>
    text(label, axes[i]! + (i ? 275 : 0), start - 30, 41, true, 425, accent),
  );
  rule(start, 120, 2360, true);
  FIVE_POINT_LABELS.forEach((point, i) => {
    const y = start + i * height;
    text(point, 120, y + height / 2 + 15, 43, true);
    rule(y + height);
  });
  c.strokeStyle = '#a1abac';
  c.lineWidth = 2;
  for (const x of axes.slice(1, -1)) {
    c.beginPath();
    c.moveTo(x, start + 3);
    c.lineTo(x, 3350);
    c.stroke();
  }
  return canvas.toDataURL('image/png').split(',')[1]!;
}
