'use client';

// The outline of the part taken from one of its photos, drawn over the photo
// so it can be judged at a glance, with a way to take more or less of the
// picture as the part. What it finds becomes the draft the maker starts from.
//
// It works on a copy of the photo, in the browser. Nothing is sent anywhere
// until the request is.
import { ScanLine } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { outlineText, tracePhoto, type Trace } from '@/lib/trace';

/** The copy of the photo the outline is found on: large enough that a screw hole keeps its shape, small enough to be quick. */
const LONGEST_SIDE = 1000;
/** Asked for this way, a canvas keeps its pixels where they can be read back quickly. */
const READ_OFTEN: CanvasRenderingContext2DSettings = { willReadFrequently: true };

export interface Photo {
  key: string;
  name: string;
  /** The small copy shown in the list of photos. */
  url: string;
  /** A larger copy to find the outline on, when there is one. */
  source?: string;
  /** What the buyer said the photo shows. */
  angle?: string;
}

interface Copy {
  url: string;
  width: number;
  height: number;
  /** The copy as the browser can show it. */
  shown: string;
  pixels: Uint8ClampedArray;
}

/** A loaded photo, brought down to working size and read as pixels. */
function readSmall(image: HTMLImageElement, url: string): Copy {
  const by = Math.min(1, LONGEST_SIDE / Math.max(image.naturalWidth, image.naturalHeight));
  const width = Math.max(1, Math.round(image.naturalWidth * by));
  const height = Math.max(1, Math.round(image.naturalHeight * by));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', READ_OFTEN);
  if (!context) throw new Error('This browser cannot read pictures.');
  context.drawImage(image, 0, 0, width, height);
  const pixels = context.getImageData(0, 0, width, height).data;
  return { url, width, height, shown: canvas.toDataURL('image/jpeg', 0.9), pixels };
}

/** The photo at working size. Fails when it cannot be loaded or read. */
function smallCopy(url: string): Promise<Copy> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => {
      try {
        resolve(readSmall(image, url));
      } catch (caught) {
        reject(caught instanceof Error ? caught : new Error('The photo could not be read.'));
      }
    };
    image.onerror = () => reject(new Error('The photo could not be read.'));
    image.src = url;
  });
}

/** The loops as a line to draw over the copy they were found on. */
const pathOf = (loop: [number, number][]): string => loop.map(([x, y], at) => `${at ? 'L' : 'M'}${x} ${y}`).join(' ') + ' Z';

