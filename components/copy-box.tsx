'use client';

// A command to copy, in one tap. For the one place a person has to carry words
// from the screen into a terminal: the bridge settings.
import { Check, Copy } from 'lucide-react';
import { useState } from 'react';

export function CopyBox({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // A browser that will not let the page write to the clipboard: the words can still be selected by hand.
    }
  };
  return (
    // The button sits in a bar of its own above the words, which wrap rather than scroll sideways:
    // laid over the text, it hid the end of a long command.
    <div className="overflow-hidden rounded-xl bg-carbon">
      <div className="flex justify-end border-b border-paper/10 px-2 py-1.5">
        <button type="button" onClick={copy} className="tap inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-bold text-paper hover:bg-paper/10" aria-label={copied ? 'Copied' : label}>
          {copied ? <Check className="h-4 w-4 text-ok" /> : <Copy className="h-4 w-4" />}
          {copied ? 'Copied' : label}
        </button>
      </div>
      <pre className="whitespace-pre-wrap break-words p-4 font-mono text-xs leading-relaxed text-paper sm:text-sm">{text}</pre>
    </div>
  );
}
