// STL, the format every slicer reads. Binary STL is written; both binary and
// text STL are read, so models the maker uploads can be measured and previewed.
import { Builder, weld, type Mesh } from './mesh';

/** Normal of a triangle, from its three points. */
function normalOf(ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number): [number, number, number] {
  const ux = bx - ax;
  const uy = by - ay;
  const uz = bz - az;
  const vx = cx - ax;
  const vy = cy - ay;
  const vz = cz - az;
  const nx = uy * vz - uz * vy;
  const ny = uz * vx - ux * vz;
  const nz = ux * vy - uy * vx;
  const len = Math.hypot(nx, ny, nz) || 1;
  return [nx / len, ny / len, nz / len];
}

/** Binary STL: an 80-byte header, the triangle count, then 50 bytes per triangle. */
export function toBinaryStl(mesh: Mesh, name = 'Printr part'): Uint8Array {
  const count = mesh.indices.length / 3;
  const buffer = new ArrayBuffer(84 + count * 50);
  const view = new DataView(buffer);
  // "solid" at the start makes some readers take a binary file for a text one.
  const header = `Binary STL from Printr: ${name}`.slice(0, 79);
  for (let i = 0; i < header.length; i++) view.setUint8(i, header.charCodeAt(i) & 0x7f);
  view.setUint32(80, count, true);
  const p = mesh.positions;
  let offset = 84;
  for (let t = 0; t < count; t++) {
    const a = mesh.indices[t * 3] * 3;
    const b = mesh.indices[t * 3 + 1] * 3;
    const c = mesh.indices[t * 3 + 2] * 3;
    const [nx, ny, nz] = normalOf(p[a], p[a + 1], p[a + 2], p[b], p[b + 1], p[b + 2], p[c], p[c + 1], p[c + 2]);
    view.setFloat32(offset, nx, true);
    view.setFloat32(offset + 4, ny, true);
    view.setFloat32(offset + 8, nz, true);
    offset += 12;
    for (const v of [a, b, c]) {
      view.setFloat32(offset, p[v], true);
      view.setFloat32(offset + 4, p[v + 1], true);
      view.setFloat32(offset + 8, p[v + 2], true);
      offset += 12;
    }
    view.setUint16(offset, 0, true);
    offset += 2;
  }
  return new Uint8Array(buffer);
}

const textDecoder = new TextDecoder('utf-8', { fatal: false });

/** Text STL, for when a file must be readable by eye. */
export function toAsciiStl(mesh: Mesh, name = 'printr_part'): string {
  const p = mesh.positions;
  const out: string[] = [`solid ${name.replace(/\s+/g, '_')}`];
  for (let t = 0; t < mesh.indices.length / 3; t++) {
    const a = mesh.indices[t * 3] * 3;
    const b = mesh.indices[t * 3 + 1] * 3;
    const c = mesh.indices[t * 3 + 2] * 3;
    const [nx, ny, nz] = normalOf(p[a], p[a + 1], p[a + 2], p[b], p[b + 1], p[b + 2], p[c], p[c + 1], p[c + 2]);
    out.push(`  facet normal ${nx} ${ny} ${nz}`);
    out.push('    outer loop');
    for (const v of [a, b, c]) out.push(`      vertex ${p[v]} ${p[v + 1]} ${p[v + 2]}`);
    out.push('    endloop');
    out.push('  endfacet');
  }
  out.push(`endsolid ${name.replace(/\s+/g, '_')}`);
  return out.join('\n') + '\n';
}

/** True when the bytes look like an STL file at all. */
export function looksLikeStl(bytes: Uint8Array): boolean {
  if (bytes.length < 84) return false;
  const head = textDecoder.decode(bytes.subarray(0, 512)).trimStart();
  if (/^solid/i.test(head) && /facet/i.test(textDecoder.decode(bytes.subarray(0, Math.min(bytes.length, 4096))))) return true;
  const count = new DataView(bytes.buffer, bytes.byteOffset + 80, 4).getUint32(0, true);
  return bytes.length === 84 + count * 50;
}

/** Reads a binary or text STL. Returns null when it is not one. */
export function parseStl(bytes: Uint8Array): Mesh | null {
  if (bytes.length < 84) return null;
  const head = textDecoder.decode(bytes.subarray(0, 512)).trimStart();
  const isText = /^solid/i.test(head) && /facet/i.test(textDecoder.decode(bytes.subarray(0, Math.min(bytes.length, 8192))));
  if (isText) return parseTextStl(textDecoder.decode(bytes));
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const count = view.getUint32(80, true);
  if (bytes.length < 84 + count * 50) return null;
  const positions = new Float32Array(count * 9);
  const indices = new Uint32Array(count * 3);
  for (let t = 0; t < count; t++) {
    const offset = 84 + t * 50 + 12;
    for (let v = 0; v < 9; v++) positions[t * 9 + v] = view.getFloat32(offset + v * 4, true);
    indices[t * 3] = t * 3;
    indices[t * 3 + 1] = t * 3 + 1;
    indices[t * 3 + 2] = t * 3 + 2;
  }
  return weld({ positions, indices });
}

function parseTextStl(text: string): Mesh | null {
  const b = new Builder();
  const vertex = /vertex\s+([-+0-9.eE]+)\s+([-+0-9.eE]+)\s+([-+0-9.eE]+)/g;
  let match: RegExpExecArray | null;
  let n = 0;
  let a = 0;
  let c = 0;
  while ((match = vertex.exec(text))) {
    const i = b.vertex(Number(match[1]), Number(match[2]), Number(match[3]));
    if (n % 3 === 0) a = i;
    else if (n % 3 === 2) b.tri(a, c, i);
    else c = i;
    n++;
  }
  if (n < 3 || n % 3 !== 0) return null;
  return weld(b.mesh());
}
