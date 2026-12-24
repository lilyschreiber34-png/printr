// STEP (ISO 10303-21, AP214): the CAD exchange format. A mesh is turned into a
// proper solid: flat regions of the surface become single planar faces with
// real edges, so a CAD program sees a box as six faces, a plate with four
// holes as a face with four inner loops, and so on.
import { triangleNormal, type Mesh, type Pt3 } from './mesh';

/**
 * Groups of triangles that lie in one plane and touch along edges. Each group
 * becomes one face of the solid. Curved surfaces stay as many narrow strips,
 * which is what a mesh can honestly say about them.
 */
export function groupCoplanar(mesh: Mesh, angleToleranceRadians = 0.01, planeTolerance = 1e-4): number[][] {
  const triCount = mesh.indices.length / 3;
  const normals: Pt3[] = new Array(triCount);
  const offsets = new Float64Array(triCount);
  for (let t = 0; t < triCount; t++) {
    const n = triangleNormal(mesh, t);
    normals[t] = n;
    const a = mesh.indices[t * 3] * 3;
    offsets[t] = n[0] * mesh.positions[a] + n[1] * mesh.positions[a + 1] + n[2] * mesh.positions[a + 2];
  }
  // Triangles that share an edge.
  const byEdge = new Map<string, number[]>();
  for (let t = 0; t < triCount; t++) {
    for (let k = 0; k < 3; k++) {
      const a = mesh.indices[t * 3 + k];
      const b = mesh.indices[t * 3 + ((k + 1) % 3)];
      const key = a < b ? `${a},${b}` : `${b},${a}`;
      const list = byEdge.get(key);
      if (list) list.push(t);
      else byEdge.set(key, [t]);
    }
  }
  const cosTolerance = Math.cos(angleToleranceRadians);
  const group = new Int32Array(triCount).fill(-1);
  const groups: number[][] = [];
  for (let seed = 0; seed < triCount; seed++) {
    if (group[seed] >= 0) continue;
    const id = groups.length;
    const members = [seed];
    group[seed] = id;
    const stack = [seed];
    const n = normals[seed];
    const d = offsets[seed];
    while (stack.length) {
      const t = stack.pop()!;
      for (let k = 0; k < 3; k++) {
        const a = mesh.indices[t * 3 + k];
        const b = mesh.indices[t * 3 + ((k + 1) % 3)];
        const others = byEdge.get(a < b ? `${a},${b}` : `${b},${a}`) ?? [];
        for (const other of others) {
          if (group[other] >= 0) continue;
          const m = normals[other];
          if (n[0] * m[0] + n[1] * m[1] + n[2] * m[2] < cosTolerance) continue;
          if (Math.abs(offsets[other] - d) > planeTolerance) continue;
          group[other] = id;
          members.push(other);
          stack.push(other);
        }
      }
    }
    groups.push(members);
  }
  return groups;
}

/** Connected pieces of the surface: each closed one is a solid of its own. */
export function shellsOf(mesh: Mesh): number[][] {
  const triCount = mesh.indices.length / 3;
  const byVertex = new Map<number, number[]>();
  for (let t = 0; t < triCount; t++) {
    for (let k = 0; k < 3; k++) {
      const v = mesh.indices[t * 3 + k];
      const list = byVertex.get(v);
      if (list) list.push(t);
      else byVertex.set(v, [t]);
    }
  }
  const seen = new Uint8Array(triCount);
  const shells: number[][] = [];
  for (let seed = 0; seed < triCount; seed++) {
    if (seen[seed]) continue;
    const members = [seed];
    seen[seed] = 1;
    const stack = [seed];
    while (stack.length) {
      const t = stack.pop()!;
      for (let k = 0; k < 3; k++) {
        for (const other of byVertex.get(mesh.indices[t * 3 + k]) ?? []) {
          if (!seen[other]) {
            seen[other] = 1;
            members.push(other);
            stack.push(other);
          }
        }
      }
    }
    shells.push(members);
  }
  return shells;
}

/** The outline(s) of a flat region: chains of edges that only one of its triangles uses. */
function boundaryLoops(mesh: Mesh, tris: number[]): number[][] {
  const count = new Map<string, { a: number; b: number; n: number }>();
  for (const t of tris) {
    for (let k = 0; k < 3; k++) {
      const a = mesh.indices[t * 3 + k];
      const b = mesh.indices[t * 3 + ((k + 1) % 3)];
      const key = a < b ? `${a},${b}` : `${b},${a}`;
      const entry = count.get(key);
      if (entry) entry.n++;
      else count.set(key, { a, b, n: 1 });
    }
  }
  const next = new Map<number, number[]>();
  for (const edge of count.values()) {
    if (edge.n !== 1) continue;
    const list = next.get(edge.a);
    if (list) list.push(edge.b);
    else next.set(edge.a, [edge.b]);
  }
  const loops: number[][] = [];
  for (const start of [...next.keys()]) {
    while ((next.get(start)?.length ?? 0) > 0) {
      const loop = [start];
      let current = next.get(start)!.pop()!;
      while (current !== start) {
        loop.push(current);
        const outs = next.get(current);
        if (!outs || outs.length === 0) break; // should not happen on a clean surface
        current = outs.pop()!;
      }
      loops.push(loop);
    }
  }
  return loops;
}

