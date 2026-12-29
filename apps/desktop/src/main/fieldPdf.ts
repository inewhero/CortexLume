import { deflateSync } from 'node:zlib';

// One losslessly compressed, 300 dpi A4 image. Only the main process writes
// the PDF object graph. The renderer supplies pixels, never PDF instructions.
export function fieldPdf(bgra: Buffer) {
  const width = 2480,
    height = 3508;
  if (bgra.length !== width * height * 4) throw new Error('Unexpected placement sheet size.');
  const rgb = Buffer.allocUnsafe(width * height * 3);
  for (let src = 0, dest = 0; src < bgra.length; src += 4) {
    rgb[dest++] = bgra[src + 2]!;
    rgb[dest++] = bgra[src + 1]!;
    rgb[dest++] = bgra[src]!;
  }
  const data = deflateSync(rgb, { level: 3 });
  const parts: Buffer[] = [Buffer.from('%PDF-1.4\n%\xff\xff\xff\xff\n', 'latin1')];
  const offsets: number[] = [];
  const length = () => parts.reduce((sum, part) => sum + part.length, 0);
  function object(body: string, stream?: Buffer) {
    offsets.push(length());
    parts.push(
      Buffer.from(`${offsets.length} 0 obj\n<< ${body} ${stream ? '/Length ' + stream.length : ''} >>\n`),
    );
    if (stream) parts.push(Buffer.from('stream\n'), stream, Buffer.from('\nendstream\n'));
    parts.push(Buffer.from('endobj\n'));
  }
  object('/Type /Catalog /Pages 2 0 R');
  object('/Type /Pages /Kids [3 0 R] /Count 1');
  object(
    '/Type /Page /Parent 2 0 R /MediaBox [0 0 595.276 841.89] /Resources << /XObject << /Sheet 4 0 R >> >> /Contents 5 0 R',
  );
  object(
    '/Type /XObject /Subtype /Image /Width 2480 /Height 3508 /BitsPerComponent 8 /ColorSpace /DeviceRGB /Filter /FlateDecode',
    data,
  );
  object('', Buffer.from('q 595.276 0 0 841.89 0 0 cm /Sheet Do Q'));
  const start = length();
  const table = offsets.map((offset) => String(offset).padStart(10, '0') + ' 00000 n \n').join('');
  parts.push(
    Buffer.from(
      `xref\n0 6\n0000000000 65535 f \n${table}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`,
    ),
  );
  return Buffer.concat(parts);
}
