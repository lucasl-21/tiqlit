import { parseReceipt } from '../shared/parse-receipt.ts';

const MAX_SIDE = 2200;

/**
 * Pasa la foto a gris e iguala la iluminación: divide cada punto por la media de su entorno,
 * de modo que el papel queda blanco también en sombra. Binarizar aquí deformaría las cifras.
 */
async function prepare(photo: Blob): Promise<HTMLCanvasElement> {
  const bitmap = await createImageBitmap(photo);
  const scale = Math.min(MAX_SIDE / Math.max(bitmap.width, bitmap.height), 2);
  const w = Math.round(bitmap.width * scale);
  const h = Math.round(bitmap.height * scale);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();

  const image = ctx.getImageData(0, 0, w, h);
  const px = image.data;
  const gray = new Uint8Array(w * h);
  // Imagen integral: suma de cualquier ventana en cuatro lecturas.
  const sums = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const g = (px[i * 4]! * 299 + px[i * 4 + 1]! * 587 + px[i * 4 + 2]! * 114) / 1000;
      gray[i] = g;
      row += gray[i]!;
      sums[(y + 1) * (w + 1) + x + 1] = sums[y * (w + 1) + x + 1]! + row;
    }
  }
  const r = Math.round(Math.max(w, h) / 50);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r);
    const y1 = Math.min(h, y + r + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r);
      const x1 = Math.min(w, x + r + 1);
      const sum =
        sums[y1 * (w + 1) + x1]! - sums[y0 * (w + 1) + x1]! - sums[y1 * (w + 1) + x0]! + sums[y0 * (w + 1) + x0]!;
      const i = y * w + x;
      const mean = sum / ((x1 - x0) * (y1 - y0));
      const v = mean > 0 ? Math.min(255, (255 * gray[i]!) / (0.9 * mean)) : 255;
      px[i * 4] = px[i * 4 + 1] = px[i * 4 + 2] = v;
    }
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}

/** Lee el ticket dentro del navegador: la foto no se envía a ningún sitio. */
export async function readReceipt(photo: Blob, onProgress: (ratio: number) => void) {
  const [{ createWorker, PSM }, canvas] = await Promise.all([import('tesseract.js'), prepare(photo)]);
  const worker = await createWorker('spa', 1, {
    workerPath: '/ocr/worker.min.js',
    corePath: '/ocr',
    langPath: '/ocr',
    workerBlobURL: false,
    logger: (m) => { if (m.status === 'recognizing text') onProgress(m.progress); },
  });
  try {
    // Bloque único: mantiene cantidad, plato y precio en la misma línea. SINGLE_COLUMN pierde las cantidades.
    await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK, preserve_interword_spaces: '1' });
    const { data } = await worker.recognize(canvas, { rotateAuto: true });
    return parseReceipt(data.text);
  } finally {
    await worker.terminate();
  }
}

/** Dibuja un ticket ficticio algo torcido y con sombra, para probar la lectura real sin tener uno a mano. */
export function sampleReceipt(): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = 1000;
  canvas.height = 1300;
  const c = canvas.getContext('2d')!;
  c.fillStyle = '#6b5a48';
  c.fillRect(0, 0, 1000, 1300);
  c.translate(500, 650);
  c.rotate(0.012);
  c.translate(-500, -650);
  c.fillStyle = '#f7f5ee';
  c.fillRect(90, 50, 820, 1200);
  c.fillStyle = '#2b2b2b';
  c.textAlign = 'center';
  c.font = '600 46px "DM Mono", monospace';
  c.fillText('BAR DE EJEMPLO', 500, 140);
  c.font = '28px "DM Mono", monospace';
  c.fillText('Ticket de prueba', 500, 190);
  const rows: [string, string, string][] = [
    ['4', 'Cañas', '10,00'], ['2', 'Agua mineral', '3,60'], ['1', 'Patatas bravas', '7,50'],
    ['1', 'Croquetas de jamón', '9,80'], ['1', 'Ensalada de tomate', '8,90'], ['2', 'Secreto ibérico', '29,00'],
    ['1', 'Merluza a la plancha', '16,50'], ['1', 'Tarta de queso', '5,90'], ['3', 'Café con leche', '4,80'],
  ];
  c.font = '32px "DM Mono", monospace';
  rows.forEach(([qty, name, price], i) => {
    const y = 300 + i * 70;
    c.textAlign = 'left';
    c.fillText(qty, 140, y);
    c.fillText(name, 200, y);
    c.textAlign = 'right';
    c.fillText(price, 860, y);
  });
  c.fillRect(140, 940, 720, 3);
  c.font = '600 44px "DM Mono", monospace';
  c.textAlign = 'left';
  c.fillText('TOTAL', 140, 1010);
  c.textAlign = 'right';
  c.fillText('96,00 €', 860, 1010);
  c.font = '26px "DM Mono", monospace';
  c.textAlign = 'center';
  c.fillText('IVA incluido. Gracias por su visita', 500, 1110);
  const shade = c.createLinearGradient(0, 0, 1000, 900);
  shade.addColorStop(0, 'rgba(0,0,0,.42)');
  shade.addColorStop(0.7, 'rgba(0,0,0,0)');
  c.fillStyle = shade;
  c.fillRect(0, 0, 1000, 1300);
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('No se pudo crear el ejemplo.'))), 'image/jpeg', 0.85));
}
