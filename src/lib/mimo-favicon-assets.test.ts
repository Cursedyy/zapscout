import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

function pngDimensions(buffer: Buffer) {
  expect(buffer.subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  return [buffer.readUInt32BE(16), buffer.readUInt32BE(20)];
}

it('entrega PNG 32 e apple-touch-icon 180', () => {
  expect(pngDimensions(readFileSync('public/mimo/favicon-32.png'))).toEqual([32, 32]);
  expect(pngDimensions(readFileSync('public/mimo/apple-touch-icon.png'))).toEqual([180, 180]);
});

it('apple-touch-icon é RGB sem canal alpha nem transparência por chave', () => {
  const png = readFileSync('public/mimo/apple-touch-icon.png');
  expect(png[25]).toBe(2); // PNG color type 2: RGB, without alpha.
  for (let offset = 8; offset < png.length;) {
    const length = png.readUInt32BE(offset);
    expect(png.toString('ascii', offset + 4, offset + 8)).not.toBe('tRNS');
    offset += length + 12;
  }
});

it('ICO contém imagens 16 e 32 com diretório e offsets válidos', () => {
  const ico = readFileSync('public/mimo/favicon.ico');
  expect([ico.readUInt16LE(0), ico.readUInt16LE(2), ico.readUInt16LE(4)]).toEqual([0, 1, 2]);
  let offset = 38;
  for (const [i, size] of [16, 32].entries()) {
    const pos = 6 + i * 16;
    expect([ico[pos], ico[pos + 1], ico.readUInt16LE(pos + 4), ico.readUInt16LE(pos + 6)]).toEqual([size, size, 1, 32]);
    expect(ico.readUInt32LE(pos + 12)).toBe(offset);
    const length = ico.readUInt32LE(pos + 8);
    expect(pngDimensions(ico.subarray(offset, offset + length))).toEqual([size, size]);
    offset += length;
  }
  expect(offset).toBe(ico.length);
});
