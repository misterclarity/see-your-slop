// The 3D painting as a file for other programs. Nothing is sent anywhere: the files are written here, byte by byte.
//
//   .glb   glTF 2.0 in one file, for Blender and most other 3D programs: the painting in its colours, in metres, as
//          large as it was around the painter.
//   .stl   for a 3D printer: closed solids, one millimetre for each stitch. STL has no colours.

import { PALETTE } from "./pattern.js";
import { STITCH } from "./brush.js";

const NAMES = ["Paper", "Black", "Red", "Yellow", "Green", "Orange"];
const linear = (v) => { v /= 255; return +(v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4).toFixed(5); };

// The box around some shapes, and where to put them: the middle over the origin, the lowest point at 0.
function boxOf(shapes) {
  const low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity];
  for (const { at } of shapes) for (let i = 0; i < at.length; i++) { const q = i % 3; if (at[i] < low[q]) low[q] = at[i]; if (at[i] > high[q]) high[q] = at[i]; }
  return { low, high, move: [-(low[0] + high[0]) / 2, -low[1], -(low[2] + high[2]) / 2] };
}

/** How large the painting is, in metres: [across, high, deep]. */
export const sizeOf = (shapes) => { const { low, high } = boxOf(shapes); return low.map((v, q) => high[q] - v); };

/** Shapes, as the parts of solid.js build them, as the bytes of a .glb file. */
export function glbOf(shapes, name = "Sound painting") {
  const { move } = boxOf(shapes), many = new Uint32Array(6), faces = new Uint32Array(6);
  for (const { ink, faces: f } of shapes) { for (const i of ink) many[i & 7]++; for (let t = 0; t < f.length; t += 3) faces[ink[f[t]] & 7]++; }
  const used = NAMES.map((_, i) => i).filter((i) => faces[i]);
  // one mesh with a piece for each ink: its corners, then its triangles
  const json = {
    asset: { version: "2.0", generator: "See Your Slop" }, scene: 0, scenes: [{ name, nodes: [0] }], nodes: [{ name, mesh: 0 }], meshes: [{ name, primitives: [] }],
    materials: used.map((i) => ({ name: NAMES[i], pbrMetallicRoughness: { baseColorFactor: [...PALETTE[i].map(linear), 1], metallicFactor: 0, roughnessFactor: 0.85 }, doubleSided: true })),
    accessors: [], bufferViews: [], buffers: [{ byteLength: 0 }],
  };
  let size = 0;
  const pieces = [];
  used.forEach((i, m) => {
    const at = size, then = at + many[i] * 12;
    size = then + faces[i] * 12;
    json.bufferViews.push({ buffer: 0, byteOffset: at, byteLength: many[i] * 12, target: 34962 }, { buffer: 0, byteOffset: then, byteLength: faces[i] * 12, target: 34963 });
    json.accessors.push({ bufferView: m * 2, componentType: 5126, count: many[i], type: "VEC3", min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] }, { bufferView: m * 2 + 1, componentType: 5125, count: faces[i] * 3, type: "SCALAR" });
    json.meshes[0].primitives.push({ attributes: { POSITION: m * 2 }, indices: m * 2 + 1, material: m });
    pieces[i] = { at, then, corner: 0, index: 0, bounds: json.accessors[m * 2] };
  });
  json.buffers[0].byteLength = size;
  const body = new DataView(new ArrayBuffer(size));
  for (const { at, ink, faces: f } of shapes) {
    const place = new Uint32Array(ink.length);
    for (let c = 0; c < ink.length; c++) {
      const p = pieces[ink[c] & 7];
      if (!p) continue;
      place[c] = p.corner;
      for (let q = 0; q < 3; q++) { const v = Math.fround(at[c * 3 + q] + move[q]); body.setFloat32(p.at + p.corner * 12 + q * 4, v, true); if (v < p.bounds.min[q]) p.bounds.min[q] = v; if (v > p.bounds.max[q]) p.bounds.max[q] = v; }
      p.corner++;
    }
    for (let t = 0; t < f.length; t++) { const p = pieces[ink[f[t - t % 3]] & 7]; body.setUint32(p.then + p.index++ * 4, place[f[t]], true); }
  }
  const words = new TextEncoder().encode(JSON.stringify(json)), text = new Uint8Array(Math.ceil(words.length / 4) * 4).fill(32);
  text.set(words);
  const out = new Uint8Array(12 + 8 + text.length + 8 + size), head = new DataView(out.buffer);
  head.setUint32(0, 0x46546c67, true); head.setUint32(4, 2, true); head.setUint32(8, out.length, true);
  head.setUint32(12, text.length, true); head.setUint32(16, 0x4e4f534a, true); out.set(text, 20);
  head.setUint32(20 + text.length, size, true); head.setUint32(24 + text.length, 0x004e4942, true); out.set(new Uint8Array(body.buffer), 28 + text.length);
  return out;
}

