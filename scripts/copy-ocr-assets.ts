// Copia el motor de OCR a public/ para servirlo desde nuestro propio dominio, sin CDN.
import { copyFileSync, mkdirSync, readdirSync } from 'node:fs';

const root = new URL('..', import.meta.url);
const out = new URL('public/ocr/', root);
mkdirSync(out, { recursive: true });

const copy = (from: string, name: string) => copyFileSync(new URL(`node_modules/${from}/${name}`, root), new URL(name, out));

copy('tesseract.js/dist', 'worker.min.js');
copy('@tesseract.js-data/spa/4.0.0_best_int', 'spa.traineddata.gz');
for (const file of readdirSync(new URL('node_modules/tesseract.js-core/', root))) {
  if (file.endsWith('lstm.wasm.js')) copy('tesseract.js-core', file);
}
