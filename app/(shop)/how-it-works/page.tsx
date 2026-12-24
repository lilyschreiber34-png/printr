// How an order goes from an idea or a broken part to a parcel.
import type { Metadata } from 'next';
import Link from 'next/link';
import { HelpLayout, Note, Part } from '@/components/help-layout';
import { MAX_SIZE_MM } from '@/lib/catalog-shared';
import { HEAT_OPTIONS, LOAD_OPTIONS, PHOTO_ANGLES } from '@/lib/orders';
import { getSettings } from '@/lib/settings';

export const metadata: Metadata = { title: 'How it works' };

export default async function HowItWorksPage() {
  const settings = await getSettings();
  const steps: [string, string][] = [
    ['Ask', 'Order something from the shop as it is, or describe what you need. For a replacement part, send photos from several sides with a ruler in frame, and the real measurements. A fun item needs only a description and, if you like, a picture.'],
    ['See a draft', 'Pick a shape close to what you need and size it for an instant estimate you can turn in 3D. It is a starting point, not the finished model.'],
    ['The maker models it', 'Every design is reviewed and fixed by a maker before it can be printed. For a custom request, they rebuild the model from your photos and measurements and send it to you with the final price.'],
    ['Approve and pay', 'You turn the model, check the size, material and colour, and approve the design and the price together. Nothing is charged before that. Not right? Say so in the messages on the order.'],
    ['It prints', 'The paid order joins the print queue. A job starts only after a maker approves it and has checked that the printer bed is clear. You follow the status on the order page, and a timelapse is saved with it.'],
    ['Checked, shipped, delivered', 'Layers, size and finish are checked by hand. You get a tracking number, and you confirm here when it arrives.'],
  ];
  return (
    <HelpLayout
      path="/how-it-works"
      kicker="How it works"
      title="From a photo to a printed part"
      intro={
        <>
          Nothing is printed until you have approved the design and the price. A maker looks at every model by hand first.{' '}
          <Link href="/custom" className="font-bold text-brand underline">
            Start a request
          </Link>
          .
        </>
      }
    >
      <ol className="space-y-5">
        {steps.map(([title, text], index) => (
          <li key={title} className="flex gap-4">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand-soft text-sm font-extrabold text-brand" aria-hidden="true">
              {index + 1}
            </span>
            <div>
              <h2 className="text-lg font-extrabold text-ink">{title}</h2>
              <p className="mt-0.5 leading-relaxed">{text}</p>
            </div>
          </li>
        ))}
      </ol>

      <Part title="What makes a replacement request work">
        <p>A maker can only model what can be seen and measured. These are the things a request needs before it can be sent:</p>
        <ul className="list-disc space-y-1.5 pl-5">
          <li>At least three photos from different sides, in good light, with the part filling the frame. Say what each shows: {PHOTO_ANGLES.slice(0, 4).join(', ').toLowerCase()}, and so on.</li>
          <li>A ruler or tape measure in frame with the part in at least one photo. Without it a picture gives no size.</li>
          <li>The real measurements in millimetres: length, width and height, and any hole or diameter that matters. Measure the part, not the gap it came from.</li>
          <li>What it is and what it fits into. A make and model helps a great deal.</li>
          <li>How hot it gets: {HEAT_OPTIONS.map((o) => o.label.toLowerCase()).join('; ')}.</li>
          <li>What pushes or pulls on it: {LOAD_OPTIONS.map((o) => o.label.toLowerCase()).join('; ')}.</li>
        </ul>
        <Note>Measure twice. A part is only as good as the measurements it was modelled from. Holes print a little small: say when one has to be exact.</Note>
      </Part>

      <Part title="The model files">
        <p>
          Once an order is paid for, its model can be downloaded from the order page. STEP is for editing in CAD software. STL and 3MF are for slicing and printing. The maker&rsquo;s reviewed version is the one that is printed and the one you keep.
        </p>
        <p>
          Anything up to about {MAX_SIZE_MM} mm on a side prints in one piece. Larger things are split, printed in parts and joined.
        </p>
      </Part>

      <Part title="Time and delivery">
        <p>
          Made to order, usually shipped within about {settings.leadDays} {settings.leadDays === 1 ? 'day' : 'days'} of payment, with a tracking number. A custom request takes a little longer at the start, while the model is made.
          {settings.notice ? ` ${settings.notice}` : ''}
        </p>
      </Part>

      <Part title="If something is not right">
        <p>
          Every order has its own conversation with the maker. Say what is wrong there. A full refund is available any time before printing starts.{' '}
          <Link href="/refund-policy" className="font-bold text-brand underline">
            Read the refund policy
          </Link>
          .
        </p>
      </Part>
    </HelpLayout>
  );
}
