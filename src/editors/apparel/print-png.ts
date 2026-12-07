// PNG pHYs chunk for 11,811 pixels per metre (300 PPI), including its CRC-32.
const density300 = new Uint8Array([0,0,0,9,112,72,89,115,0,0,46,35,0,0,46,35,1,120,165,63,118]);

export async function printPng(canvas: HTMLCanvasElement): Promise<Blob> {
  const png = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('PNG nije kreiran.')), 'image/png'));
  // Browsers typically mark canvas output as 96 PPI. Replace that metadata before the pixel data.
  let offset = 8;
  while (offset + 12 <= png.size) {
    const header = new DataView(await png.slice(offset, offset + 8).arrayBuffer());
    const length = header.getUint32(0);
    const type = header.getUint32(4);
    if (type === 0x70485973 || type === 0x49444154) { // pHYs or first IDAT
      const tail = type === 0x70485973 ? offset + length + 12 : offset;
      return new Blob([png.slice(0, offset), density300, png.slice(tail)], { type: 'image/png' });
    }
    offset += length + 12;
  }
  throw new Error('Neispravna PNG datoteka.');
}
