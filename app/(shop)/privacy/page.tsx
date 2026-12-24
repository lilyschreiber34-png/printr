// What is kept about a buyer, why, for how long, and who else sees it.
import type { Metadata } from 'next';
import { HelpLayout, Note, Part } from '@/components/help-layout';
import { env } from '@/env';
import { isValidEmail } from '@/lib/validation';

export const metadata: Metadata = { title: 'Privacy' };

export default async function PrivacyPage() {
  const shop = env.appName;
  const contact = isValidEmail(env.supportEmail) ? <>email <a href={`mailto:${env.supportEmail}`} className="font-bold text-brand underline">{env.supportEmail}</a></> : 'get in touch through the site';
  return (
    <HelpLayout
      path="/privacy"
      kicker="Privacy"
      title="Privacy"
      intro={
        <>
          {shop} keeps what is needed to make and send your order, and to answer when you ask about it. Nothing is sold on, and nothing is used for advertising. {env.legalJurisdiction ? `This page is written with the law of ${env.legalJurisdiction} in mind.` : ''}
        </>
      }
    >
      <Part title="What is kept">
        <dl className="space-y-3">
          <div className="card px-4 py-3">
            <dt className="text-sm font-extrabold text-ink">Account</dt>
            <dd className="mt-0.5 text-sm leading-relaxed">Name, email address, a scrambled version of the password, and the settings you choose.</dd>
          </div>
          <div className="card px-4 py-3">
            <dt className="text-sm font-extrabold text-ink">Orders</dt>
            <dd className="mt-0.5 text-sm leading-relaxed">What was ordered, the design and its versions, the price, the delivery address, and the messages and files exchanged on the order.</dd>
          </div>
          <div className="card px-4 py-3">
            <dt className="text-sm font-extrabold text-ink">Payments</dt>
            <dd className="mt-0.5 text-sm leading-relaxed">Whether and when an order was paid and refunded. Card details go to Stripe and are never stored here.</dd>
          </div>
          <div className="card px-4 py-3">
            <dt className="text-sm font-extrabold text-ink">Visits</dt>
            <dd className="mt-0.5 text-sm leading-relaxed">A scrambled version of the network address and the browser name, for the devices list and to slow down abuse. Not a browsing history.</dd>
          </div>
        </dl>
      </Part>

      <Part title="Why">
        <ul className="list-disc space-y-1.5 pl-5">
          <li>To make, send and support an order: the reason you gave it to us.</li>
          <li>To keep records that have to be kept for tax and accounting.</li>
          <li>To protect the site and the accounts on it.</li>
        </ul>
        <p>Order emails are only sent for orders you placed. You can switch them off on the settings page; the orders page always has the same information.</p>
      </Part>

      <Part title="Who else sees it">
        <ul className="list-disc space-y-1.5 pl-5">
          <li>
            <strong className="font-extrabold text-ink">Stripe</strong> takes card payments and sees the amount, the order and your email address.
          </li>
          <li>
            <strong className="font-extrabold text-ink">The carrier</strong> gets the name and address on the parcel.
          </li>
          <li>
            <strong className="font-extrabold text-ink">The email service</strong> that sends order emails sees the address and the message, when email sending is switched on.
          </li>
        </ul>
        <p>Nobody else. Your photos and models are shown only to the makers of the shop, and only with your order.</p>
      </Part>

      <Part title="How long it is kept">
        <p>Account details for as long as the account exists. Order and payment records for as long as the law requires them to be kept. Photos and model files are kept with their order.</p>
      </Part>

      <Part title="Cookies">
        <p>Two kinds. One keeps you signed in; without it every page would ask again. One remembers light or dark mode. There are no advertising or tracking cookies.</p>
      </Part>

      <Part title="How it is protected">
        <p>Everything travels encrypted. Passwords are scrambled with no way to read them back. Makers sign in with a second factor. Files are served only to whoever is allowed to see them. The printers are on the maker&rsquo;s own network and are reached through a locked connection.</p>
      </Part>

      <Part title="Your rights">
        <p>
          You can see everything kept about your orders on this site while signed in. For a copy, a correction, or to ask for an account to be closed once its orders are complete, {contact}. Depending on where you live, you may have further rights by law.
        </p>
      </Part>

      <Note>
        This page is a plain-language starting point. The operator should check it against the privacy rules that apply where the shop is based before taking real orders.
      </Note>
    </HelpLayout>
  );
}
