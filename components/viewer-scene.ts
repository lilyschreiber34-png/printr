// The 3D view itself. Kept apart from the pages so that three.js is only
// loaded for a page that shows a model, and only once the page is up.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

/** What a page can ask of a view once it exists. */
export interface Viewer {
  /** Shows a model from its corners and triangles. */
  setGeometry(positions: ArrayLike<number>, indices: ArrayLike<number>): void;
  setColor(hex: string): void;
  /** Looks at the model from a new height, in degrees above the bed. Leaves out for the usual view. */
  setElevation(degrees: number | undefined): void;
  reset(): void;
  dispose(): void;
}

/** Corners beyond this angle from their face are treated as a hard edge, not a curve. */
const CREASE_COS = Math.cos((38 * Math.PI) / 180);

/**
 * Lighting normals that keep edges sharp and curves smooth: each corner of
 * each triangle takes the average of the triangles around it whose own
 * direction is close enough to count as the same surface.
 */
function creaseNormals(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  const flat = geometry.index ? geometry.toNonIndexed() : geometry;
  const position = flat.getAttribute('position') as THREE.BufferAttribute;
  const faces = position.count / 3;
  const faceNormal = new Float32Array(faces * 3);
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const u = new THREE.Vector3();
  const v = new THREE.Vector3();
  // The triangles that meet at each corner position.
  const at = new Map<string, number[]>();
  const keyOf = (i: number) => `${Math.round(position.getX(i) * 200)},${Math.round(position.getY(i) * 200)},${Math.round(position.getZ(i) * 200)}`;
  for (let f = 0; f < faces; f++) {
    const i = f * 3;
    a.fromBufferAttribute(position, i);
    b.fromBufferAttribute(position, i + 1);
    c.fromBufferAttribute(position, i + 2);
    u.subVectors(b, a);
    v.subVectors(c, a);
    u.cross(v).normalize();
    faceNormal[f * 3] = u.x;
    faceNormal[f * 3 + 1] = u.y;
    faceNormal[f * 3 + 2] = u.z;
    for (let k = 0; k < 3; k++) {
      const key = keyOf(i + k);
      const list = at.get(key);
      if (list) list.push(f);
      else at.set(key, [f]);
    }
  }
  const normals = new Float32Array(position.count * 3);
  for (let f = 0; f < faces; f++) {
    const nx = faceNormal[f * 3]!;
    const ny = faceNormal[f * 3 + 1]!;
    const nz = faceNormal[f * 3 + 2]!;
    for (let k = 0; k < 3; k++) {
      const i = f * 3 + k;
      let sx = 0;
      let sy = 0;
      let sz = 0;
      for (const g of at.get(keyOf(i)) ?? []) {
        const gx = faceNormal[g * 3]!;
        const gy = faceNormal[g * 3 + 1]!;
        const gz = faceNormal[g * 3 + 2]!;
        if (nx * gx + ny * gy + nz * gz > CREASE_COS) {
          sx += gx;
          sy += gy;
          sz += gz;
        }
      }
      const length = Math.hypot(sx, sy, sz) || 1;
      normals[i * 3] = sx / length;
      normals[i * 3 + 1] = sy / length;
      normals[i * 3 + 2] = sz / length;
    }
  }
  flat.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  return flat;
}

/** A soft dark patch for under the model, drawn once. */
function shadowTexture(): THREE.Texture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const context = canvas.getContext('2d')!;
  const gradient = context.createRadialGradient(64, 64, 4, 64, 64, 64);
  gradient.addColorStop(0, 'rgba(0, 0, 0, 0.5)');
  gradient.addColorStop(0.6, 'rgba(0, 0, 0, 0.18)');
  gradient.addColorStop(1, 'rgba(0, 0, 0, 0)');
  context.fillStyle = gradient;
  context.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(canvas);
}

/**
 * Makes a view inside `host`: a model on a bed, lit like a workshop, that the
 * person can turn and zoom. Returns null when this device cannot draw in 3D.
 */
