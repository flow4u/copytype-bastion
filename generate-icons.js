// Run: node generate-icons.js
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

// Distance from point (px, py) to line segment (ax, ay)-(bx, by)
function distToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  let t = lenSq === 0 ? 0 : ((px - ax) * dx + (py - ay) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  const cx = ax + t * dx;
  const cy = ay + t * dy;
  return Math.hypot(px - cx, py - cy);
}

// Signed distance to rounded box centered at (64, 64) with half-size (56, 56) and radius 28
function sdRoundBox(x, y, hx = 56, hy = 56, r = 28) {
  const qx = Math.abs(x - 64) - hx + r;
  const qy = Math.abs(y - 64) - hy + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

function sampleColor(x, y) {
  const boxDist = sdRoundBox(x, y, 56, 56, 28);
  if (boxDist > 0) return [0, 0, 0, 0];

  // Clean Azure Sky-to-Ocean gradient
  const t = Math.max(0, Math.min(1, (x + y - 16) / 224));
  let r = Math.round(14 * (1 - t) + 3 * t);
  let g = Math.round(165 * (1 - t) + 105 * t);
  let b = Math.round(233 * (1 - t) + 161 * t);

  // Bold white '>' chevron (stroke radius = 7.5 -> 15px thick)
  const dTop = distToSegment(x, y, 34, 43, 58, 64);
  const dBot = distToSegment(x, y, 58, 64, 34, 85);
  if (Math.min(dTop, dBot) <= 7.5) {
    return [255, 255, 255, 255];
  }

  // Bold emerald '_' cursor bar (stroke radius = 7.5 -> 15px thick)
  const dCursor = distToSegment(x, y, 68, 85, 95, 85);
  if (dCursor <= 7.5) {
    return [52, 211, 153, 255];
  }

  return [r, g, b, 255];
}

function renderIcon(size) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  const ss = 4; // 4x4 supersampling for crisp anti-aliased edges at 16x16 & 32x32

  for (let py = 0; py < size; py++) {
    const rowStart = py * (size * 4 + 1);
    raw[rowStart] = 0;
    for (let px = 0; px < size; px++) {
      let rSum = 0, gSum = 0, bSum = 0, aSum = 0;
      for (let sy = 0; sy < ss; sy++) {
        for (let sx = 0; sx < ss; sx++) {
          const u = ((px + (sx + 0.5) / ss) / size) * 128;
          const v = ((py + (sy + 0.5) / ss) / size) * 128;
          const [r, g, b, a] = sampleColor(u, v);
          rSum += r * a;
          gSum += g * a;
          bSum += b * a;
          aSum += a;
        }
      }
      const samples = ss * ss;
      const idx = rowStart + 1 + px * 4;
      if (aSum === 0) {
        raw[idx] = 0; raw[idx + 1] = 0; raw[idx + 2] = 0; raw[idx + 3] = 0;
      } else {
        raw[idx] = Math.round(rSum / aSum);
        raw[idx + 1] = Math.round(gSum / aSum);
        raw[idx + 2] = Math.round(bSum / aSum);
        raw[idx + 3] = Math.round(aSum / samples);
      }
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

for (const size of [16, 32, 48, 128]) {
  fs.writeFileSync(path.join(outDir, `icon-${size}.png`), renderIcon(size));
}
console.log("Generated crisp icons: icon-16.png, icon-32.png, icon-48.png, icon-128.png");