/** Shapes, as the parts of solid.js cast them, as the bytes of a .stl file. The upright of the painting is the upright of the printer. */
export function stlOf(shapes) {
  const { move } = boxOf(shapes), k = 1 / STITCH, many = shapes.reduce((n, s) => n + s.faces.length / 3, 0), out = new DataView(new ArrayBuffer(84 + many * 50));
  new TextEncoder().encodeInto("See Your Slop: a sound painting. One stitch is one millimetre.", new Uint8Array(out.buffer, 0, 80));
  out.setUint32(80, many, true);
  let o = 84;
  const p = new Float64Array(9);
  for (const { at, faces } of shapes) for (let t = 0; t < faces.length; t += 3) {
    for (let c = 0; c < 3; c++) { const i = faces[t + c] * 3; p[c * 3] = Math.fround((at[i] + move[0]) * k); p[c * 3 + 1] = Math.fround(-(at[i + 2] + move[2]) * k); p[c * 3 + 2] = Math.fround((at[i + 1] + move[1]) * k); }
    const a = [p[3] - p[0], p[4] - p[1], p[5] - p[2]], b = [p[6] - p[0], p[7] - p[1], p[8] - p[2]], n = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], l = Math.hypot(...n) || 1;
    for (let q = 0; q < 3; q++) out.setFloat32(o + q * 4, n[q] / l, true);
    for (let q = 0; q < 9; q++) out.setFloat32(o + 12 + q * 4, p[q], true);
    o += 50;
  }
  return new Uint8Array(out.buffer);
}

/** One file in a .zip, stored as it is: for a place that does not let a page save a .glb. */
export function zipOf(name, bytes) {
  const file = new TextEncoder().encode(name), sum = crc(bytes), out = new Uint8Array(30 + file.length + bytes.length + 46 + file.length + 22), v = new DataView(out.buffer), then = 30 + file.length + bytes.length;
  const entry = (at) => { v.setUint16(at, 20, true); v.setUint16(at + 2, 0x0800, true); v.setUint16(at + 4, 0, true); v.setUint32(at + 6, 0x00210000, true); v.setUint32(at + 10, sum, true); v.setUint32(at + 14, bytes.length, true); v.setUint32(at + 18, bytes.length, true); v.setUint16(at + 22, file.length, true); };
  v.setUint32(0, 0x04034b50, true); entry(4); out.set(file, 30); out.set(bytes, 30 + file.length);
  v.setUint32(then, 0x02014b50, true); v.setUint16(then + 4, 20, true); entry(then + 6); out.set(file, then + 46);
  v.setUint32(then + 46 + file.length, 0x06054b50, true); v.setUint16(then + 46 + file.length + 8, 1, true); v.setUint16(then + 46 + file.length + 10, 1, true); v.setUint32(then + 46 + file.length + 12, 46 + file.length, true); v.setUint32(then + 46 + file.length + 16, then, true);
  return out;
}
let table = null;
function crc(bytes) {
  table ??= Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = table[(c ^ bytes[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
