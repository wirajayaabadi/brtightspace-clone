// Reads a WorldPop population raster (GeoTIFF or BigTIFF, tiled, LZW or uncompressed, 32-bit float,
// geographic coordinates) without any native library. Only what this file format needs is
// implemented: one image, one band, tiles, predictor 1.
//
// A cell holds the estimated number of residents in that cell. The "nodata" value marks cells the
// source leaves empty (water, unsettled land in the constrained product): they are returned with
// population null, never as zero.
import fs from "node:fs";

const TYPE_SIZE = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8, 16: 8, 17: 8, 18: 8 };

function readValue(buf, type, at) {
  switch (type) {
    case 1: case 2: case 6: case 7: return buf.readUInt8(at);
    case 3: return buf.readUInt16LE(at);
    case 4: return buf.readUInt32LE(at);
    case 8: return buf.readInt16LE(at);
    case 9: return buf.readInt32LE(at);
    case 11: return buf.readFloatLE(at);
    case 12: return buf.readDoubleLE(at);
    case 16: case 18: return Number(buf.readBigUInt64LE(at));
    case 17: return Number(buf.readBigInt64LE(at));
    default: throw new Error(`Tipe TIFF ${type} tidak didukung.`);
  }
}

/** TIFF LZW: codes written most significant bit first, 9 to 12 bits, code width grows one code early. */
export function lzwDecode(src, expected) {
  const out = Buffer.allocUnsafe(expected);
  const prefix = new Int32Array(4096);
  const suffix = new Uint8Array(4096);
  const length = new Uint16Array(4096);
  for (let i = 0; i < 256; i++) { prefix[i] = -1; suffix[i] = i; length[i] = 1; }
  let bitPos = 0, width = 9, next = 258, old = -1, o = 0;
  const totalBits = src.length * 8;
  const read = () => {
    if (bitPos + width > totalBits) return 257;
    let v = 0;
    for (let i = 0; i < width; i++) { v = (v << 1) | ((src[(bitPos + i) >> 3] >> (7 - ((bitPos + i) & 7))) & 1); }
    bitPos += width;
    return v;
  };
  const firstOf = (code) => { let c = code; while (prefix[c] !== -1) c = prefix[c]; return suffix[c]; };
  const write = (code) => {
    const n = length[code];
    if (o + n > expected) throw new Error("Data LZW lebih panjang dari ukuran petak.");
    let c = code;
    for (let i = n - 1; i >= 0; i--) { out[o + i] = suffix[c]; c = prefix[c]; }
    o += n;
  };
  for (;;) {
    let code = read();
    if (code === 257) break;
    if (code === 256) {
      width = 9; next = 258;
      code = read();
      if (code === 257) break;
      write(code);
      old = code;
      continue;
    }
    if (code < next) {
      write(code);
      if (old !== -1) { prefix[next] = old; suffix[next] = firstOf(code); length[next] = length[old] + 1; next += 1; }
    } else {
      if (old === -1) throw new Error("Aliran LZW rusak.");
      prefix[next] = old; suffix[next] = firstOf(old); length[next] = length[old] + 1; next += 1;
      write(code);
    }
    old = code;
    if (next + 1 >= (1 << width) && width < 12) width += 1;
    if (o >= expected) break;
  }
  if (o !== expected) throw new Error(`Petak LZW berisi ${o} bita, diharapkan ${expected}.`);
  return out;
}

