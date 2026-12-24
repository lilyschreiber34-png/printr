'use client';

// The slicing profiles: the print settings a job is made with, per material and
// purpose. The numbers are kept here; the slicing itself happens on the maker's
// computer, where the slicer is. A job keeps the settings it was approved with,
// so editing a profile never changes a print already in the queue.
import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Alert, Badge, Button, Field } from '@/components/ui';
import { ApiError, api } from '@/lib/client';
import { MATERIALS, MATERIAL_ORDER, type MaterialId } from '@/lib/materials';
import { PURPOSE_LABEL, type ProfileFields, type ProfilePurpose, type SliceProfile, type SliceSettings } from '@/lib/profiles-shared';

const NUMBERS: [keyof SliceSettings, string, string, number, number][] = [
  ['layerHeight', 'Layer height (mm)', 'The usual is 0.2. Lower is smoother and slower.', 0.05, 0.6],
  ['firstLayerHeight', 'First layer height (mm)', '', 0.1, 0.5],
  ['infillPct', 'Infill (%)', 'How solid the inside is.', 0, 100],
  ['walls', 'Walls', 'Lines round the outside. Three is everyday; four or more for a part that must be strong.', 1, 12],
  ['topLayers', 'Top layers', '', 0, 12],
  ['bottomLayers', 'Bottom layers', '', 0, 12],
  ['nozzleTempC', 'Nozzle temperature (°C)', '', 150, 340],
  ['bedTempC', 'Bed temperature (°C)', '', 0, 130],
  ['fanPct', 'Part cooling fan (%)', 'Off for some materials.', 0, 100],
  ['speedMmS', 'Print speed (mm/s)', '', 5, 400],
  ['travelSpeedMmS', 'Travel speed (mm/s)', '', 20, 600],
  ['retractionMm', 'Retraction (mm)', '', 0, 15],
];
const STEP: Partial<Record<keyof SliceSettings, string>> = { layerHeight: '0.01', firstLayerHeight: '0.01' };
/** Only reached if the shop has no profile at all yet; the form checks every number before it is sent. */
const EMPTY: SliceSettings = { layerHeight: 0.2, firstLayerHeight: 0.2, infillPct: 15, walls: 3, topLayers: 4, bottomLayers: 3, nozzleTempC: 215, bedTempC: 60, fanPct: 100, speedMmS: 60, travelSpeedMmS: 150, retractionMm: 1, supports: false, brim: false };

