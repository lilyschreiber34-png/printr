// Slicing profiles: the print settings a job is made with, kept per material
// and purpose. The numbers are shown and edited here; the slicing itself
// happens on the maker's computer, where the slicer is (bridge/).
import { fromJson, getDb, jsonb, type Row } from '@/db';
import { newId } from './ids';
import { MATERIALS, MATERIAL_ORDER, isMaterialId, type MaterialId } from './materials';
import type { Check, Failure } from './orders';
import { PURPOSE_LABEL, type ProfileFields, type ProfilePurpose, type SliceProfile, type SliceSettings } from './profiles-shared';

// The shape of a profile lives where the browser can read it too (the editor on
// /admin/printers); everything that touches the database stays here.
export { PURPOSE_LABEL, type ProfileFields, type ProfilePurpose, type SliceProfile, type SliceSettings };

/** Settings for a material at a purpose. The starting point for the maker's own profiles. */
export function settingsFor(material: MaterialId, purpose: ProfilePurpose): SliceSettings {
  const base = {
    pla: { nozzle: 215, bed: 60, fan: 100, speed: 60, infill: 15 },
    petg: { nozzle: 240, bed: 80, fan: 50, speed: 50, infill: 20 },
    abs: { nozzle: 255, bed: 100, fan: 30, speed: 50, infill: 20 },
    asa: { nozzle: 260, bed: 100, fan: 30, speed: 50, infill: 20 },
    tpu: { nozzle: 225, bed: 45, fan: 0, speed: 25, infill: 15 },
    pc: { nozzle: 270, bed: 100, fan: 0, speed: 40, infill: 25 },
    pa_cf: { nozzle: 280, bed: 90, fan: 0, speed: 45, infill: 30 },
  }[material];
  const layer = purpose === 'draft' ? 0.28 : purpose === 'fine' ? 0.12 : 0.2;
  return {
    layerHeight: layer,
    firstLayerHeight: 0.2,
    infillPct: purpose === 'draft' ? Math.max(8, base.infill - 5) : purpose === 'fine' ? base.infill + 10 : base.infill,
    walls: purpose === 'fine' ? 4 : 3,
    topLayers: purpose === 'fine' ? 6 : 4,
    bottomLayers: purpose === 'fine' ? 5 : 3,
    nozzleTempC: base.nozzle,
    bedTempC: base.bed,
    fanPct: base.fan,
    speedMmS: purpose === 'fine' ? Math.round(base.speed * 0.6) : purpose === 'draft' ? Math.round(base.speed * 1.5) : base.speed,
    travelSpeedMmS: 150,
    retractionMm: material === 'tpu' ? 1.5 : material === 'pla' ? 1 : 3,
    supports: false,
    brim: false,
  };
}

