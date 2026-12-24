'use client';

/* eslint-disable @next/next/no-img-element -- the pictures come from this app's own file route, which already sizes them and checks who is asking */
// A timelapse of a print: the pictures the camera kept while it ran, shown one
// after the other. A slider and buttons work it, so it needs no exact timing.
import { Pause, Play } from 'lucide-react';
import { useEffect, useState } from 'react';

const STEP_MS = 450;

export function Timelapse({ frames, title = 'Timelapse of the print', className = '' }: { frames: string[]; title?: string; className?: string }) {
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    if (!playing || frames.length < 2) return;
    const timer = setInterval(() => setIndex((at) => (at + 1) % frames.length), STEP_MS);
    return () => clearInterval(timer);
  }, [playing, frames.length]);

  if (frames.length === 0) return null;
  // The next few pictures are fetched ahead, so the show does not stutter.
  const ahead = [1, 2, 3].map((step) => frames[(index + step) % frames.length]);

  return (
    <figure className={className}>
      <div className="bed relative aspect-[4/3] overflow-hidden rounded-2xl border border-line">
        <img key={frames[index]} src={frames[index]} alt={`${title}: picture ${index + 1} of ${frames.length}`} className="absolute inset-0 h-full w-full object-cover" />
        {ahead.map((src, at) => (
          <img key={`${index}-${at}`} src={src} alt="" aria-hidden="true" className="absolute h-px w-px opacity-0" />
        ))}
      </div>
      <figcaption className="mt-2 flex items-center gap-3">
        <button type="button" onClick={() => setPlaying((on) => !on)} className="tap icon-btn shrink-0 bg-surface-2" aria-label={playing ? 'Pause the timelapse' : 'Play the timelapse'}>
          {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
        </button>
        <input
          type="range"
          min={0}
          max={Math.max(0, frames.length - 1)}
          value={index}
          onChange={(event) => {
            setPlaying(false);
            setIndex(Number(event.target.value));
          }}
          aria-label="Which picture of the timelapse is showing"
          className="min-w-0 flex-1 accent-brand"
        />
        <span className="tabular shrink-0 text-xs font-bold text-muted">
          {index + 1} / {frames.length}
        </span>
      </figcaption>
    </figure>
  );
}
