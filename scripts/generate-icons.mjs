// Gera os ícones PNG da extensão a partir de assets/logo.webp
// (recorta a margem transparente e redimensiona).
import sharp from "sharp";
import { mkdirSync } from "node:fs";

const SOURCE = "assets/logo.webp";

const { data, info } = await sharp(SOURCE).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
let minX = info.width, minY = info.height, maxX = 0, maxY = 0;
for (let y = 0; y < info.height; y++)
  for (let x = 0; x < info.width; x++)
    if (data[(y * info.width + x) * 4 + 3] > 24) {
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    }
const side = Math.max(maxX - minX, maxY - minY) + 1;
const cropped = await sharp(SOURCE)
  .extract({ left: minX, top: minY, width: Math.min(side, info.width - minX), height: Math.min(side, info.height - minY) })
  .png()
  .toBuffer();

mkdirSync("public/icons", { recursive: true });
for (const size of [16, 32, 48, 128, 256]) {
  await sharp(cropped).resize(size, size, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toFile(`public/icons/icon${size}.png`);
}
console.log(`Ícones gerados a partir de ${SOURCE} (área útil ${side}px).`);
