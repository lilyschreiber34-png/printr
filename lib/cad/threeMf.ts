// 3MF: a zip holding one XML description of the model, with the material and
// colour attached so a slicer shows the part the way the buyer chose it.
import { strToU8, zipSync } from 'fflate';
import type { Mesh } from './mesh';

export interface Model3mfOptions {
  name: string;
  /** Material name shown in the slicer, e.g. "PLA". */
  material?: string;
  /** Colour as #rrggbb. */
  color?: string;
}

function escapeXml(value: string): string {
  return value.replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[c] as string);
}

const CONTENT_TYPES = `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml" />
  <Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml" />
</Types>
`;

const RELS = `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel" />
</Relationships>
`;

function modelXml(mesh: Mesh, options: Model3mfOptions): string {
  const p = mesh.positions;
  // 3MF keeps coordinates positive: move the part so its lowest corner is at the origin.
  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  for (let i = 0; i < p.length; i += 3) {
    minX = Math.min(minX, p[i]);
    minY = Math.min(minY, p[i + 1]);
    minZ = Math.min(minZ, p[i + 2]);
  }
  minX = Number.isFinite(minX) ? minX : 0;
  minY = Number.isFinite(minY) ? minY : 0;
  minZ = Number.isFinite(minZ) ? minZ : 0;
  const f = (v: number) => (Math.round(v * 10000) / 10000).toString();
  const vertices: string[] = [];
  for (let i = 0; i < p.length; i += 3) {
    vertices.push(`        <vertex x="${f(p[i] - minX)}" y="${f(p[i + 1] - minY)}" z="${f(p[i + 2] - minZ)}" />`);
  }
  const triangles: string[] = [];
  for (let i = 0; i < mesh.indices.length; i += 3) {
    triangles.push(`        <triangle v1="${mesh.indices[i]}" v2="${mesh.indices[i + 1]}" v3="${mesh.indices[i + 2]}" />`);
  }
  const material = options.material ?? 'PLA';
  const color = /^#[0-9a-fA-F]{6}$/.test(options.color ?? '') ? options.color! : '#FF7A45';
  return `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:m="http://schemas.microsoft.com/3dmanufacturing/material/2015/02">
  <metadata name="Title">${escapeXml(options.name)}</metadata>
  <metadata name="Application">Printr</metadata>
  <metadata name="ModificationDate">${new Date().toISOString()}</metadata>
  <resources>
    <basematerials id="1">
      <base name="${escapeXml(material)}" displaycolor="${color.toUpperCase()}" />
    </basematerials>
    <object id="2" type="model" name="${escapeXml(options.name)}" pid="1" pindex="0">
      <mesh>
        <vertices>
${vertices.join('\n')}
        </vertices>
        <triangles>
${triangles.join('\n')}
        </triangles>
      </mesh>
    </object>
  </resources>
  <build>
    <item objectid="2" partnumber="1" />
  </build>
</model>
`;
}

/** A 3MF file holding one object. */
export function to3mf(mesh: Mesh, options: Model3mfOptions): Uint8Array {
  return zipSync(
    {
      '[Content_Types].xml': strToU8(CONTENT_TYPES),
      '_rels/.rels': strToU8(RELS),
      '3D/3dmodel.model': strToU8(modelXml(mesh, options)),
    },
    { level: 6 },
  );
}
