// The agreement between the shop and the person ordering. Plain words first;
// the operator should read it once over with their own details in mind.
import type { Metadata } from 'next';
import Link from 'next/link';
import { HelpLayout, Note, Part } from '@/components/help-layout';
import { env } from '@/env';
import { isValidEmail } from '@/lib/validation';

export const metadata: Metadata = { title: 'Terms' };

export default async function TermsPage() {
  const shop = env.appName;
  const operator = env.legalName;
  const contact = isValidEmail(env.supportEmail) ? <>email <a href={`mailto:${env.supportEmail}`} className="font-bold text-brand underline">{env.supportEmail}</a></> : 'get in touch through the site';
  return (
    <HelpLayout
      path="/terms"
      kicker="Terms"
      title="Terms of service"
      intro={
        <>
          These are the terms on which {shop} sells printed items. By placing an order you accept them.{' '}
          {env.legalJurisdiction ? `They are governed by the law of ${env.legalJurisdiction}.` : ''}
        </>
      }
    >
      <Note>
        This page is a plain-language starting point, not legal advice. Before taking real orders, the operator should have it checked against the rules that apply where the shop is based, and fill in their business name, address and the law that applies (the settings <code className="rounded bg-bg-soft px-1">LEGAL_ENTITY</code> and <code className="rounded bg-bg-soft px-1">LEGAL_JURISDICTION</code>).
      </Note>

      <Part title="1. Who you are buying from">
        <p>
          {shop} is run by {operator}. Questions about an order go on that order&rsquo;s page; anything else by {contact}.
        </p>
      </Part>

      <Part title="2. Orders and approval">
        <ul className="list-disc space-y-1.5 pl-5">
          <li>A shop item is offered at the price shown. A custom request is an enquiry until you approve the design and the price the maker sends you.</li>
          <li>Nothing is printed, and nothing is charged, before you have approved the design and the price.</li>
          <li>An estimate is an estimate. The binding price is the one you approve.</li>
          <li>A request can be declined, with the reason, if it breaks the rules on the{' '}
            <Link href="/rules" className="font-bold text-brand underline">
              what we print
            </Link>{' '}
            page.</li>
          <li>Mistakes in a price or a description can be corrected before anything is printed. You are told and can cancel for a full refund.</li>
        </ul>
      </Part>

      <Part title="3. Payment">
        <p>Prices include the item, the setup and, for a custom request, the design work. Shipping is shown before you pay. Card payments are taken by Stripe; this site never holds card details.</p>
      </Part>

      <Part title="4. Cancelling and refunds">
        <p>
          You can cancel any order free of charge until printing starts. After that, and for anything wrong with what arrives, the{' '}
          <Link href="/refund-policy" className="font-bold text-brand underline">
            refund policy
          </Link>{' '}
          applies. Rights you have by law are not affected by anything on this page.
        </p>
      </Part>

      <Part title="5. What you send us">
        <ul className="list-disc space-y-1.5 pl-5">
          <li>You keep ownership of the photos, sketches and models you send, and of the measurements you give.</li>
          <li>You allow {shop} to use them to make your order, and to keep them with the order&rsquo;s records.</li>
          <li>You confirm you have the right to send them: your own work, or work you are allowed to have copied.</li>
          <li>The finished model made for a custom order is yours once it is paid for. {shop} keeps the right to use the tools, templates and methods used to make it.</li>
        </ul>
      </Part>

      <Part title="6. What printed parts are and are not">
        <p>
          Printed plastic parts are made to the model within the tolerances on the{' '}
          <Link href="/rules" className="font-bold text-brand underline">
            what we print
          </Link>{' '}
          page. They are not certified, rated or approved for any safety-critical use, and must not be used for one. To the fullest extent the law allows, {shop} is not liable for loss caused by using a part outside what was agreed, or for any indirect loss.
        </p>
      </Part>

      <Part title="7. Your account">
        <p>You are responsible for keeping your password to yourself and for what is done while signed in as you. Tell us at once if you think someone else is using your account.</p>
      </Part>

      <Part title="8. Changes">
        <p>These terms can change. The version in force is the one on this page when an order is placed.</p>
      </Part>
    </HelpLayout>
  );
}