function sub(a: Pt3, b: Pt3): Pt3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}
function cross(a: Pt3, b: Pt3): Pt3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
function unit(v: Pt3): Pt3 {
  const len = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / len, v[1] / len, v[2] / len];
}

/** A real number the way STEP writes it: always with a decimal point, no trailing zeros. */
function real(v: number): string {
  const rounded = Math.abs(v) < 5e-7 ? '0.' : v.toFixed(6).replace(/0+$/, '');
  return rounded === '-0.' ? '0.' : rounded;
}

class Part21 {
  private lines: string[] = [];
  private next = 1;

  add(type: string, args: string): number {
    const id = this.next++;
    this.lines.push(`#${id}=${type}(${args});`);
    return id;
  }

  /** A complex entity, written as several parts in one bracket. */
  complex(parts: string[]): number {
    const id = this.next++;
    this.lines.push(`#${id}=(${parts.join(' ')});`);
    return id;
  }

  get text(): string {
    return this.lines.join('\n');
  }
}

/** Writes the mesh as a STEP file. Call only for a closed mesh: one that is a real solid. */
export function toStep(mesh: Mesh, name = 'Printr part'): string {
  const w = new Part21();
  const p = mesh.positions;
  const point = (v: number) => {
    const i = v * 3;
    return w.add('CARTESIAN_POINT', `'',(${real(p[i])},${real(p[i + 1])},${real(p[i + 2])})`);
  };
  const vertexCache = new Map<number, number>();
  const vertex = (v: number) => {
    let id = vertexCache.get(v);
    if (id === undefined) {
      const pt = point(v);
      id = w.add('VERTEX_POINT', `'',#${pt}`);
      vertexCache.set(v, id);
    }
    return id;
  };
  const edgeCache = new Map<string, number>();
  const edge = (a: number, b: number) => {
    const key = a < b ? `${a},${b}` : `${b},${a}`;
    const from = Math.min(a, b);
    const to = Math.max(a, b);
    let id = edgeCache.get(key);
    if (id === undefined) {
      const fi = from * 3;
      const ti = to * 3;
      const dir = unit([p[ti] - p[fi], p[ti + 1] - p[fi + 1], p[ti + 2] - p[fi + 2]]);
      const length = Math.hypot(p[ti] - p[fi], p[ti + 1] - p[fi + 1], p[ti + 2] - p[fi + 2]);
      const origin = point(from);
      const direction = w.add('DIRECTION', `'',(${real(dir[0])},${real(dir[1])},${real(dir[2])})`);
      const vector = w.add('VECTOR', `'',#${direction},${real(length)}`);
      const line = w.add('LINE', `'',#${origin},#${vector}`);
      id = w.add('EDGE_CURVE', `'',#${vertex(from)},#${vertex(to)},#${line},.T.`);
      edgeCache.set(key, id);
    }
    return id;
  };

  const groups = groupCoplanar(mesh);
  const shells = shellsOf(mesh);
  const shellOfTriangle = new Map<number, number>();
  shells.forEach((members, s) => members.forEach((t) => shellOfTriangle.set(t, s)));
  const shellFaces: number[][] = shells.map(() => []);

  for (const tris of groups) {
    const normal = triangleNormal(mesh, tris[0]);
    // Any direction across the face serves as its x axis.
    const xAxis = unit(cross(Math.abs(normal[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0], normal));
    const loops = boundaryLoops(mesh, tris);
    const bounds: { area: number; id: number }[] = loops.map((loop) => {
      const oriented = loop.map((v, i) => {
        const a = v * 3;
        const b = loop[(i + 1) % loop.length] * 3;
        return { edge: edge(v, loop[(i + 1) % loop.length]), forward: v < loop[(i + 1) % loop.length], a, b };
      });
      const edges = oriented.map((o) => w.add('ORIENTED_EDGE', `'',*,*,#${o.edge},${o.forward ? '.T.' : '.F.'}`));
      const loopId = w.add('EDGE_LOOP', `'',(${edges.map((e) => `#${e}`).join(',')})`);
      // Signed area in the face's plane: the outline runs the same way round as its triangles.
      const c: Pt3 = [p[loop[0] * 3], p[loop[0] * 3 + 1], p[loop[0] * 3 + 2]];
      let area = 0;
      for (const { a, b } of oriented) {
        area += cross(sub([p[b], p[b + 1], p[b + 2]], c), sub([p[a], p[a + 1], p[a + 2]], c)).reduce((s, x, k) => s + x * normal[k], 0);
      }
      return { area: area / 2, id: loopId };
    });
    bounds.sort((x, y) => y.area - x.area);
    const boundIds = bounds.map((b, i) => w.add(i === 0 ? 'FACE_OUTER_BOUND' : 'FACE_BOUND', `'',#${b.id},.T.`));
    const ax3 = w.add(
      'AXIS2_PLACEMENT_3D',
      `'',#${point(mesh.indices[tris[0] * 3])},#${w.add('DIRECTION', `'',(${real(normal[0])},${real(normal[1])},${real(normal[2])})`)},#${w.add('DIRECTION', `'',(${real(xAxis[0])},${real(xAxis[1])},${real(xAxis[2])})`)}`,
    );
    const plane = w.add('PLANE', `'',#${ax3}`);
    const face = w.add('ADVANCED_FACE', `'',(${boundIds.map((b) => `#${b}`).join(',')}),#${plane},.T.`);
    const shell = shellOfTriangle.get(tris[0]) ?? 0;
    shellFaces[shell].push(face);
  }

  const solids = shellFaces.filter((faces) => faces.length > 0).map((faces) => {
    const shell = w.add('CLOSED_SHELL', `'',(${faces.map((f) => `#${f}`).join(',')})`);
    return w.add('MANIFOLD_SOLID_BREP', `'',#${shell}`);
  });

  const zero = w.add('CARTESIAN_POINT', `'',(0.,0.,0.)`);
  const up = w.add('DIRECTION', `'',(0.,0.,1.)`);
  const right = w.add('DIRECTION', `'',(1.,0.,0.)`);
  const axis = w.add('AXIS2_PLACEMENT_3D', `'',#${zero},#${up},#${right}`);

  const lengthUnit = w.complex(['LENGTH_UNIT()', 'NAMED_UNIT(*)', 'SI_UNIT(.MILLI.,.METRE.)']);
  const angleUnit = w.complex(['NAMED_UNIT(*)', 'PLANE_ANGLE_UNIT()', 'SI_UNIT($,.RADIAN.)']);
  const solidUnit = w.complex(['NAMED_UNIT(*)', 'SI_UNIT($,.STERADIAN.)', 'SOLID_ANGLE_UNIT()']);
  const uncertainty = w.add('UNCERTAINTY_MEASURE_WITH_UNIT', `LENGTH_MEASURE(1.E-07),#${lengthUnit},'distance_accuracy_value','Printr mesh tessellation'`);
  const context = w.complex([
    'GEOMETRIC_REPRESENTATION_CONTEXT(3)',
    `GLOBAL_UNCERTAINTY_ASSIGNED_CONTEXT((#${uncertainty}))`,
    `GLOBAL_UNIT_ASSIGNED_CONTEXT((#${lengthUnit},#${angleUnit},#${solidUnit}))`,
    "REPRESENTATION_CONTEXT('Context #1','3D Context')",
  ]);
  const representation = w.add('ADVANCED_BREP_SHAPE_REPRESENTATION', `'',(${[axis, ...solids].map((s) => `#${s}`).join(',')}),#${context}`);

  const application = w.add('APPLICATION_CONTEXT', `'core data for automotive mechanical design processes'`);
  w.add('APPLICATION_PROTOCOL_DEFINITION', `'international standard','automotive_design',2000,#${application}`);
  const productContext = w.add('PRODUCT_CONTEXT', `'',#${application},'mechanical'`);
  const safeName = name.replace(/'/g, "''") || 'Printr part';
  const product = w.add('PRODUCT', `'${safeName}','${safeName}','',(#${productContext})`);
  const formation = w.add('PRODUCT_DEFINITION_FORMATION', `'','',#${product}`);
  const definitionContext = w.add('PRODUCT_DEFINITION_CONTEXT', `'part definition',#${application},'design'`);
  const definition = w.add('PRODUCT_DEFINITION', `'design','',#${formation},#${definitionContext}`);
  const shape = w.add('PRODUCT_DEFINITION_SHAPE', `'','',#${definition}`);
  w.add('SHAPE_DEFINITION_REPRESENTATION', `#${shape},#${representation}`);

  return `ISO-10303-21;
HEADER;
FILE_DESCRIPTION(('Printr exported model'),'2;1');
FILE_NAME('${safeName.replace(/[^\w.-]+/g, '_')}.step','${new Date().toISOString()}',('Printr'),('Printr'),'','','');
FILE_SCHEMA(('AUTOMOTIVE_DESIGN { 1 2 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 }'));
ENDSEC;
DATA;
${w.text}
ENDSEC;
END-ISO-10303-21;
`;
}
