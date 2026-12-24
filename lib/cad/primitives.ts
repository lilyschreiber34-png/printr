// Solids every model is assembled from. All of them come out as one closed
// surface with the triangles facing outward, sitting so that z = 0 is the
// print bed unless a base height is given.
import { Builder, circle, ensureOutward, flatten, mergeMeshes, rect, sitOnBed, toIndexed, weld, type Mesh, type Pt } from './mesh';

/**
 * A flat shape given height: an outline with optional holes, from z0 to z0 + height.
 */
export function extrude(outline: Pt[], holes: Pt[][], height: number, z0 = 0): Mesh {
  const b = new Builder();
  const shape = flatten(outline, holes);
  toIndexed(shape.triangles, z0 + height, false, b);
  toIndexed(shape.triangles, z0, true, b);
  for (const loop of shape.loops) {
    for (let i = 0; i < loop.length; i++) {
      const a = loop[i];
      const c = loop[(i + 1) % loop.length];
      b.quadPts([a[0], a[1], z0], [c[0], c[1], z0], [c[0], c[1], z0 + height], [a[0], a[1], z0 + height]);
    }
  }
  return weld(b.mesh());
}

/**
 * A profile drawn in the plane of the axis and turned around the z axis, like
 * a lathe. The profile runs counter-clockwise in that plane (outward along the
 * bottom, up the outside, back along the top), with r the distance from the
 * axis. Points on the axis (r = 0) close the solid there.
 */
export function lathe(profile: [r: number, z: number][], segments = 64): Mesh {
  const b = new Builder();
  const axisVertex = (z: number) => b.vertex(0, 0, z);
  const ringIndices = (r: number, z: number) => {
    const out: number[] = [];
    for (let s = 0; s < segments; s++) {
      const a = (s / segments) * Math.PI * 2;
      out.push(b.vertex(Math.cos(a) * r, Math.sin(a) * r, z));
    }
    return out;
  };
  for (let i = 0; i < profile.length - 1; i++) {
    const [r0, z0] = profile[i];
    const [r1, z1] = profile[i + 1];
    if (r0 < 1e-9 && r1 < 1e-9) continue;
    const ring0 = r0 < 1e-9 ? null : ringIndices(r0, z0);
    const ring1 = r1 < 1e-9 ? null : ringIndices(r1, z1);
    // -1 for a ring that exists: the axis vertex is only used when the ring does not.
    const axis0 = ring0 ? -1 : axisVertex(z0);
    const axis1 = ring1 ? -1 : axisVertex(z1);
    for (let s = 0; s < segments; s++) {
      const s1 = (s + 1) % segments;
      if (!ring0) b.tri(axis0, ring1![s1], ring1![s]);
      else if (!ring1) b.tri(ring0[s], ring0[s1], axis1);
      else {
        b.tri(ring0[s], ring1[s1], ring1[s]);
        b.tri(ring0[s], ring0[s1], ring1[s1]);
      }
    }
  }
  return weld(b.mesh());
}

/** A box of length (x), width (y) and height (z). */
export function box(length: number, width: number, height: number, z0 = 0): Mesh {
  return extrude(rect(-length / 2, -width / 2, length, width), [], height, z0);
}

/** A solid cylinder of a given diameter. */
export function cylinder(diameter: number, height: number, z0 = 0, segments = 64): Mesh {
  return extrude(circle(0, 0, diameter / 2, segments), [], height, z0);
}

/** A tube: a cylinder with a hole through the middle. */
export function tube(outerDiameter: number, innerDiameter: number, height: number, z0 = 0, segments = 64): Mesh {
  if (innerDiameter <= 0) return cylinder(outerDiameter, height, z0, segments);
  return extrude(circle(0, 0, outerDiameter / 2, segments), [circle(0, 0, innerDiameter / 2, segments)], height, z0);
}

/** A sphere centred on the origin. */
export function sphere(diameter: number, rings = 32, segments = 64): Mesh {
  const r = diameter / 2;
  const profile: [number, number][] = [];
  for (let i = 0; i <= rings; i++) {
    const phi = -Math.PI / 2 + (i / rings) * Math.PI;
    profile.push([Math.max(0, Math.cos(phi)) * r, Math.sin(phi) * r]);
  }
  return lathe(profile, segments);
}

