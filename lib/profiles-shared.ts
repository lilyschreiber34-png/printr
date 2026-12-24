// What a slicing profile is, in one place the browser can use as well as the
// server: the settings every slicer has under one name, and what a profile is for.
import type { MaterialId } from './materials';

export type ProfilePurpose = 'draft' | 'standard' | 'fine';

export const PURPOSE_LABEL: Record<ProfilePurpose, string> = {
  draft: 'Draft',
  standard: 'Standard',
  fine: 'Fine',
};

/** The settings every slicer has, under one name. */
export interface SliceSettings {
  layerHeight: number;
  firstLayerHeight: number;
  infillPct: number;
  walls: number;
  topLayers: number;
  bottomLayers: number;
  nozzleTempC: number;
  bedTempC: number;
  fanPct: number;
  speedMmS: number;
  travelSpeedMmS: number;
  retractionMm: number;
  supports: boolean;
  brim: boolean;
}

export interface SliceProfile {
  id: string;
  name: string;
  material: MaterialId;
  purpose: ProfilePurpose;
  settings: SliceSettings;
  /** A slicer profile file on the maker's computer (.ini for PrusaSlicer or OrcaSlicer). Used as it is; the numbers above are a note. */
  profileFile: string | null;
  isDefault: boolean;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ProfileFields {
  name: string;
  material: MaterialId;
  purpose: ProfilePurpose;
  settings: SliceSettings;
  profileFile: string | null;
  notes: string | null;
  isDefault: boolean;
}
