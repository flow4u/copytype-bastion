// Run once with Node.js (no dependencies): node generate-icons.js
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");

const outDir = path.join(__dirname, "icons");
if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const name = Buffer.from(type, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([name, data])), 0);
  return Buffer.concat([len, name, data, crc]);
}

function renderIcon(size) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  const s = size / 128;

  const inRect = (x, y, rx, ry, rw, rh, rad = 0) => {
    if (x < rx || x > rx + rw || y < ry || y > ry + rh) return false;
    if (!rad) return true;
    const cx = Math.max(rx + rad, Math.min(x, rx + rw - rad));
    const cy = Math.max(ry + rad, Math.min(y, ry + rh - rad));
    return (x - cx) ** 2 + (y - cy) ** 2 <= rad ** 2;
  };

  for (let py = 0; py < size; py++) {
    const rowStart = py * (size * 4 + 1);
    raw[rowStart] = 0;
    for (let px = 0; px < size; px++) {
      const x = (px + 0.5) / s;
      const y = (py + 0.5) / s;
      let r = 0, g = 0, b = 0, a = 0;

      if (inRect(x, y, 4, 4, 120, 120, 26)) {
        const t = (x + y) / 256;
        r = Math.round(2 * (1 - t) + 15 * t);
        g = Math.round(132 * (1 - t) + 23 * t);
        b = Math.round(199 * (1 - t) + 42 * t);
        a = 255;
        if (!inRect(x, y, 8, 8, 112, 112, 22)) {
          r = 56; g = 189; b = 248;
        }
      }

      if (inRect(x, y, 28, 30, 54, 68, 8)) {
        r = 30; g = 41; b = 59; a = 255;
        if (!inRect(x, y, 32, 34, 46, 60, 5)) {
          r = 148; g = 163; b = 184;
        }
      }

      if (inRect(x, y, 43, 21, 24, 13, 4)) {
        r = 56; g = 189; b = 248; a = 255;
      }

      if (inRect(x, y, 39, 46, 28, 5, 2) || inRect(x, y, 39, 58, 22, 5, 2) || inRect(x, y, 39, 70, 15, 5, 2)) {
        r = 226; g = 232; b = 240; a = 255;
      }

      if (inRect(x, y, 60, 64, 50, 44, 10)) {
        r = 15; g = 23; b = 42; a = 255;
        if (!inRect(x, y, 64, 68, 42, 36, 7)) {
          r = 52; g = 211; b = 153;
        }
      }

      const d1 = Math.abs((y - 78) - (x - 71) * 0.8);
      const d2 = Math.abs((94 - y) - (x - 71) * 0.8);
      if (x >= 71 && x <= 81 && y >= 78 && y <= 94 && (d1 < 2.6 || d2 < 2.6)) {
        r = 56; g = 189; b = 248; a = 255;
      }
      if (inRect(x, y, 85, 90, 14, 5, 2)) {
        r = 52; g = 211; b = 153; a = 255;
      }

      const idx = rowStart + 1 + px * 4;
      raw[idx] = r; raw[idx + 1] = g; raw[idx + 2] = b; raw[idx + 3] = a;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;

  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", zlib.deflateSync(raw)),
    pngChunk("IEND", Buffer.alloc(0))
  ]);
}

for (const size of [16, 48, 128]) {
  fs.writeFileSync(path.join(outDir, `icon-${size}.png`), renderIcon(size));
}
console.log("Generated icons/icon-16.png, icon-48.png, and icon-128.png");