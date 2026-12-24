'use client';

// The form fields for where a parcel goes, used at checkout and when a buyer
// pays for a custom request. Anything left empty is pointed out here; the
// server checks it all again.
import { Field } from '@/components/ui';

export interface Address {
  name: string;
  line1: string;
  line2: string;
  city: string;
  region: string;
  postalCode: string;
  country: string;
}

export const EMPTY_ADDRESS: Address = { name: '', line1: '', line2: '', city: '', region: '', postalCode: '', country: 'US' };

/** What is missing or too short, as a message for each field. Empty when the address can be sent. */
export function addressProblems(address: Address): Record<string, string> {
  const problems: Record<string, string> = {};
  if (address.name.trim().length < 2) problems.name = 'Enter the name for the parcel.';
  if (address.line1.trim().length < 4) problems.line1 = 'Enter the street address.';
  if (address.city.trim().length < 2) problems.city = 'Enter the city.';
  if (address.postalCode.trim().length < 3) problems.postalCode = 'Enter the postal or ZIP code.';
  return problems;
}

export function AddressFields({
  id,
  value,
  onChange,
  problems = {},
  countries,
}: {
  /** Tells fields apart when there is more than one form on a page. */
  id: string;
  value: Address;
  onChange: (next: Address) => void;
  problems?: Record<string, string>;
  countries: [string, string][];
}) {
  const set = (key: keyof Address) => (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => onChange({ ...value, [key]: event.target.value });
  const field = (key: keyof Address, props: React.InputHTMLAttributes<HTMLInputElement>) => (
    <input className="field" value={value[key]} onChange={set(key)} aria-invalid={problems[key] ? true : undefined} {...props} />
  );

  return (
    <div className="space-y-4">
      <Field label="Full name" htmlFor={`${id}-name`} error={problems.name}>
        {field('name', { id: `${id}-name`, autoComplete: 'name', required: true, maxLength: 80 })}
      </Field>
      <Field label="Street address" htmlFor={`${id}-line1`} error={problems.line1}>
        {field('line1', { id: `${id}-line1`, autoComplete: 'address-line1', placeholder: '14 Alder Street, Apt 3B', required: true, maxLength: 120 })}
      </Field>
      <Field label="Second line" htmlFor={`${id}-line2`} hint="Optional" error={problems.line2}>
        {field('line2', { id: `${id}-line2`, autoComplete: 'address-line2', maxLength: 120 })}
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="City" htmlFor={`${id}-city`} error={problems.city}>
          {field('city', { id: `${id}-city`, autoComplete: 'address-level2', required: true, maxLength: 80 })}
        </Field>
        <Field label="State or province" htmlFor={`${id}-region`} hint="Optional" error={problems.region}>
          {field('region', { id: `${id}-region`, autoComplete: 'address-level1', maxLength: 80 })}
        </Field>
        <Field label="ZIP / post code" htmlFor={`${id}-postal`} error={problems.postalCode}>
          {field('postalCode', { id: `${id}-postal`, autoComplete: 'postal-code', required: true, maxLength: 20 })}
        </Field>
        <Field label="Country" htmlFor={`${id}-country`} error={problems.country}>
          <select id={`${id}-country`} className="field" value={value.country} onChange={set('country')} autoComplete="country-name" aria-invalid={problems.country ? true : undefined}>
            {countries.map(([code, label]) => (
              <option key={code} value={code}>
                {label}
              </option>
            ))}
          </select>
        </Field>
      </div>
    </div>
  );
}