/** A cone standing on its base at z0. */
export function cone(diameter: number, height: number, z0 = 0, segments = 64): Mesh {
  return translateSolid(
    lathe(
      [
        [0, 0],
        [diameter / 2, 0],
        [0, height],
      ],
      segments,
    ),
    0,
    0,
    z0,
  );
}

/** A doughnut lying flat, centred on the origin. */
export function torus(ringDiameter: number, thickness: number, segments = 64): Mesh {
  const R = ringDiameter / 2;
  const r = thickness / 2;
  const profile: [number, number][] = [];
  const steps = 32;
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    profile.push([R + Math.cos(a) * r, Math.sin(a) * r]);
  }
  return lathe(profile, segments);
}

/**
 * A hollow vessel built as one closed surface: a floor, walls of a real
 * thickness, and an open top. `outer` lists the outline at one or more heights
 * (bottom first), `inner` the cavity at the same number of points, starting at
 * the floor. Every loop runs counter-clockwise seen from above and they all
 * have the same number of points, which is what lets the walls be stitched
 * to the floor and the rim without a seam.
 */
export function vessel(outer: { z: number; points: Pt[] }[], inner: { z: number; points: Pt[] }[]): Mesh {
  const b = new Builder();
  // Underside (facing down) and the floor of the cavity (facing up).
  toIndexed(flatten(outer[0].points).triangles, outer[0].z, true, b);
  toIndexed(flatten(inner[0].points).triangles, inner[0].z, false, b);
  const at = (level: { z: number; points: Pt[] }) => level.points.map((p) => b.vertex(p[0], p[1], level.z));
  const o = outer.map(at);
  const i = inner.map(at);
  const n = o[0].length;
  for (let level = 0; level < o.length - 1; level++) {
    const low = o[level];
    const high = o[level + 1];
    for (let k = 0; k < n; k++) {
      const s = (k + 1) % n;
      b.quad(low[k], low[s], high[s], high[k]);
    }
  }
  for (let level = 0; level < i.length - 1; level++) {
    const low = i[level];
    const high = i[level + 1];
    for (let k = 0; k < n; k++) {
      const s = (k + 1) % n;
      b.quad(high[k], high[s], low[s], low[k]);
    }
  }
  const top = o[o.length - 1];
  const rim = i[i.length - 1];
  for (let k = 0; k < n; k++) {
    const s = (k + 1) % n;
    b.quad(top[k], top[s], rim[s], rim[k]);
  }
  return weld(b.mesh());
}

/**
 * A hollow box or round pot with a floor and walls of a given thickness.
 */
export function cup(
  shape: { kind: 'rect'; length: number; width: number } | { kind: 'circle'; diameter: number },
  height: number,
  wall: number,
  floor: number,
  segments = 64,
): Mesh {
  const outer: Pt[] = shape.kind === 'rect' ? rect(-shape.length / 2, -shape.width / 2, shape.length, shape.width) : circle(0, 0, shape.diameter / 2, segments);
  const inner: Pt[] =
    shape.kind === 'rect'
      ? rect(-shape.length / 2 + wall, -shape.width / 2 + wall, shape.length - 2 * wall, shape.width - 2 * wall)
      : circle(0, 0, shape.diameter / 2 - wall, segments);
  return vessel([{ z: 0, points: outer }, { z: height, points: outer }], [{ z: floor, points: inner }, { z: height, points: inner }]);
}

/** Moves a solid up (or along) without touching its triangles. */
export function translateSolid(mesh: Mesh, dx: number, dy: number, dz: number): Mesh {
  const positions = new Float32Array(mesh.positions.length);
  for (let i = 0; i < positions.length; i += 3) {
    positions[i] = mesh.positions[i] + dx;
    positions[i + 1] = mesh.positions[i + 1] + dy;
    positions[i + 2] = mesh.positions[i + 2] + dz;
  }
  return { positions, indices: mesh.indices };
}

export { ensureOutward, mergeMeshes, sitOnBed };
