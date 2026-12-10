/**
 * scripts/generate-icons.mts — Zero-Dependency PNG Toolbar Icon Generator (TypeScript ESM)
 *
 * Usage:
 *   npm run icons   (or: node scripts/generate-icons.mts on Node 22.6+)
 *
 * Why this script uses raw Node.js `zlib` + PNG chunks instead of `sharp` or `canvas`:
 *   Keeping zero third-party runtime packages makes security auditing and self-compilation
 *   trivial—anyone with Node.js can deterministically regenerate `icons/icon-{16,32,48,128}.png`
 *   from plain, readable math without installing native binaries.
 *
 * Visual design (rendered in a virtual 128×128 coordinate space with 4×4 supersampling):
 *   - Rounded squircle badge with an Azure Sky-to-Ocean diagonal gradient
 *   - Crisp white `>` terminal prompt chevron + emerald `_` cursor bar
 */
import * as fs from "node:fs";
import * as path from "node:path";
import * as zlib from "node:zlib";
import { fileURLToPath } from "node:url";

type RGBA = [number, number, number, number];

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.resolve(scriptDir, "..", "icons");
if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });

/**
 * Computes standard IEEE 802.3 CRC-32 checksum required at the end of every PNG chunk.
 */
function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  return (c ^ 0xffffffff) >>> 0;
}

/**
 * Encodes a single PNG chunk: `[4-byte length][4-byte ASCII type][data][4-byte CRC]`.
 */
function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const name = Buffer.from(type, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([name, data])), 0);
  return Buffer.concat([len, name, data, crc]);
}

/**
 * Euclidean distance from point `(px, py)` to line segment `(ax, ay) -> (bx, by)`.
 * Used to draw smooth round-capped strokes for the `>` chevron and `_` cursor.
 */
function distToSegment(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  let t = lenSq === 0 ? 0 : ((px - ax) * dx + (py - ay) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  const cx = ax + t * dx;
  const cy = ay + t * dy;
  return Math.hypot(px - cx, py - cy);
}

/**
 * Signed Distance Function (SDF) for a rounded rectangle centered at `(64, 64)`.
 * Returns `<= 0` inside the rounded icon badge and `> 0` outside (transparent).
 */
function sdRoundBox(x: number, y: number, hx = 56, hy = 56, r = 28): number {
  const qx = Math.abs(x - 64) - hx + r;
  const qy = Math.abs(y - 64) - hy + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

/**
 * Evaluates RGBA color `[r, g, b, a]` at virtual 128×128 coordinate `(x, y)`.
 */
function sampleColor(x: number, y: number): RGBA {
  const boxDist = sdRoundBox(x, y, 56, 56, 28);
  if (boxDist > 0) return [0, 0, 0, 0];

  // Diagonal Azure Sky (#0ea5e9) to Deep Ocean (#0369a1) background gradient
  const t = Math.max(0, Math.min(1, (x + y - 16) / 224));
  const r = Math.round(14 * (1 - t) + 3 * t);
  const g = Math.round(165 * (1 - t) + 105 * t);
  const b = Math.round(233 * (1 - t) + 161 * t);

  // White `>` prompt chevron (stroke radius 7.5 -> 15px thick in 128-space)
  const dTop = distToSegment(x, y, 34, 43, 58, 64);
  const dBot = distToSegment(x, y, 58, 64, 34, 85);
  if (Math.min(dTop, dBot) <= 7.5) {
    return [255, 255, 255, 255];
  }

  // Emerald `_` terminal cursor bar
  const dCursor = distToSegment(x, y, 68, 85, 95, 85);
  if (dCursor <= 7.5) {
    return [52, 211, 153, 255];
  }

  return [r, g, b, 255];
}

/**
 * Renders an anti-aliased `size × size` 8-bit RGBA PNG buffer using 4×4 supersampling
 * (premultiplied alpha averaging prevents dark fringes along curved icon edges).
 */
function renderIcon(size: number): Buffer {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  const ss = 4;

  for (let py = 0; py < size; py++) {
    const rowStart = py * (size * 4 + 1);
    raw[rowStart] = 0; // PNG scanline filter type 0 (None)
    for (let px = 0; px < size; px++) {
      let rSum = 0;
      let gSum = 0;
      let bSum = 0;
      let aSum = 0;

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
        raw[idx] = 0;
        raw[idx + 1] = 0;
        raw[idx + 2] = 0;
        raw[idx + 3] = 0;
      } else {
        raw[idx] = Math.round(rSum / aSum);
        raw[idx + 1] = Math.round(gSum / aSum);
        raw[idx + 2] = Math.round(bSum / aSum);
        raw[idx + 3] = Math.round(aSum / samples);
      }
    }
  }

  // PNG IHDR: width, height, 8-bit depth, color type 6 (RGBA)
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;

  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), // Standard 8-byte PNG signature
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", zlib.deflateSync(raw)),
    pngChunk("IEND", Buffer.alloc(0))
  ]);
}

for (const size of [16, 32, 48, 128] as const) {
  fs.writeFileSync(path.join(outDir, `icon-${size}.png`), renderIcon(size));
}
console.log("Generated crisp icons: icon-16.png, icon-32.png, icon-48.png, icon-128.png");