function mapProfile(row: Row): SliceProfile {
  return {
    id: String(row.id),
    name: String(row.name),
    material: row.material as MaterialId,
    purpose: row.purpose as ProfilePurpose,
    settings: fromJson<SliceSettings>(row.settings, settingsFor('pla', 'standard')),
    profileFile: (row.profile_file as string | null) ?? null,
    isDefault: row.is_default === true,
    notes: (row.notes as string | null) ?? null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

/** The profiles that come with the shop, written once, the first time they are needed. */
export async function ensureProfiles(): Promise<void> {
  const db = await getDb();
  const { rows } = await db.query<{ n: number }>('select count(*)::int as n from profiles');
  if ((rows[0]?.n ?? 0) > 0) return;
  for (const material of MATERIAL_ORDER) {
    const purposes: ProfilePurpose[] = material === 'pla' || material === 'petg' ? ['draft', 'standard', 'fine'] : ['standard'];
    for (const purpose of purposes) {
      const label = `${MATERIALS[material].label} · ${PURPOSE_LABEL[purpose].toLowerCase()}`;
      await db.query(
        `insert into profiles (id, name, material, purpose, settings, is_default) values ($1, $2, $3, $4, $5::jsonb, $6)
         on conflict do nothing`,
        [newId(), label, material, purpose, jsonb(settingsFor(material, purpose)), purpose === 'standard'],
      );
    }
  }
}

export async function listProfiles(): Promise<SliceProfile[]> {
  await ensureProfiles();
  const db = await getDb();
  const order = MATERIAL_ORDER.map((m) => `'${m}'`).join(', ');
  const { rows } = await db.query(`select * from profiles order by array_position(array[${order}]::text[], material), (purpose = 'draft'), (purpose = 'standard') desc, name, created_at`);
  return rows.map(mapProfile);
}

export async function profileById(id: string): Promise<SliceProfile | null> {
  await ensureProfiles();
  const db = await getDb();
  const { rows } = await db.query('select * from profiles where id = $1', [id]);
  return rows[0] ? mapProfile(rows[0]) : null;
}

/** The profile to offer first for a material. */
export function defaultProfile(profiles: SliceProfile[], material: MaterialId | null): SliceProfile | null {
  if (material) {
    const ofMaterial = profiles.filter((p) => p.material === material);
    if (ofMaterial.length) return ofMaterial.find((p) => p.isDefault) ?? ofMaterial.find((p) => p.purpose === 'standard') ?? ofMaterial[0]!;
  }
  return profiles.find((p) => p.isDefault) ?? profiles[0] ?? null;
}

/** What the maker typed for a profile, checked field by field. Missing fields keep what was there. */
export function cleanProfile(input: Record<string, unknown>, before?: SliceProfile | null): Check<ProfileFields> {
  const fail = (error: string, field?: string): Failure => ({ ok: false, error, field });
  const fallback = before ?? { name: '', material: 'pla' as MaterialId, purpose: 'standard' as ProfilePurpose, settings: settingsFor('pla', 'standard'), profileFile: null, notes: null, isDefault: false };
  const name = typeof input.name === 'string' ? input.name.trim().slice(0, 60) : fallback.name;
  if (!name) return fail('Give the profile a name.', 'name');
  const material = isMaterialId(input.material) ? input.material : fallback.material;
  const purpose = input.purpose === 'draft' || input.purpose === 'standard' || input.purpose === 'fine' ? input.purpose : fallback.purpose;
  const raw = (input.settings && typeof input.settings === 'object' ? input.settings : {}) as Record<string, unknown>;
  const num = (key: Exclude<keyof SliceSettings, 'supports' | 'brim'>, min: number, max: number): number | null => {
    if (raw[key] === undefined) return fallback.settings[key];
    const n = typeof raw[key] === 'number' || typeof raw[key] === 'string' ? Number(raw[key]) : Number.NaN;
    return Number.isFinite(n) && n >= min && n <= max ? n : null;
  };
  // The settings with numbers in them, and what each may be.
  const range: [Exclude<keyof SliceSettings, 'supports' | 'brim'>, number, number][] = [
    ['layerHeight', 0.05, 0.6],
    ['firstLayerHeight', 0.1, 0.5],
    ['infillPct', 0, 100],
    ['walls', 1, 12],
    ['topLayers', 0, 12],
    ['bottomLayers', 0, 12],
    ['nozzleTempC', 150, 340],
    ['bedTempC', 0, 130],
    ['fanPct', 0, 100],
    ['speedMmS', 5, 400],
    ['travelSpeedMmS', 20, 600],
    ['retractionMm', 0, 15],
  ];
  const settings: SliceSettings = { ...fallback.settings };
  for (const [key, min, max] of range) {
    const value = num(key, min, max);
    if (value === null) return fail(`Enter ${key.replace(/([A-Z])/g, ' $1').toLowerCase()} between ${min} and ${max}.`, key);
    settings[key] = value;
  }
  settings.supports = typeof raw.supports === 'boolean' ? raw.supports : fallback.settings.supports;
  settings.brim = typeof raw.brim === 'boolean' ? raw.brim : fallback.settings.brim;
  const profileFile = typeof input.profileFile === 'string' ? input.profileFile.trim().slice(0, 300) || null : fallback.profileFile;
  return {
    ok: true,
    value: {
      name,
      material,
      purpose,
      settings,
      profileFile,
      notes: typeof input.notes === 'string' ? input.notes.trim().slice(0, 1000) || null : fallback.notes,
      isDefault: typeof input.isDefault === 'boolean' ? input.isDefault : fallback.isDefault,
    },
  };
}

/** Adds a profile, or changes one. Making it the default takes that from the others of its material. */
export async function saveProfile(input: ProfileFields, id?: string | null): Promise<SliceProfile | null> {
  await ensureProfiles();
  const db = await getDb();
  const saved = id ?? newId();
  await db.tx(async (tx) => {
    await tx.query(
      `insert into profiles (id, name, material, purpose, settings, profile_file, notes, is_default, updated_at)
       values ($1, $2, $3, $4, $5::jsonb, $6, $7, $8, now())
       on conflict (id) do update set name = excluded.name, material = excluded.material, purpose = excluded.purpose, settings = excluded.settings,
         profile_file = excluded.profile_file, notes = excluded.notes, is_default = excluded.is_default, updated_at = now()`,
      [saved, input.name, input.material, input.purpose, jsonb(input.settings), input.profileFile, input.notes, input.isDefault],
    );
    if (input.isDefault) await tx.query('update profiles set is_default = false where material = $1 and is_default and id <> $2', [input.material, saved]);
  });
  return profileById(saved);
}

/** Removes a profile. Jobs that used it keep their own copy of the settings. */
export async function deleteProfile(id: string): Promise<void> {
  const db = await getDb();
  await db.query('delete from profiles where id = $1', [id]);
}
