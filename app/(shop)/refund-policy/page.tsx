// What comes back, when, and how.
import type { Metadata } from 'next';
import Link from 'next/link';
import { HelpLayout, Note, Part } from '@/components/help-layout';
import { env } from '@/env';
import { isValidEmail } from '@/lib/validation';

export const metadata: Metadata = { title: 'Refund policy' };

const contact = () => (isValidEmail(env.supportEmail) ? <>Email <a href={`mailto:${env.supportEmail}`} className="font-bold text-brand underline">{env.supportEmail}</a></> : <>Get in touch</>);

export default async function RefundPolicyPage() {
  return (
    <HelpLayout
      path="/refund-policy"
      kicker="Refund policy"
      title="If it is not right, the money comes back"
      intro="A full refund any time before printing starts. A reprint or a refund if what arrives does not fit or breaks in normal use. No forms and no arguing."
    >
      <Part title="Before printing starts">
        <p>Cancel the order from its page, any time up to the moment printing begins. Nothing is printed before you have approved the design and the price, and a paid order sits in the queue until a maker starts it.</p>
        <ul className="list-disc space-y-1.5 pl-5">
          <li>Not paid yet: nothing to return.</li>
          <li>Paid, not yet printing: refunded in full, items and shipping.</li>
        </ul>
      </Part>

      <Part title="After printing has started">
        <p>
          Plastic and printer time have been spent, so an order cannot be cancelled from its page any more. Send a message on the order: if it has not come off the printer yet, the maker can often still stop it and refund the part that was not printed. That is the maker&rsquo;s call, made case by case.
        </p>
      </Part>

      <Part title="When something is wrong with what arrived">
        <ul className="list-disc space-y-1.5 pl-5">
          <li>
            <strong className="font-extrabold text-ink">It does not fit</strong> because the printed part is not the size on the approved model: reprinted or refunded, your choice, within 30 days of delivery.
          </li>
          <li>
            <strong className="font-extrabold text-ink">It is damaged or incomplete:</strong> a photo in the messages is enough. Replaced or refunded.
          </li>
          <li>
            <strong className="font-extrabold text-ink">It breaks in normal use</strong> within 30 days, in the way it was described as being used: reprinted in a stronger material or orientation, or refunded.
          </li>
          <li>
            <strong className="font-extrabold text-ink">It is simply not what was approved:</strong> refunded in full.
          </li>
        </ul>
        <Note>Keep the measurements you gave. If a part does not fit because a measurement was wrong, the reprint is offered at the cost of the material and postage.</Note>
      </Part>

      <Part title="What is not covered">
        <ul className="list-disc space-y-1.5 pl-5">
          <li>Use the part was not described as being for, or a load or heat above what was agreed.</li>
          <li>Normal wear, scratches, fading in sunlight, and the look of layer lines.</li>
          <li>A model file you changed after approving it.</li>
          <li>
            Anything used in a way the{' '}
            <Link href="/rules" className="font-bold text-brand underline">
              what we print
            </Link>{' '}
            page rules out.
          </li>
        </ul>
      </Part>

      <Part title="How the money comes back">
        <p>Card payments go back to the same card, usually within 5 to 10 working days. Tell the maker on the order page which order it concerns, or {contact()} with the order number.</p>
      </Part>
    </HelpLayout>
  );
}
