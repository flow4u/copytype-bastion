/**
 * scripts/package-extension.mts — Zero-Dependency Extension Bundler & ZIP Builder (TypeScript ESM)
 *
 * Usage:
 *   npm run package
 *
 * Outputs:
 *   1. `dist/copytype-bastion/` — Clean unpacked folder containing ONLY the 13 runtime files
 *      needed by Chrome, Edge, and Firefox (ready to copy to Downloads or Load Unpacked).
 *   2. `dist/copytype-bastion-v<version>.zip` — Deterministic standard PKZIP archive ready for
 *      Chrome Web Store, Microsoft Edge Add-ons, Firefox AMO, or team distribution.
 *
 * Why raw PKZIP + `node:zlib` instead of npm zip libraries or OS shell commands:
 *   Preserves the repository's zero-dependency security posture and works identically across
 *   Linux, ChromeOS, macOS, Windows, and minimal CI containers without external binaries.
 */
import * as fs from "node:fs";
import * as path from "node:path";
import * as zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(scriptDir, "..");
const distRoot = path.join(rootDir, "dist");
const unpackedDir = path.join(distRoot, "copytype-bastion");

// Exact allowlist of runtime files required by the browser extension (everything else is excluded).
const RUNTIME_FILES: readonly string[] = [
  "manifest.json",
  "rules.json",
  "background.js",
  "content.js",
  "keymap.js",
  "options.html",
  "options.js",
  "help.html",
  "theme.js",
  "icons/icon-16.png",
  "icons/icon-32.png",
  "icons/icon-48.png",
  "icons/icon-128.png"
];

/**
 * Standard IEEE 802.3 CRC-32 checksum used by PKZIP file headers.
 */
function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

/**
 * Builds a deterministic PKZIP (Deflate, version 2.0) buffer from `(relativePosixPath, rawBytes)` entries.
 * Uses a fixed DOS timestamp (`1980-01-01 00:00:00`) so identical source files produce byte-identical ZIPs.
 */
function buildDeterministicZip(entries: ReadonlyArray<{ name: string; data: Buffer }>): Buffer {
  const localChunks: Buffer[] = [];
  const centralChunks: Buffer[] = [];
  let offset = 0;

  // Fixed MS-DOS date/time (1980-01-01 00:00:00) for reproducible security audit builds.
  const dosTime = 0x0000;
  const dosDate = 0x0021;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, "utf8");
    const uncompressed = entry.data;
    const deflated = zlib.deflateRawSync(uncompressed, { level: 9 });
    // Store PNGs uncompressed if Deflate doesn't shrink them; use Deflate (method 8) otherwise.
    const useStore = deflated.length >= uncompressed.length;
    const payload = useStore ? uncompressed : deflated;
    const method = useStore ? 0 : 8;
    const checksum = crc32(uncompressed);

    // Local File Header (30 bytes + filename)
    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0); // PK\x03\x04
    localHeader.writeUInt16LE(20, 4);         // Version needed (2.0)
    localHeader.writeUInt16LE(0x0800, 6);     // UTF-8 filename flag
    localHeader.writeUInt16LE(method, 8);
    localHeader.writeUInt16LE(dosTime, 10);
    localHeader.writeUInt16LE(dosDate, 12);
    localHeader.writeUInt32LE(checksum, 14);
    localHeader.writeUInt32LE(payload.length, 18);
    localHeader.writeUInt32LE(uncompressed.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);         // Extra field length

    localChunks.push(localHeader, nameBuf, payload);

    // Central Directory File Header (46 bytes + filename)
    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0); // PK\x01\x02
    centralHeader.writeUInt16LE(20, 4);         // Version made by
    centralHeader.writeUInt16LE(20, 6);         // Version needed
    centralHeader.writeUInt16LE(0x0800, 8);     // UTF-8 filename flag
    centralHeader.writeUInt16LE(method, 10);
    centralHeader.writeUInt16LE(dosTime, 12);
    centralHeader.writeUInt16LE(dosDate, 14);
    centralHeader.writeUInt32LE(checksum, 16);
    centralHeader.writeUInt32LE(payload.length, 20);
    centralHeader.writeUInt32LE(uncompressed.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);         // Extra length
    centralHeader.writeUInt16LE(0, 32);         // Comment length
    centralHeader.writeUInt16LE(0, 34);         // Disk number
    centralHeader.writeUInt16LE(0, 36);         // Internal attrs
    centralHeader.writeUInt32LE(0, 38);         // External attrs
    centralHeader.writeUInt32LE(offset, 42);    // Relative offset of local header

    centralChunks.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + payload.length;
  }

  const centralDirBuf = Buffer.concat(centralChunks);
  const endOfCentralDir = Buffer.alloc(22);
  endOfCentralDir.writeUInt32LE(0x06054b50, 0); // PK\x05\x06
  endOfCentralDir.writeUInt16LE(0, 4);
  endOfCentralDir.writeUInt16LE(0, 6);
  endOfCentralDir.writeUInt16LE(entries.length, 8);
  endOfCentralDir.writeUInt16LE(entries.length, 10);
  endOfCentralDir.writeUInt32LE(centralDirBuf.length, 12);
  endOfCentralDir.writeUInt32LE(offset, 16);
  endOfCentralDir.writeUInt16LE(0, 20);

  return Buffer.concat([...localChunks, centralDirBuf, endOfCentralDir]);
}

// 1. Verify all allowlisted runtime files exist and read manifest version.
const manifestRaw = fs.readFileSync(path.join(rootDir, "manifest.json"), "utf8");
const manifest = JSON.parse(manifestRaw) as { version: string; version_name?: string };
const versionLabel = manifest.version_name || manifest.version;

fs.rmSync(distRoot, { recursive: true, force: true });
fs.mkdirSync(path.join(unpackedDir, "icons"), { recursive: true });

const zipEntries: Array<{ name: string; data: Buffer }> = [];

for (const relPath of RUNTIME_FILES) {
  const srcPath = path.join(rootDir, relPath);
  if (!fs.existsSync(srcPath)) {
    throw new Error(`Missing required runtime file: ${relPath} (did you run 'npm run build'?)`);
  }
  const data = fs.readFileSync(srcPath);
  const destPath = path.join(unpackedDir, relPath);
  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  fs.copyFileSync(srcPath, destPath);
  zipEntries.push({ name: relPath, data });
}

// 2. Write store-ready ZIP archive alongside the clean unpacked folder.
const zipFileName = `copytype-bastion-v${versionLabel}.zip`;
const zipOutPath = path.join(distRoot, zipFileName);
const zipBuffer = buildDeterministicZip(zipEntries);
fs.writeFileSync(zipOutPath, zipBuffer);

console.log(`Packaged ${RUNTIME_FILES.length} runtime files:`);
console.log(`  Unpacked folder -> dist/copytype-bastion/`);
console.log(`  Store ZIP       -> dist/${zipFileName} (${(zipBuffer.length / 1024).toFixed(1)} KB)`);
