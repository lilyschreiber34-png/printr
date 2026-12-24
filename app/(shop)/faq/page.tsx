// The questions people ask before ordering.
import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { HelpLayout, Note } from '@/components/help-layout';
import { MAX_SIZE_MM } from '@/lib/catalog-shared';
import { MATERIALS, MATERIAL_ORDER } from '@/lib/materials';
import { COUNTRIES } from '@/lib/orders';
import { getSettings } from '@/lib/settings';

export const metadata: Metadata = { title: 'Questions' };

export default async function FaqPage() {
  const settings = await getSettings();
  const questions: [string, ReactNode][] = [
    [
      'Do I need a model, or just an idea?',
      <>
        Just an idea or a broken part. Pick a shape on the{' '}
        <Link href="/custom" className="font-bold text-brand underline">
          request page
        </Link>{' '}
        to see an estimate and something to turn in 3D; the maker builds the real model from your photos and measurements. If you already have an STL, say so in the request and send the file in the order&rsquo;s messages afterwards: it makes the job quicker.
      </>,
    ],
    [
      'How do I send photos of a part?',
      <>
        At least three, from different sides, in good light, with the part filling the frame, and a ruler or tape measure in frame with it in at least one. Then say what each photo shows.{' '}
        <Link href="/how-it-works" className="font-bold text-brand underline">
          What a request needs
        </Link>
        {' '}is listed on the how-it-works page.
      </>,
    ],
    [
      'When do I pay?',
      <>Only after you have approved the design and the price, on the order page. A shop item has its price on the page; a custom request is priced by the maker with the design. Before that nothing is charged.</>,
    ],
    [
      'Is the estimate the final price?',
      <>For a shop item, yes. For a custom request it is a starting point from the draft. The final price comes with the design, and you approve both together or ask for a change.</>,
    ],
    [
      'What can it be made of?',
      <>
        {MATERIAL_ORDER.map((id) => MATERIALS[id].label).join(', ')}. Each has its own strength, feel and top temperature, listed on every product page. For a replacement part, tell us the heat and the load and the right one is chosen; the maker can suggest a change with the design.
      </>,
    ],
    [
      'How accurate is a printed part?',
      <>Within about ±0.25 mm of the model. Holes print a little small. A part that has to slide or screw needs some play, which is added when you say what it fits into. The limits are all on the{' '}
        <Link href="/rules" className="font-bold text-brand underline">
          what we print
        </Link>{' '}
        page.</>,
    ],
    [
      'How big can it be?',
      <>Up to about {MAX_SIZE_MM} mm on a side in one piece. Larger things are split, printed in parts and joined.</>,
    ],
    [
      'Is it food safe? Can it go in the dishwasher?',
      <>Printed parts are not food-safe unless made specially, and the layers can hold bacteria. They are fine for dry, occasional skin contact. A printed part is not watertight unless it is printed that way: say so if it gets wet.</>,
    ],
    [
      'Can I have the model files?',
      <>Yes. Once the order is paid for, the model can be downloaded from the order page as STEP for editing in CAD, and as STL or 3MF for printing.</>,
    ],
    [
      'How long does it take?',
      <>
        Made to order, usually shipped within about {settings.leadDays} {settings.leadDays === 1 ? 'day' : 'days'} of payment. A custom request adds the modelling time at the start. You can follow every step on the order page.{settings.notice ? ` ${settings.notice}` : ''}
      </>,
    ],
    [
      'Where do you ship?',
      <>
        {COUNTRIES.map(([, name]) => name).join(', ')}. Shipping is a flat rate per order and free on larger orders; the exact amount is shown before you pay.
      </>,
    ],
    [
      'What if it does not fit or arrives broken?',
      <>
        Say so on the order page. A reprint or a refund follows.{' '}
        <Link href="/refund-policy" className="font-bold text-brand underline">
          The refund policy
        </Link>{' '}
        has the details.
      </>,
    ],
    ['Is my card safe here?', <>Card details are typed into Stripe&rsquo;s own page, never into this site, and no card number is stored here. Makers sign in with a second factor; printers sit on the maker&rsquo;s own network and are not reachable from the internet.</>],
    ['Do you keep my photos and designs?', <>Only with the order, for the maker to work from and for as long as records have to be kept. They are not shown to anyone else or used for anything else. See the{' '}
      <Link href="/privacy" className="font-bold text-brand underline">
        privacy page
      </Link>
      .</>],
  ];
  return (
    <HelpLayout path="/faq" kicker="Questions" title="Questions people ask" intro="If it is not answered here, ask on any order, or write from the settings page.">
      <dl className="space-y-3">
        {questions.map(([question, answer]) => (
          <div key={question} className="card p-4 sm:p-5">
            <dt className="text-base font-extrabold text-ink">{question}</dt>
            <dd className="mt-1 leading-relaxed">{answer}</dd>
          </div>
        ))}
      </dl>
      <Note>
        Something else?{' '}
        <Link href="/how-it-works" className="font-bold text-brand underline">
          How it works
        </Link>{' '}
        explains the whole process, and the{' '}
        <Link href="/rules" className="font-bold text-brand underline">
          what we print
        </Link>{' '}
        page lists every limit.
      </Note>
    </HelpLayout>
  );
}