export function openWorldPop(file) {
  const fd = fs.openSync(file, "r");
  const size = fs.fstatSync(fd).size;
  const at = (offset, length) => { const b = Buffer.allocUnsafe(length); fs.readSync(fd, b, 0, length, offset); return b; };
  const head = at(0, 16);
  if (head.toString("latin1", 0, 2) !== "II") throw new Error("Hanya TIFF little-endian yang didukung.");
  const magic = head.readUInt16LE(2);
  const big = magic === 43;
  if (!big && magic !== 42) throw new Error("Bukan berkas TIFF.");
  const ifdAt = big ? Number(head.readBigUInt64LE(8)) : head.readUInt32LE(4);
  const count = big ? Number(at(ifdAt, 8).readBigUInt64LE(0)) : at(ifdAt, 2).readUInt16LE(0);
  const entrySize = big ? 20 : 12;
  const entries = at(ifdAt + (big ? 8 : 2), count * entrySize);
  const tags = new Map();
  for (let i = 0; i < count; i++) {
    const e = i * entrySize;
    const tag = entries.readUInt16LE(e), type = entries.readUInt16LE(e + 2);
    const n = big ? Number(entries.readBigUInt64LE(e + 4)) : entries.readUInt32LE(e + 4);
    const valueAt = e + (big ? 12 : 8);
    const bytes = (TYPE_SIZE[type] ?? 1) * n;
    const data = bytes <= (big ? 8 : 4) ? entries.subarray(valueAt, valueAt + bytes) : at(big ? Number(entries.readBigUInt64LE(valueAt)) : entries.readUInt32LE(valueAt), bytes);
    tags.set(tag, type === 2 ? data.toString("latin1").replace(/\0+$/, "") : Array.from({ length: n }, (_, k) => readValue(data, type, k * TYPE_SIZE[type])));
  }
  const one = (tag, fallback) => { const v = tags.get(tag); return v === undefined ? fallback : Array.isArray(v) ? v[0] : v; };
  const width = one(256), height = one(257), compression = one(259, 1), predictor = one(317, 1);
  const tileWidth = one(322), tileHeight = one(323);
  const offsets = tags.get(324), byteCounts = tags.get(325);
  if (!tileWidth || !offsets) throw new Error("Hanya TIFF berpetak (tiled) yang didukung.");
  if (one(258) !== 32 || one(339) !== 3) throw new Error("Hanya raster float 32-bit yang didukung.");
  if (compression !== 1 && compression !== 5) throw new Error(`Kompresi TIFF ${compression} tidak didukung.`);
  if (predictor !== 1) throw new Error(`Predictor TIFF ${predictor} tidak didukung.`);
  const scale = tags.get(33550), tie = tags.get(33922);
  if (!scale || !tie) throw new Error("Georeferensi (ModelPixelScale, ModelTiepoint) tidak ada.");
  const pixel = scale[0];
  if (Math.abs(scale[0] - scale[1]) > 1e-12) throw new Error("Piksel tidak persegi.");
  const originLng = tie[3] - tie[0] * pixel, originLat = tie[4] + tie[1] * pixel;
  const nodata = Number(one(42113, "NaN"));
  const across = Math.ceil(width / tileWidth);
  const cache = new Map();
  const tile = (index) => {
    let t = cache.get(index);
    if (!t) {
      const raw = at(offsets[index], byteCounts[index]);
      const bytes = compression === 5 ? lzwDecode(raw, tileWidth * tileHeight * 4) : raw;
      t = new Float32Array(bytes.buffer, bytes.byteOffset, tileWidth * tileHeight).slice();
      cache.set(index, t);
      if (cache.size > 64) cache.delete(cache.keys().next().value);
    }
    return t;
  };
  const valueAt = (col, row) => {
    if (col < 0 || row < 0 || col >= width || row >= height) return undefined;
    const v = tile(Math.floor(row / tileHeight) * across + Math.floor(col / tileWidth))[(row % tileHeight) * tileWidth + (col % tileWidth)];
    return v === nodata || Number.isNaN(v) || v < 0 ? null : v;
  };
  const extent = { west: originLng, north: originLat, east: originLng + width * pixel, south: originLat - height * pixel };
  return {
    meta: { width, height, pixel, originLng, originLat, nodata, compression, tiles: offsets.length, bytes: size, extent },
    cellDegrees: pixel,
    extent: [extent],
    /** Cells of the grid that touch a box, with population null where the source has no value. Cells outside the raster are not returned. */
    cellsIn(box) {
      const c1 = Math.floor((box.west - originLng) / pixel), c2 = Math.floor((box.east - originLng) / pixel);
      const r1 = Math.floor((originLat - box.north) / pixel), r2 = Math.floor((originLat - box.south) / pixel);
      const cells = [];
      for (let row = r1; row <= r2; row++) for (let col = c1; col <= c2; col++) {
        const population = valueAt(col, row);
        if (population === undefined) continue;
        cells.push({ col, row, west: originLng + col * pixel, east: originLng + (col + 1) * pixel, north: originLat - row * pixel, south: originLat - (row + 1) * pixel, population });
      }
      return cells;
    },
    /** Sum of every cell with a value: used to check the reader against the published national total. */
    total() {
      let sum = 0, cells = 0;
      for (let i = 0; i < offsets.length; i++) {
        const t = tile(i);
        const tr = Math.floor(i / across) * tileHeight, tc = (i % across) * tileWidth;
        for (let y = 0; y < tileHeight && tr + y < height; y++) for (let x = 0; x < tileWidth && tc + x < width; x++) {
          const v = t[y * tileWidth + x];
          if (v !== nodata && !Number.isNaN(v) && v >= 0) { sum += v; cells += 1; }
        }
      }
      return { sum, cells };
    },
    close() { fs.closeSync(fd); },
  };
}

if (process.argv[1] && process.argv[1].endsWith("worldpop.mjs") && process.argv[2]) {
  const w = openWorldPop(process.argv[2]);
  const started = Date.now();
  console.log(JSON.stringify(w.meta));
  console.log(JSON.stringify({ ...w.total(), ms: Date.now() - started }));
  w.close();
}