export function ProfileEditor({ initial }: { initial: SliceProfile[] }) {
  const [profiles, setProfiles] = useState(initial);
  const [problem, setProblem] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);

  async function run(key: string, work: () => Promise<string | void>) {
    setBusy(key);
    setProblem(null);
    setNote(null);
    try {
      const said = await work();
      if (said) setNote(said);
    } catch (caught) {
      setProblem(caught instanceof ApiError ? caught.message : caught instanceof Error ? caught.message : 'That did not work. Try again.');
    } finally {
      setBusy(null);
    }
  }

  const groups = MATERIAL_ORDER.map((material) => ({ material, list: profiles.filter((p) => p.material === material) })).filter((g) => g.list.length > 0 || g.material === 'pla');

  return (
    <section aria-labelledby="profiles-title" className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="profiles-title" className="text-2xl font-extrabold text-ink">
            Slicing profiles
          </h2>
          <p className="mt-1 max-w-3xl text-sm leading-relaxed text-ink-soft">The settings each job is printed with. A job may use a profile file on the bridge computer instead: name it on the job, or in the bridge settings.</p>
        </div>
        <Button variant="secondary" onClick={() => setOpen('new')} disabled={open !== null}>
          <Plus className="h-4 w-4" /> New profile
        </Button>
      </div>

      {problem && (
        <Alert tone="danger">
          <span className="font-bold">Not done.</span> {problem}
        </Alert>
      )}
      {note && <Alert tone="success">{note}</Alert>}

      {open === 'new' && (
        <ProfileForm
          title="A new profile"
          fields={{ name: '', material: 'pla', purpose: 'standard', settings: initial.find((p) => p.material === 'pla' && p.purpose === 'standard')?.settings ?? initial[0]?.settings ?? EMPTY, profileFile: null, notes: null, isDefault: false }}
          busy={busy === 'save'}
          onCancel={() => setOpen(null)}
          onSave={(fields) =>
            run('save', async () => {
              const made = await api<{ profile: SliceProfile }>('/api/admin/profiles', { body: fields });
              setProfiles((now) => [...now, made.profile].sort((a, b) => MATERIAL_ORDER.indexOf(a.material) - MATERIAL_ORDER.indexOf(b.material) || a.name.localeCompare(b.name)));
              setOpen(null);
              return `“${made.profile.name}” is added.`;
            })
          }
        />
      )}

      {groups.map(({ material, list }) => (
        <div key={material}>
          <h3 className="mb-2 mt-6 text-lg font-extrabold text-ink">{MATERIALS[material].label}</h3>
          <ul className="space-y-2">
            {list.map((profile) =>
              open === profile.id ? (
                <li key={profile.id}>
                  <ProfileForm
                    title={`Change “${profile.name}”`}
                    fields={{ name: profile.name, material: profile.material, purpose: profile.purpose, settings: profile.settings, profileFile: profile.profileFile, notes: profile.notes, isDefault: profile.isDefault }}
                    busy={busy === 'save'}
                    onCancel={() => setOpen(null)}
                    onSave={(fields) =>
                      run('save', async () => {
                        const saved = await api<{ profile: SliceProfile }>(`/api/admin/profiles/${profile.id}`, { body: fields, method: 'PATCH' });
                        setProfiles((now) => now.map((p) => (p.id === profile.id ? saved.profile : p)).sort((a, b) => MATERIAL_ORDER.indexOf(a.material) - MATERIAL_ORDER.indexOf(b.material) || a.name.localeCompare(b.name)));
                        setOpen(null);
                      })
                    }
                  />
                </li>
              ) : (
                <li key={profile.id} className="card space-y-3 p-4 sm:flex sm:items-center sm:gap-3">
                  {/* On a phone the buttons take a row of their own, so a long name and its settings have the whole width. */}
                  <div className="min-w-0 sm:flex-1">
                    <p className="font-extrabold text-ink">
                      {profile.name}
                      {profile.isDefault && (
                        <Badge tone="ok" className="ml-2 align-middle">
                          Usual
                        </Badge>
                      )}
                      {profile.profileFile && (
                        <Badge tone="cool" className="ml-2 align-middle">
                          Profile file
                        </Badge>
                      )}
                    </p>
                    <p className="mt-1 text-xs leading-relaxed text-muted">
                      {profile.settings.layerHeight} mm layers · {profile.settings.infillPct}% infill · {profile.settings.walls} walls · {profile.settings.nozzleTempC} / {profile.settings.bedTempC} °C · {profile.settings.speedMmS} mm/s
                      {profile.settings.supports ? ' · supports' : ''}
                      {profile.settings.brim ? ' · brim' : ''}
                      {profile.profileFile ? ` · ${profile.profileFile}` : ''}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button size="sm" variant="secondary" onClick={() => setOpen(profile.id)} disabled={busy !== null || open !== null}>
                      Change
                    </Button>
                    {removing === profile.id ? (
                      <>
                        <Button
                          size="sm"
                          variant="danger"
                          loading={busy === 'remove'}
                          onClick={() =>
                            run('remove', async () => {
                              await api(`/api/admin/profiles/${profile.id}`, { method: 'DELETE' });
                              setProfiles((now) => now.filter((p) => p.id !== profile.id));
                              setRemoving(null);
                              return `“${profile.name}” is removed.`;
                            })
                          }
                        >
                          Yes, remove it
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => setRemoving(null)}>
                          Keep it
                        </Button>
                      </>
                    ) : (
                      <Button size="sm" variant="ghost" className="text-danger" onClick={() => setRemoving(profile.id)} disabled={busy !== null || open !== null} aria-label={`Remove ${profile.name}`}>
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    )}
                  </div>
                </li>
              ),
            )}
          </ul>
        </div>
      ))}
    </section>
  );
}

// --- The form for one profile ----------------------------------------------------------------------------------

