// What the shop prints, what it will not, and how printed parts are limited.
import type { Metadata } from 'next';
import Link from 'next/link';
import { HelpLayout, Note, Part } from '@/components/help-layout';
import { RULES_TEXT, SAFETY_USES } from '@/lib/rules';

export const metadata: Metadata = { title: 'What we print' };

export default async function RulesPage() {
  return (
    <HelpLayout
      path="/rules"
      kicker="What we print"
      title="What we print, and what we do not"
      intro="Three kinds of thing are not printed here. Everything else is, within the limits below, and a maker looks at every request before any printing starts."
    >
      <Part title="Not printed, in any version">
        <ul className="list-disc space-y-2 pl-5">
          <li>
            <strong className="font-extrabold text-ink">Weapons and anything that makes a weapon work.</strong> Parts that look harmless on their own count when their only use is in a firearm.
          </li>
          <li>
            <strong className="font-extrabold text-ink">Copyrighted characters without permission.</strong> A figure of a character from a film, game or comic, however changed, needs a licence from whoever owns it. Original designs are welcome.
          </li>
          <li>
            <strong className="font-extrabold text-ink">Parts whose failure could hurt someone.</strong> Printed plastic is strong for its weight and not certified for anything. These are refused:
          </li>
        </ul>
        <ul className="ml-5 list-[circle] space-y-1.5 pl-5">
          {SAFETY_USES.map((use) => (
            <li key={use.id}>{use.label}</li>
          ))}
        </ul>
        <Note>Ask for one of these and the request is declined with the reason. If it looks like a mistake, say so: a shelf bracket is fine, a bracket that hangs a television over a bed is a conversation first.</Note>
      </Part>

      <Part title="How a request is checked">
        <p>Every request passes three checks before a maker starts work:</p>
        <ol className="list-decimal space-y-1.5 pl-5">
          <li>A word list catches things that are plainly out.</li>
          <li>The buyer confirms what the part is used for, and that it is not safety-critical.</li>
          <li>A maker reads the request, the photos and the measurements, and decides. Anything the first two steps were unsure about is flagged for them.</li>
        </ol>
        <p>The word list is a safety net, not the judge. A request it lets through can still be declined by the maker.</p>
      </Part>

      <Part title="How printed parts are limited">
        <p>These limits are stated plainly because they matter. They apply to everything sold here, custom or from the shelf.</p>
        <dl className="space-y-3">
          {RULES_TEXT.fit.map(([name, text]) => (
            <div key={name} className="card px-4 py-3">
              <dt className="text-sm font-extrabold text-ink">{name}</dt>
              <dd className="mt-0.5 text-sm leading-relaxed">{text}</dd>
            </div>
          ))}
        </dl>
      </Part>

      <Part title="Your measurements">
        <p>
          A model is built from the measurements you give. If one is wrong, the part will not fit. Tell the maker as soon as you notice: before printing it is put right for nothing.{' '}
          <Link href="/refund-policy" className="font-bold text-brand underline">
            The refund policy
          </Link>{' '}
          says what happens after that.
        </p>
      </Part>
    </HelpLayout>
  );
}