export function TraceFromPhoto({ photos, onOutline }: { photos: Photo[]; onOutline: (outline: string | null) => void }) {
  // A fixed id rather than React's: this form is the only one of its kind on the page, and React's numbering of a sole-child component has been seen to differ between the server and the browser.
  const id = 'trace';
  // Which photo, by its address; the one from above until another is chosen, as that is the one that can be traced.
  const [picked, setPicked] = useState<string | null>(null);
  // Above 1, more of the picture is taken as the part; below 1, less.
  const [more, setMore] = useState(1);
  const [copies, setCopies] = useState<Copy[]>([]);
  // The photos that could not be read.
  const [failed, setFailed] = useState<string[]>([]);
  const fromAbove = photos.find((p) => p.angle === 'From above')?.url;
  const photo = photos.find((p) => p.url === picked) ?? photos.find((p) => p.url === fromAbove) ?? photos[0] ?? null;
  const url = photo?.url ?? null;
  const source = photo?.source ?? url;

  // Each photo is read once, when it is first chosen.
  useEffect(() => {
    if (!source || copies.some((c) => c.url === source)) return;
    let current = true;
    void smallCopy(source)
      .then((made) => {
        if (current) setCopies((have) => [...have.filter((c) => c.url !== source), made]);
      })
      .catch(() => {
        if (current) setFailed((have) => [...have, source]);
      });
    return () => {
      current = false;
    };
  }, [source, copies]);

  const copy = copies.find((c) => c.url === source) ?? null;
  // The outline follows from the photo and the setting, like anything else worked out from state.
  const found = useMemo(() => (copy ? tracePhoto(copy.width, copy.height, copy.pixels, more) : null), [copy, more]);
  const trace: Trace | null = found?.trace ?? null;
  const text = trace ? outlineText(trace.loops) : null;
  const unreadable = !!source && failed.includes(source);

  // What was found is passed up, as it changes.
  useEffect(() => {
    onOutline(text);
  }, [text, onOutline]);

  if (photos.length === 0) {
    return (
      <p className="rounded-xl bg-surface-2 px-4 py-5 text-sm leading-relaxed text-ink-soft">
        <ScanLine className="mr-1 inline h-4 w-4 text-brand" aria-hidden="true" />
        Add a photo of the part first (step 3), then its outline can be taken from it here.
      </p>
    );
  }

  const loops = trace?.loops ?? [];

  return (
    <div className="space-y-4">
      {photos.length > 1 && (
        <div role="group" aria-label="Which photo to take the outline from" className="flex flex-wrap gap-2">
          {photos.map((one) => (
            <button
              key={one.key}
              type="button"
              onClick={() => setPicked(one.url)}
              aria-pressed={one.url === url}
              aria-label={`Take the outline from ${one.name}`}
              title={one.angle ? `${one.name}: ${one.angle}` : one.name}
              className={`h-16 w-16 cursor-pointer overflow-hidden rounded-xl border-2 transition ${one.url === url ? 'border-brand' : 'border-line-strong hover:border-ink-soft'}`}
            >
              {/* eslint-disable-next-line @next/next/no-img-element -- the photo is already on this device or this shop's own file */}
              <img src={one.url} alt="" className="h-full w-full object-cover" />
            </button>
          ))}
        </div>
      )}

      <div className="overflow-hidden rounded-2xl border border-line bg-carbon">
        {copy ? (
          <div className="relative">
            {/* eslint-disable-next-line @next/next/no-img-element -- a copy of the photo, drawn by this page */}
            <img src={copy.shown} alt="The photo with the outline of the part drawn on it" className="block w-full" width={copy.width} height={copy.height} />
            <svg viewBox={`0 0 ${copy.width} ${copy.height}`} preserveAspectRatio="none" className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden="true">
              {loops.map((loop, at) => (
                <g key={at}>
                  {/* A pale edge under the line, so it shows on a dark part and a light one alike. */}
                  <path d={pathOf(loop)} fill="none" stroke="rgb(255 255 255 / 0.85)" strokeWidth={(at === 0 ? 4.4 : 3.6) * (copy.width / 420)} strokeLinejoin="round" />
                  <path d={pathOf(loop)} fill={at === 0 ? 'var(--color-brand)' : 'none'} fillOpacity={0.18} stroke={at === 0 ? 'var(--color-brand)' : 'var(--color-warn)'} strokeWidth={(at === 0 ? 2.2 : 1.6) * (copy.width / 420)} strokeDasharray={at === 0 ? undefined : '5 4'} strokeLinejoin="round" />
                </g>
              ))}
            </svg>
          </div>
        ) : (
          <p className="px-6 py-12 text-center text-sm leading-relaxed text-paper/80">{unreadable ? 'This photo could not be read. Try another one.' : 'Reading the photo…'}</p>
        )}
      </div>

      <div className="space-y-1.5">
        <label htmlFor={`${id}-more`} className="block text-sm font-bold text-ink">
          How much of the picture counts as the part
        </label>
        <div className="flex items-center gap-3">
          <span className="text-xs font-bold text-muted">Less</span>
          <input id={`${id}-more`} type="range" className="min-w-0 flex-1 accent-brand" min={0.5} max={1.8} step={0.05} value={more} onChange={(event) => setMore(Number(event.target.value))} />
          <span className="text-xs font-bold text-muted">More</span>
        </div>
      </div>

      {copy && (
        <p className="text-sm leading-relaxed text-ink-soft" role="status">
          {trace ? (
            <>
              <span className="font-extrabold text-ink">This line is what will be made. </span>
              {loops.length > 1 ? `${loops.length - 1} hole${loops.length === 2 ? '' : 's'} found. ` : ''}
              Give its real width below and the rest follows. It is a first draft: the maker checks it against the measurements and fixes it.
            </>
          ) : found?.offEdge ? (
            <>
              <span className="font-extrabold text-ink">The part runs off the edge of this photo, so where it ends cannot be seen. </span>
              Take one from directly above, with a little of the surface showing all round the part, and say it shows the part from above. The request can still be sent: the maker
              models it from the photos and measurements.
            </>
          ) : (
            <>
              <span className="font-extrabold text-ink">The outline could not be found in this photo. </span>
              It helps to lay the part on a plain surface that contrasts with it, to fill the frame with it, and to shoot from directly above. The request can still be sent: the maker
              models it from the photos and measurements.
            </>
          )}
        </p>
      )}
    </div>
  );
}
