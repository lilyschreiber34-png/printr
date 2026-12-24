# Printr

An online store for a custom 3D printing shop. Buyers buy ready-made things (fidgets, figurines, small replacement parts) or ask for something made to measure: they upload photos, the shop drafts a 3D model they can turn and resize, the maker corrects it and names a price, and the buyer approves and pays by card. Every order carries a saved chat, a status line from Submitted to Delivered, carrier tracking and a timelapse of its print. For whoever runs the shop there is a dashboard that starts, pauses and stops prints on the workshop's printers, without any printer being reachable from the internet.

One Next.js project (TypeScript) over a Postgres database: built in and zero-setup on one computer, or any hosted Postgres for a shop that is really open.

- [Running it on this computer](#running-it-on-this-computer)
- [Becoming the maker](#becoming-the-maker)
- [Trying the printers without a printer](#trying-the-printers-without-a-printer)
- [Connecting real printers](#connecting-real-printers)
- [Image to CAD](#image-to-cad)
- [Settings](#settings)
- [Commands](#commands)
- [Checks](#checks)
- [Putting the shop online without buying a domain](#putting-the-shop-online-without-buying-a-domain)
- [Letting someone look without hosting](#letting-someone-look-without-hosting)
- [Giving the shop to someone else](#giving-the-shop-to-someone-else)
- [What has not been tested](#what-has-not-been-tested)

## Running it on this computer

Needs Node 22 or newer.

```
npm install
npm run dev
```

The shop is at http://localhost:3002. With no settings at all it runs as a complete demo:

- the database is a Postgres built into the shop, kept in the operating system's temporary folder (`%TEMP%\printr\pglite` on Windows, `/tmp/printr/pglite` elsewhere);
- emails are not sent: they wait in an outbox at `/dev/inbox`;
- "Pay" records the payment without a card;
- `/dev/printing` makes a pretend printer (below).

Stop it with `npm run stop`, not by closing the terminal or killing the process. The built-in database writes its last bookkeeping only when it is closed properly; one cut off while writing may not open again. If that happens, stop the server and move that folder aside: the shop starts again, empty.

The temporary folder is also somewhere operating systems clean up. For a shop that keeps its data on this computer, name a folder that will stay (`PGLITE_DIR` in `.env.local`).

To change anything, copy `.env.example` to `.env.local`, edit it, and start the site again.

`npm run build` then `npm run start` runs the real build on this computer. A live build refuses to open until `SIGNAL_SECRET`, a database and email are set (see [Settings](#settings)), and says which are missing.

## Becoming the maker

Only accounts whose address is on `MAKER_EMAILS` can open `/admin`, and they must sign in with an authenticator app (two-factor). Buyers never see those pages: to them `/admin` is simply not there.

1. Put the address in `.env.local` as `MAKER_EMAILS=you@example.com` (several, comma separated) and start the site.
2. Sign up on the site with that address.
3. Confirm the address. The site emails a link, and the account becomes the maker the moment that link is opened: nothing else has to be run. The click is there on purpose. A maker's address is often public (it is the one buyers write to), and without the click anyone who typed it at sign-up first would run the shop. While no email service is set up, that email is in the outbox at `/dev/inbox`: open it signed out, or in a private window, because the outbox hides itself from signed-in buyers. Without any email at all, use `npm run maker -- you@example.com` instead: with the built-in database, stop the site first (`npm run stop`), run the command, start the site again.
4. Sign in. You are asked once to set up an authenticator app. `/admin` opens from then on.

The maker's pages: the dashboard (`/admin`), orders, the print dashboard (`/admin/prints`), printers and slicing profiles (`/admin/printers`), products, prices and settings (`/admin/settings`), and two-factor login (`/admin/security`).

## Trying the printers without a printer

The shop never talks to a printer itself. A small program, the **bridge**, runs on a computer next to the printers and connects out to the shop. For trying things out it can pretend to be a printer: one that heats, prints each job in about three minutes, sends camera pictures as it goes, and finishes.

1. `npm run dev`
2. As the maker, open http://localhost:3002/dev/printing and copy the command shown there.
3. Run it in another terminal and leave it running.
4. As a buyer, order something from the shop and pay for it (no card is needed).
5. As the maker, open the order and send it to "Pretend printer". Then open `/admin/prints`, approve the job and confirm the bed is clear.

The bridge starts it. Pause it, cancel it, stop the printer, and watch the buyer's order page show the progress and the timelapse. To see an alert fire, start the bridge with `--fault hot` (the nozzle runs too hot part way through a print) or `--fault fail` (the print stops).

## Connecting real printers

Three kinds of printer software are supported: **OctoPrint**, **Moonraker** (Klipper) and **PrusaLink**. Each printer must already run one of them on the workshop's own network.

1. As the maker, open `/admin/printers` and add each printer: name, kind, bed size, nozzle.
2. Under "Connections", make a bridge token. It is shown once; copy it.
3. "Set up the computer" on the same page writes out the settings file with everything filled in. Save it as `bridge/printr-bridge.local.json` and fill in each printer's address and key. It looks like this:

   ```json
   {
     "server": "https://your-shop.vercel.app",
     "token": "printr_bridge_…",
     "printers": [
       { "id": "prt_xxxxxxxx", "name": "Prusa", "kind": "prusalink", "url": "http://192.168.1.50", "username": "maker", "password": "the password set on the printer" },
       { "id": "prt_yyyyyyyy", "name": "Voron", "kind": "moonraker", "url": "http://192.168.1.60", "key": "the application key" },
       { "id": "prt_zzzzzzzz", "name": "Ender", "kind": "octoprint", "url": "http://192.168.1.70", "key": "the application key", "camera": "http://192.168.1.70/webcam/?action=snapshot" }
     ],
     "slicer": { "command": "C:/Program Files/PrusaSlicer/prusa-slicer-console.exe", "family": "prusaslicer", "profileFile": "C:/Users/you/Documents/My profiles/0.40mm standard.ini" }
   }
   ```

   The `id` of each printer is the one the shop gave it.
4. Copy the `bridge` folder to that computer. It needs Node 20 or newer and nothing else. Start it with `node bridge/printr-bridge.mjs` and leave it running. Within a few seconds the printers show as answering on `/admin/prints`.

How a print starts: a paid order becomes a job; the maker sends the job to a printer, approves it, and confirms the bed is clear (the dashboard shows the last camera picture and says how old it is). Only then does the bridge start it. Temperature limits, a print that stands still, a printer that stops answering and a failed print each raise an alert on the dashboard, in the maker's notifications and, if `ALERT_NTFY_URL` is set, on their phone.

Slicing happens on the bridge's computer. Either point `slicer.command` at PrusaSlicer or OrcaSlicer and `profileFile` at a profile saved from it, and each job is sliced from the shop's slicing profile; or, with no slicer, name a G-code file already on the printer when approving a job.

Keeping it safe:

- No port is opened on any printer. The bridge connects out; nothing connects in.
- The bridge refuses an unencrypted shop address unless it is on a home network, or `--allow-http` is given on purpose.
- The shop keeps only a hash of each bridge token. If one leaks, withdraw it under "Connections" and make another.
- The three drivers were written from each program's documented API and have never talked to real hardware (see [What has not been tested](#what-has-not-been-tested)).

## Image to CAD

`/custom` is where a buyer asks for something made to measure. They upload photos, say whether it is a fun thing or a replacement part, and describe it. For a replacement part the form asks for real measurements, photos from several angles with a ruler in frame, and how the part is used, heated and loaded.

From the photo taken from above, the outline of a flat part is traced, in the browser. The buyer sets the real width and sees a draft model that turns, with size, material and colour to change, and a price that follows. The request arrives as an order in the status "Submitted". The maker corrects or rebuilds the model (by hand, or starting from one of the built-in shapes), and names a price; the buyer approves and pays before anything is queued. STEP (editable CAD), STL and 3MF (for printing) can be downloaded for every version of the model, by the buyer once approved and by the maker throughout.

Requests are checked against the shop's rules as they are typed: no weapons, no copyrighted characters without permission, no parts on which a life depends (brakes, medical devices and the like). Every product page and the request form show the limits of fit and strength, and link to the refund policy.

Limits of the tracing: it finds the silhouette of a flat part and makes it one thickness. It needs a plain, contrasting background, the part shot straight from above, and a margin around it. Edges can be about half a millimetre off and very small holes can be missed, so it is a first draft for the maker to put right, never a part to print as it comes. A photo taken at an angle is refused, with advice on how to take it again. There is no recognition of shapes from photos: the maker picks the starting shape.

## Settings

All in `.env.local` (copy `.env.example`) for the shop on this computer, and in `.env.vercel` for the live one. Nothing is needed for a demo on one computer.

| Setting | What it does |
| --- | --- |
| `APP_URL` | Where the site lives. Leave it empty on this computer (http://localhost:3002 is assumed) and on Vercel (Vercel's own address is used). Set it only for an address of your own. |
| `SHOP_NAME`, `SUPPORT_EMAIL` | The name in the header and emails; the inbox buyers write to. |
| `MAKER_EMAILS` | The accounts allowed into `/admin`. |
| `SIGNAL_SECRET` | A long random string (`openssl rand -hex 32`). Required on a live site. Changing it signs everyone out. |
| `DATABASE_URL` | A hosted Postgres. Empty: the built-in database. |
| `PGLITE_DIR` | Where the built-in database keeps its files. |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | Card payments. Without a key, "Pay" records the payment without a card on this computer, and on a live site nobody can pay. |
| `EMAIL_TRANSPORT`, `EMAIL_FROM`, `SMTP_*`, `RESEND_API_KEY` | Email. A live site will not open until `smtp`, `resend` or `none` is chosen. |
| `ALERT_NTFY_URL` | Print alerts to the maker's phone through ntfy. |
| `LEGAL_ENTITY`, `LEGAL_JURISDICTION` | Name and place on the legal pages. |
| `VERCEL_TOKEN`, `VERCEL_TEAM_ID`, `VERCEL_PROJECT_ID` | Only for `npm run vercel`. |

With the built-in database, `npm run maker`, `npm run db:migrate` and `npm run seed` must run while the site is stopped: two programs cannot safely open the same database folder. With a hosted database they can run any time, from any computer that has the settings.

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | The shop at http://localhost:3002, reloading as files change. |
| `npm run stop` | Stops it properly, closing the database. |
| `npm run build`, `npm run start` | The real build, and running it. |
| `npm run lint`, `npm run typecheck` | Code checks; both should come back silent. |
| `npm run selftest` | Exercises the geometry, the exports, the content rules and the whole life of an order against a throwaway database. `-- --hosted` runs the database parts through the hosted Postgres whose address is in `.env.vercel` (or `.env.local`), inside a transaction that is thrown away. |
| `npm run maker -- you@example.com` | Makes an account the maker. |
| `npm run db:migrate`, `npm run seed` | Bring a database up to date; fill an empty one with the shop's starting products. The site does both by itself. |
| `npm run db:password` | Asks for the live database's password without showing it, tries it, and saves it into `.env.vercel` only if the database accepts it. |
| `npm run bridge -- --help` | The bridge program: `--help` lists its flags. |
| `npm run simulate` | The pretend printer; it says where its command comes from. |
| `npm run vercel`, `npm run vercel:env` | Putting the shop on Vercel, and its settings in the form Vercel takes. |
| `npm run handoff` | Copies the shop alone into a folder ready to zip and send (no settings, no keys, no installed packages). |

## Checks

`npm run lint` and `npm run typecheck` are silent, and `npm run selftest` passes its 233 checks, on the machine the shop was built on.

Beyond that, the shop was looked at in a real browser, page by page, at phone width and at desktop width, signed out and signed in as a buyer and as the maker; and the whole path of an order was walked through by hand: photos to draft model, the maker's correction and price, the buyer's approval and payment, the three kinds of file downloaded and opened as real CAD and print files, shipping with tracking, delivery, cancellation and refunds.

## Putting the shop online without buying a domain

A free Vercel account gives the shop an address such as `https://printr.vercel.app`, with encryption, that works from anywhere and stays up. Four things are needed, all free to start:

1. **A Vercel account** (vercel.com, the Hobby plan).
2. **A hosted Postgres**, because the built-in database does not survive on Vercel: Neon, Supabase and Vercel's own marketplace all have a free tier. Use its direct or session-pooler address (port 5432), not a transaction pooler (port 6543).
3. **Email**, because nobody can confirm an address or reset a password without it. Without a domain of your own, the way is `EMAIL_TRANSPORT=smtp` through a mailbox that allows it (Gmail, Outlook, …): `SMTP_HOST`, `SMTP_PORT` (465 for Gmail), `SMTP_USER` and an app password in `SMTP_PASS`. Or `EMAIL_TRANSPORT=none`, which sends nothing on purpose.
4. **Stripe**, to take money: a free account gives test keys, live keys come after the account is set up for business. Add a webhook endpoint at `https://<the shop>/api/webhooks/stripe` listening for `checkout.session.completed`, `checkout.session.async_payment_succeeded` and `charge.refunded`.

Then, in this order:

1. Fill in `.env.vercel`: the database address and the email lines. That file is for the live shop only. The site on this computer keeps reading `.env.local`, so the test shop here, with its sign-ins and two-factor setups, is left alone. It already holds the maker's address and a `SIGNAL_SECRET` that was made for it.
2. Check the database from here: `npm run selftest -- --hosted` runs the 233 checks through it, inside a transaction that is thrown away. If it passes, the hosted database is fine for the shop. If it stops with "password authentication failed", the saved password is not the database's: reset it where the database lives, then run `npm run db:password` and paste the new one (it is saved only once the database accepts it). Copy the address from the database's own website, never from a chat: a chat shows a masked stand-in in place of a password. If it stops with "does not start in the app's own schema", the address is a transaction pooler's: take the session-pooler or direct one instead.
3. `npm run vercel` from this folder. It first sends the settings that have a value to the project on Vercel (its production environment), then Vercel's own tool puts the shop online and prints its `https://…vercel.app` address. The first time it asks you to sign in (a free account) and to name the project. It needs no GitHub. After changing a setting here, run it again: the new value is sent, and putting the shop online again is what makes Vercel use it.
4. By hand instead: `npm run vercel:env` writes the settings to `vercel.env`, in the form Vercel takes. Open it, copy all of it, and paste it into Vercel: Project → Settings → Environment Variables → Bulk editor. Then delete the file: it holds the keys. Vercel uses new settings only after the next deploy: `npm run vercel` once more, or on Vercel, Deployments → ⋯ → Redeploy.
5. Open the address. Sign up with the maker's address, confirm it from the email, sign in and set up two-factor login. `/admin` opens. With email off (`EMAIL_TRANSPORT=none`) there is no email to confirm from: sign up, then run `npm run maker -- <that address>` from this folder instead.
6. On the workshop computer, save the bridge settings with that address as `server`.

Instead of the tool, the project can be imported on vercel.com (Add New → Project), which takes the settings before the first deploy. The project has to be in a GitHub, GitLab or Bitbucket repository of its own for that: it is not in one yet.

`npm run vercel` checks, from this computer, that the settings a live shop needs are in `.env.vercel` (or `.env.local`), sends those settings to the project (a setting already on Vercel is replaced; no key is ever typed on a command line), and then runs Vercel's tool. `npm run vercel -- --dry` shows what it would do without going online.

The shop has not been deployed to Vercel from where it was built, so this procedure follows Vercel's documented way rather than a run of it. If a step fails, the lines it prints say which one.

## Letting someone look without hosting

Both of these show the demo on this computer: orders land in its test database and nobody is really charged. Fine for showing the shop around; not for running one.

- **On the same home network.** Find this computer's address (`ipconfig` on Windows: the IPv4 Address), and from a phone on the same Wi-Fi open `http://<that address>:3002` while `npm run dev` is running. Windows may ask, the first time, whether to let Node talk on private networks.
- **Anywhere, for a while.** A temporary tunnel gives a public address that works until the terminal is closed, with no account and no domain, for example Cloudflare's: `npx cloudflared tunnel --url http://localhost:3002` prints a random `https://…trycloudflare.com` address.

## Giving the shop to someone else

They need the project, their own accounts and their own keys.

- **The project.** `npm run handoff` copies it, and only it, into `printr-handoff` beside the project (or `npm run handoff -- <a folder>`): source, README and settings template, without `node_modules`, build output, `.env.local`, `bridge/work` or `vercel.env`. Zip that folder and send it, or push it to a repository of its own on GitHub. They unzip it, run `npm install` and `npm run dev`.
- **Their accounts.** Vercel, Postgres, Stripe and a mailbox, as above, with their own values in `.env.local` and on Vercel. Or set it all up first and hand it over: on Vercel, Project → Settings → Transfer Project. After the transfer they should change `SIGNAL_SECRET` (it signs everyone out) and put in their own Stripe keys.
- **The maker.** Their address goes in `MAKER_EMAILS`; they sign up, confirm the address and set up two-factor login.
- **The printers.** The `bridge` folder goes on a computer in their workshop, with a settings file made from their own `/admin/printers` page.

## What has not been tested

Done on one computer, without hardware, keys or accounts. These have not been tried for real:

- **Real printers.** The OctoPrint, Moonraker and PrusaLink drivers were written from each program's documented API and have only ever talked to the pretend printer. Try one spare print on each printer before trusting it, and watch the bed.
- **Real slicing.** The bridge's call to PrusaSlicer or OrcaSlicer has not been run: no slicer was installed where the shop was built.
- **Real payments.** No Stripe keys were used; payments were recorded by hand.
- **Real email.** Nothing was sent through SMTP or Resend; emails were read from the local outbox.
- **Hosting.** The shop has not been deployed to Vercel, and no hosted Postgres has been used from here. `npm run selftest -- --hosted` runs the checks through one, inside a transaction that is thrown away: run it first thing after the database is created.
- **Physical prints.** The fidgets' joints (hinges, bearings, click mechanisms) have not been test-printed. Print one of each before selling it.
- **Photo tracing on real photos.** It was tried on clear, evenly lit pictures of flat parts. Shadows, a busy background or a curved part will defeat it; it is a first draft.
- **The temporary tunnel** was not opened from here.

Also worth knowing: a development server that is killed instead of stopped with `npm run stop` can leave the built-in database unreadable (it happened once while the shop was built; the test data was made again). And keep the versions of Next.js and React that `package.json` names, or newer: on the ones the shop was first built with (Next.js 16.1.7, React 19.2.3), about one page load in two was thrown away by the browser and drawn a second time, because of a bug in React that was fixed in 19.3.