function ProfileForm({ title, fields, busy, onCancel, onSave }: { title: string; fields: ProfileFields; busy: boolean; onCancel: () => void; onSave: (fields: ProfileFields) => Promise<void> }) {
  // A fixed id rather than React's: this form is the only one of its kind on the page, and React's numbering of a sole-child component has been seen to differ between the server and the browser.
  const id = 'profile-form';
  const [name, setName] = useState(fields.name);
  const [material, setMaterial] = useState<MaterialId>(fields.material);
  const [purpose, setPurpose] = useState<ProfilePurpose>(fields.purpose);
  const [numbers, setNumbers] = useState<Record<string, string>>(() => Object.fromEntries(NUMBERS.map(([key]) => [key, String(fields.settings[key])])));
  const [supports, setSupports] = useState(fields.settings.supports);
  const [brim, setBrim] = useState(fields.settings.brim);
  const [profileFile, setProfileFile] = useState(fields.profileFile ?? '');
  const [notes, setNotes] = useState(fields.notes ?? '');
  const [isDefault, setIsDefault] = useState(fields.isDefault);

  const submit = () =>
    onSave({
      name: name.trim(),
      material,
      purpose,
      settings: { ...Object.fromEntries(NUMBERS.map(([key]) => [key, Number(numbers[key] ?? Number.NaN)])), supports, brim } as SliceSettings,
      profileFile: profileFile.trim() || null,
      notes: notes.trim() || null,
      isDefault,
    });

  return (
    <form
      className="card space-y-4 p-5"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <h3 className="text-lg font-extrabold text-ink">{title}</h3>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Name" htmlFor={`${id}-name`}>
          <input id={`${id}-name`} className="field" value={name} onChange={(event) => setName(event.target.value)} maxLength={60} required />
        </Field>
        <Field label="Material" htmlFor={`${id}-material`}>
          <select id={`${id}-material`} className="field" value={material} onChange={(event) => setMaterial(event.target.value as MaterialId)}>
            {MATERIAL_ORDER.map((m) => (
              <option key={m} value={m}>
                {MATERIALS[m].label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="What it is for" htmlFor={`${id}-purpose`}>
          <select id={`${id}-purpose`} className="field" value={purpose} onChange={(event) => setPurpose(event.target.value as ProfilePurpose)}>
            {(['draft', 'standard', 'fine'] as ProfilePurpose[]).map((p) => (
              <option key={p} value={p}>
                {PURPOSE_LABEL[p]}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <fieldset className="grid gap-x-4 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
        <legend className="mb-2 text-sm font-bold text-ink">Settings</legend>
        {NUMBERS.map(([key, label, hint, min, max]) => (
          <Field key={key} label={label} hint={hint || undefined} htmlFor={`${id}-${key}`}>
            <input id={`${id}-${key}`} className="field" inputMode="decimal" type="number" step={STEP[key] ?? 'any'} min={min} max={max} value={numbers[key]} onChange={(event) => setNumbers({ ...numbers, [key]: event.target.value })} required />
          </Field>
        ))}
      </fieldset>
      <div className="flex flex-wrap gap-6">
        <label className="flex items-center gap-2 text-sm font-bold text-ink">
          <input type="checkbox" className="h-5 w-5 accent-brand" checked={supports} onChange={(event) => setSupports(event.target.checked)} />
          Print supports
        </label>
        <label className="flex items-center gap-2 text-sm font-bold text-ink">
          <input type="checkbox" className="h-5 w-5 accent-brand" checked={brim} onChange={(event) => setBrim(event.target.checked)} />
          Print a brim
        </label>
        <label className="flex items-center gap-2 text-sm font-bold text-ink">
          <input type="checkbox" className="h-5 w-5 accent-brand" checked={isDefault} onChange={(event) => setIsDefault(event.target.checked)} />
          The one offered first for this material
        </label>
      </div>
      <Field label="Or a profile file on the bridge computer" hint="A .ini saved from PrusaSlicer or OrcaSlicer, with its full path. It is used exactly as it is; the numbers above are then only a note." htmlFor={`${id}-file`}>
        <input id={`${id}-file`} className="field font-mono text-sm" value={profileFile} onChange={(event) => setProfileFile(event.target.value)} maxLength={300} placeholder="C:/Users/you/Documents/My profiles/0.40mm standard.ini" />
      </Field>
      <Field label="Notes" hint="For yourself." htmlFor={`${id}-notes`}>
        <textarea id={`${id}-notes`} className="field" rows={2} value={notes} onChange={(event) => setNotes(event.target.value)} maxLength={1000} />
      </Field>
      <div className="flex gap-2">
        <Button type="submit" loading={busy}>
          Save
        </Button>
        <Button variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
