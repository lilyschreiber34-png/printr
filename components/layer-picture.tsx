// A model shown as a picture of its layers (see lib/render/iso.ts).
// Drawn on the server, so it costs the phone nothing.
import type { ReactNode } from 'react';
import type { Mesh } from '@/lib/cad/mesh';
import { layerStackSvg, type IsoOptions } from '@/lib/render/iso';

export function LayerPicture({
  mesh,
  color,
  className = '',
  label,
  options,
  children,
}: {
  mesh: Mesh;
  color?: string;
  className?: string;
  /** Read out instead of the picture. Leave it out for a picture that only decorates. */
  label?: string;
  options?: Omit<IsoOptions, 'color'>;
  /** Drawn over the picture. */
  children?: ReactNode;
}) {
  const picture = layerStackSvg(mesh, { ...options, color });
  return (
    <svg viewBox={picture.viewBox} className={className} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true} dangerouslySetInnerHTML={{ __html: picture.markup }}>
      {children}
    </svg>
  );
}