export function createViewer(host: HTMLElement, options: { color: string; spin: boolean; onTurn?: () => void; elevation?: number }): Viewer | null {
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  } catch {
    return null;
  }
  const still = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 1, 1, 5000);
  camera.position.set(150, 110, 190);

  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.domElement.setAttribute('aria-label', '3D model. Drag to turn it.');
  renderer.domElement.setAttribute('role', 'img');
  host.appendChild(renderer.domElement);

  // Light as on a print bench: a bright sky, a warm lamp from the upper left, a cool one behind.
  scene.add(new THREE.HemisphereLight(0xffffff, 0x7c8088, 1.25));
  const lamp = new THREE.DirectionalLight(0xfff3e6, 2.3);
  lamp.position.set(-160, 260, 180);
  scene.add(lamp);
  const fill = new THREE.DirectionalLight(0xd6e6ff, 0.8);
  fill.position.set(140, 90, -220);
  scene.add(fill);

  // Models are built with z pointing up; the view is the other way round.
  const bed = new THREE.Group();
  bed.rotation.x = -Math.PI / 2;
  const material = new THREE.MeshStandardMaterial({ color: new THREE.Color(options.color), roughness: 0.38, metalness: 0.02 });
  const model = new THREE.Mesh(new THREE.BufferGeometry(), material);
  bed.add(model);
  scene.add(bed);

  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: shadowTexture(), transparent: true, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2;
  scene.add(shadow);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.09;
  controls.enablePan = false;
  // Never from underneath the bed.
  controls.maxPolarAngle = Math.PI / 2 - 0.03;
  controls.autoRotate = options.spin && !still;
  controls.autoRotateSpeed = 1.2;
  controls.addEventListener('start', () => {
    if (controls.autoRotate) options.onTurn?.();
    controls.autoRotate = false;
  });

  let home = new THREE.Vector3(150, 110, 190);
  const fit = () => {
    const width = host.clientWidth;
    const height = host.clientHeight;
    if (!width || !height) return;
    renderer.setSize(width, height);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  };

  // Looked at from a little above and to the front, the way a part lies on a bed.
  // A model that is mostly flat is looked at from higher up, where its shape shows.
  let lift = ((options.elevation ?? 24.4) * Math.PI) / 180;
  const frame = () => {
    model.geometry.computeBoundingSphere();
    const sphere = model.geometry.boundingSphere;
    if (!sphere) return;
    const centre = sphere.center.clone().applyEuler(bed.rotation);
    const radius = Math.max(sphere.radius, 1);
    controls.target.copy(centre);
    const distance = (radius / Math.sin((camera.fov * Math.PI) / 360)) * 1.15;
    camera.near = Math.max(distance / 200, 0.1);
    camera.far = distance * 40;
    controls.minDistance = radius * 1.4;
    controls.maxDistance = distance * 4;
    shadow.position.set(centre.x, 0.05, centre.z);
    shadow.scale.set(radius * 3.4, radius * 3.4, 1);
    home = centre
      .clone()
      .add(new THREE.Vector3(0.5464 * Math.cos(lift), Math.sin(lift), 0.8372 * Math.cos(lift)).multiplyScalar(distance));
    camera.position.copy(home);
    camera.updateProjectionMatrix();
    controls.update();
  };

  const observer = new ResizeObserver(fit);
  observer.observe(host);
  fit();

  renderer.setAnimationLoop(() => {
    controls.update();
    renderer.render(scene, camera);
  });

  return {
    setGeometry(positions, indices) {
      model.geometry.dispose();
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(positions instanceof Float32Array ? positions : Float32Array.from(positions), 3));
      geometry.setIndex(new THREE.BufferAttribute(indices instanceof Uint32Array ? indices : Uint32Array.from(indices), 1));
      model.geometry = creaseNormals(geometry);
      frame();
    },
    setColor(hex) {
      material.color.set(hex);
    },
    setElevation(degrees) {
      lift = ((degrees ?? 24.4) * Math.PI) / 180;
      frame();
    },
    reset() {
      controls.autoRotate = options.spin && !still;
      camera.position.copy(home);
      controls.update();
    },
    dispose() {
      renderer.setAnimationLoop(null);
      observer.disconnect();
      controls.dispose();
      model.geometry.dispose();
      material.dispose();
      shadow.geometry.dispose();
      (shadow.material as THREE.Material).dispose();
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}
