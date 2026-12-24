'use client';

// A model the person can turn and zoom. The page draws a picture of the same
// model underneath until the 3D view is up (or for good, on a device that
// cannot draw in 3D), so there is never an empty box.
import { RotateCcw } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { Viewer } from './viewer-scene';

export interface MeshData {
  positions: ArrayLike<number>;
  indices: ArrayLike<number>;
}

interface Props {
  /** A model built in the browser, from its corners and triangles. */
  mesh?: MeshData | null;
  /** Or one to fetch from the app, in the viewer format (lib/designs.ts packMesh). */
  url?: string | null;
  color?: string;
  className?: string;
  /** True to turn slowly until the person touches it. */
  spin?: boolean;
  label?: string;
  /** Told once a model is on screen, so the picture underneath can be taken away. */
  onShown?: () => void;
  /** How high the eye starts, in degrees above the bed. The usual low view unless the model reads better from above. */
  elevation?: number;
}

/** Reads the viewer format: 12 bytes of header, then corners, then triangles. */
function unpack(buffer: ArrayBuffer): MeshData | null {
  if (buffer.byteLength < 12) return null;
  const view = new DataView(buffer);
  if (view.getUint32(0, true) !== 0x50524d31) return null;
  const corners = view.getUint32(4, true);
  const triangles = view.getUint32(8, true);
  if (12 + corners * 12 + triangles * 12 !== buffer.byteLength) return null;
  return {
    positions: new Float32Array(buffer, 12, corners * 3),
    indices: new Uint32Array(buffer, 12 + corners * 12, triangles * 3),
  };
}

export function ModelViewer({ mesh, url, color = '#ff7a45', className = '', spin = true, label = '3D model', onShown, elevation }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const viewer = useRef<Viewer | null>(null);
  const shown = useRef(onShown);
  // What should be showing right now. The view may still be loading when it changes, so it is kept here.
  const wanted = useRef<{ mesh: MeshData | null; color: string; shown: boolean }>({ mesh: null, color, shown: false });
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);

  // The newest callback and colour, for when the view is up. They are kept after each draw, never during one.
  useEffect(() => {
    shown.current = onShown;
  });
  useEffect(() => {
    wanted.current.color = color;
  }, [color]);

  const show = (data: MeshData) => {
    // Remembered too: if the view is still starting, this is what it shows once it is up.
    wanted.current.mesh = data;
    viewer.current?.setGeometry(data.positions, data.indices);
    if (!wanted.current.shown) {
      wanted.current.shown = true;
      shown.current?.();
    }
  };

  useEffect(() => {
    const element = host.current;
    if (!element) return;
    let disposed = false;
    let made: Viewer | null = null;
    import('./viewer-scene')
      .then(({ createViewer }) => {
        if (disposed) return;
        made = createViewer(element, {
          color: wanted.current.color,
          spin,
          elevation,
          onTurn: () => setReady(true),
        });
        if (!made) {
          setFailed(true);
          return;
        }
        viewer.current = made;
        if (wanted.current.mesh) {
          show(wanted.current.mesh);
          setReady(true);
        }
      })
      .catch(() => setFailed(true));
    return () => {
      disposed = true;
      viewer.current = null;
      made?.dispose();
    };
    // The view is made once for this element; what it shows is handled below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A model built in the browser: shown as soon as it changes.
  useEffect(() => {
    if (mesh) show(mesh);
  }, [mesh]);

  // A model fetched from the app.
  useEffect(() => {
    if (!url) return;
    let cancelled = false;
    fetch(url, { credentials: 'same-origin', cache: 'force-cache' })
      .then((response) => (response.ok ? response.arrayBuffer() : Promise.reject(new Error('not found'))))
      .then((buffer) => {
        if (cancelled) return;
        const data = unpack(buffer);
        if (!data) {
          setFailed(true);
          return;
        }
        show(data);
        setReady(true);
      })
      .catch(() => setFailed(true));
    return () => {
      cancelled = true;
    };
  }, [url]);

  useEffect(() => {
    viewer.current?.setColor(color);
  }, [color]);

  // A new shape can read better from another height.
  useEffect(() => {
    viewer.current?.setElevation(elevation);
  }, [elevation]);

  return (
    <div className={`relative h-full w-full ${className}`}>
      <div
        ref={host}
        className={`touch-pan-y absolute inset-0 ${failed ? 'hidden' : ''}`}
        role="img"
        aria-label={failed ? undefined : `${label}. Drag to turn it, pinch or scroll to zoom.`}
      />
      {ready && !failed && (
        <>
          <button
            type="button"
            onClick={() => viewer.current?.reset()}
            className="icon-btn absolute right-2 top-2 z-10 bg-surface/85"
            aria-label="Turn the model back to the start"
            title="Back to the start"
          >
            <RotateCcw className="h-5 w-5" />
          </button>
          <p className="pointer-events-none absolute inset-x-0 bottom-2 z-10 text-center text-xs font-semibold text-ink-soft" aria-hidden="true">
            Drag to turn · pinch or scroll to zoom
          </p>
        </>
      )}
    </div>
  );
}
