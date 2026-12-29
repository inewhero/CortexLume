import type { CortexLumeProject } from '@cortexlume/contracts';
import { FIVE_POINT_LABELS } from './digitizer';
import { drawFieldViews } from './fieldViews';
import { drawDiagrams, printPatches } from './fieldDiagram';

export function placementSheet(project: CortexLumeProject) {
  const patches = printPatches(project);
  if (!patches.length) throw new Error('Show a patch in 3D Align first.');
  const canvas = document.createElement('canvas');
  canvas.width = 2480;
  canvas.height = 3508;
  const c = canvas.getContext('2d')!;
  c.fillStyle = 'white';
  c.fillRect(0, 0, 2480, 3508);
  const rule = (y: number, strong = false) => {
    c.strokeStyle = strong ? '#28494f' : '#91a0a3';
    c.lineWidth = strong ? 4 : 2;
    c.beginPath();
    c.moveTo(120, y);
    c.lineTo(2360, y);
    c.stroke();
  };
  c.fillStyle = '#182a30';
  c.font = 'bold 65px Arial';
  c.fillText('CortexLume Optode Design', 120, 182);
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  c.font = '39px Arial';
  c.textAlign = 'right';
  c.fillText(
    [now.getFullYear(), pad(now.getMonth() + 1), pad(now.getDate())].join('-') +
      '  ' +
      pad(now.getHours()) +
      ':' +
      pad(now.getMinutes()),
    2360,
    178,
  );
  rule(222, true);
  drawFieldViews(c, patches);
  rule(1760);
  drawDiagrams(c, patches);
  rule(2600, true);
  c.textBaseline = 'alphabetic';
  c.textAlign = 'left';
  c.font = 'bold 37px Arial';
  c.fillStyle = '#182a30';
  FIVE_POINT_LABELS.forEach((name, i) => {
    const x = 120 + i * 448;
    c.fillText(name, x + 10, 2675);
    if (i > 0) {
      c.strokeStyle = '#91a0a3';
      c.lineWidth = 2;
      c.beginPath();
      c.moveTo(x, 2603);
      c.lineTo(x, 2840);
      c.stroke();
    }
  });
  rule(2840);
  c.fillText('Comments', 120, 2935);
  for (const y of [3080, 3220, 3360]) rule(y);
  return canvas.toDataURL('image/png').split(',')[1]!;
}
