// Carriers the shop ships with, and where a buyer can follow a parcel.
// There is no need for a carrier account: a tracking number and the carrier's
// own public tracking page do the job.

export interface Carrier {
  id: string;
  label: string;
  /** `{n}` is replaced with the tracking number. */
  trackingUrl: string | null;
}

export const CARRIERS: Carrier[] = [
  { id: 'usps', label: 'USPS', trackingUrl: 'https://tools.usps.com/go/TrackConfirmAction?tLabels={n}' },
  { id: 'ups', label: 'UPS', trackingUrl: 'https://www.ups.com/track?tracknum={n}' },
  { id: 'fedex', label: 'FedEx', trackingUrl: 'https://www.fedex.com/fedextrack/?trknbr={n}' },
  { id: 'dhl', label: 'DHL Express', trackingUrl: 'https://www.dhl.com/us-en/home/tracking/tracking-express.html?submit=1&tracking-id={n}' },
  { id: 'canada-post', label: 'Canada Post', trackingUrl: 'https://www.canadapost-postescanada.com/track-reperage/en#/search?searchFor={n}' },
  { id: 'royal-mail', label: 'Royal Mail', trackingUrl: 'https://www.royalmail.com/track-your-item#/tracking-number/{n}' },
  { id: 'other', label: 'Another carrier', trackingUrl: null },
];

export function carrierById(id: string | null | undefined): Carrier {
  return CARRIERS.find((c) => c.id === id) ?? CARRIERS[CARRIERS.length - 1];
}

/** Only letters, digits, spaces and dashes: a tracking number cannot carry anything else. */
export function cleanTrackingNumber(value: string): string {
  return value.replace(/[^A-Za-z0-9 \-]/g, '').replace(/\s+/g, ' ').trim().slice(0, 40);
}

/** The carrier's tracking page for a number, or a link the maker pasted in. */
export function trackingLink(carrierId: string, number: string, custom: string | null): string | null {
  if (custom && /^https?:\/\/[^\s]+$/i.test(custom)) return custom;
  const template = carrierById(carrierId).trackingUrl;
  const clean = cleanTrackingNumber(number);
  if (!template || !clean) return null;
  return template.replace('{n}', encodeURIComponent(clean));
}

/** A tracking number that is obviously too short or empty. */
export function trackingProblem(number: string): string | null {
  const clean = cleanTrackingNumber(number);
  if (clean.length < 6) return 'Enter the tracking number from the carrier (at least 6 characters).';
  return null;
}
