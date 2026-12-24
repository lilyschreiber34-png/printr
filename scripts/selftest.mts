// Exercises the geometry, the exports, the content rules and the whole life of
// an order against an in-memory database. Run with: npm run selftest
//
// With SELFTEST_DATABASE_URL set, or with --hosted (which takes DATABASE_URL
// from .env.local), the database parts run through the hosted-Postgres code
// path used in production. They run inside a transaction that is thrown away
// at the end, so nothing is left in that database.
import { createRequire } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { unzipSync } from 'fflate';

process.env.SIGNAL_SECRET ??= 'selftest-secret';
process.env.APP_URL ??= 'http://localhost:3002';
process.env.MAKER_EMAILS ??= 'maker@example.com';
process.env.EMAIL_TRANSPORT ??= 'log';

// --- Harness -------------------------------------------------------------------

let failures = 0;
let passed = 0;

function check(name: string, ok: unknown, detail = ''): boolean {
  if (ok) passed++;
  else failures++;
  console.log(`${ok ? '  ok   ' : '  FAIL '} ${name}${detail ? `  (${detail})` : ''}`);
  return !!ok;
}

async function section(title: string, run: () => Promise<void> | void): Promise<void> {
  console.log(`\n${title}`);
  try {
    await run();
  } catch (error) {
    failures++;
    console.log(`  FAIL  ${title} stopped: ${error instanceof Error ? error.stack?.split('\n').slice(0, 4).join('\n        ') : error}`);
  }
}

// --- Shapes that need something found first ---------------------------------------------------

// A part as the tracer hands it over from a photo (lib/trace): across 1000 units, a plate
// with a round hole in the middle.
const TRACED_PLATE: [number, number][][] = [
  [
    [0, 0],
    [1000, 0],
    [1000, 600],
    [0, 600],
  ],
  Array.from({ length: 32 }, (_, i) => {
    const angle = (i / 32) * Math.PI * 2;
    return [Math.round(500 + 100 * Math.cos(angle)), Math.round(300 + 100 * Math.sin(angle))] as [number, number];
  }),
];

/**
 * What a shape needs besides its sliders before it is anything at all. Only the traced one:
 * it has no solid until an outline has been found in a photo.
 */
function startingInput(template: { id: string }, writeOutline: (loops: [number, number][][]) => string): Record<string, unknown> {
  return template.id === 'traced' ? { outline: writeOutline(TRACED_PLATE) } : {};
}

// --- Database ------------------------------------------------------------------

type SqlLike = import('../src/db/index').Sql;

// The address of the real database, if it is in a settings file: the live shop's first, then this computer's. Never shown.
const savedIn = (name: string): string => {
  const file = path.resolve(process.cwd(), name);
  if (!existsSync(file)) return '';
  return [...readFileSync(file, 'utf8').matchAll(/^DATABASE_URL=(.*)$/gm)].at(-1)?.[1]?.trim().replace(/^["']|["']$/g, '') ?? '';
};
const wantsHosted = process.argv.includes('--hosted');
const hostedAddress = process.env.SELFTEST_DATABASE_URL || (wantsHosted ? (savedIn('.env.vercel') || savedIn('.env.local')) : '');
if (wantsHosted && !hostedAddress) {
  console.error('No database address in .env.vercel or .env.local (after DATABASE_URL=).');
  process.exit(1);
}

// The app resolves its database through getDb(); point it at a throwaway one.
const g = globalThis as unknown as { __printrDb?: Promise<SqlLike> };
let sql: SqlLike;
let close: () => Promise<void> = async () => {};

if (hostedAddress) {
  const { openThrowawayHostedSql } = await import('../src/db/throwaway');
  const hosted = await openThrowawayHostedSql(hostedAddress);
  sql = hosted.sql;
  close = hosted.done;
  console.log('running against the hosted database (everything is rolled back at the end)');
} else {
  const { PgliteSql, runMigrations } = await import('../src/db/index');
  // In memory: a throwaway database that leaves nothing behind.
  const pglite = await new PGlite();
  sql = new PgliteSql(pglite);
  close = () => pglite.close();
  await sql.query('create schema if not exists printr');
  await sql.query('set search_path = printr, public');
  await runMigrations(sql);
}
g.__printrDb = Promise.resolve(sql);

// --- Everything under test -----------------------------------------------------

const db = await import('../src/db/index');
const auth = await import('../src/lib/auth');
const { checkRules, RULES_TEXT, SAFETY_USES } = await import('../src/lib/rules');
const { checkFile, canReadFile, saveFile, fileMeta, FILE_LIMITS } = await import('../src/lib/files');
const { getSettings, saveSettings, priced, pricePerGram } = await import('../src/lib/settings');
const { quote, DEFAULT_PRICING, estimateGrams, shippingFor } = await import('../src/lib/pricing');
const { MATERIALS } = await import('../src/lib/materials');
const catalog = await import('../src/lib/catalog');
const orders = await import('../src/lib/orders');
const chat = await import('../src/lib/chat');
const { recentEmails } = await import('../src/lib/email');
const { unreadCount, listNotifications } = await import('../src/lib/notify');
const { rateLimit } = await import('../src/lib/signals');
const { stripeEnabled, demoPayments, createCheckout, refundPayment } = await import('../src/lib/payments');
const designs = await import('../src/lib/designs');
const { sliceLoops, layerStackSvg } = await import('../src/lib/render/iso');
const { packMesh } = await import('../src/lib/designs');
const { passwordProblem, isValidEmail, parseLengthMm, formatMm, formatMoney } = await import('../src/lib/validation');
const { trackingLink, cleanTrackingNumber } = await import('../src/lib/shipping');

// A 1 × 1 PNG, enough for the picture check, which looks at the first bytes.
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const picture = (name: string, who: string) => saveFile({ kind: 'image', name, bytes: new Uint8Array(PIXEL), uploaderId: who, ownerId: who });
const signals = { ipHash: 'selftest-ip', userAgent: 'selftest' };
/** The order a successful change gives back; a refused one stops the section with the reason. */
const done = (result: import('../src/lib/orders').OrderResult) => {
  if (!result.ok) throw new Error(result.error);
  return result.order;
};

// --- Accounts ------------------------------------------------------------------

await section('Accounts, sessions and the second factor', async () => {
  check('a password under 8 characters is refused', passwordProblem('short12') !== null);
  check('a common password is refused', passwordProblem('password1') !== null);
  check('a long password passes', passwordProblem('correct horse battery staple') === null);
  check('an email is checked', isValidEmail('someone@example.com') && !isValidEmail('nope') && !isValidEmail('a@b') && !isValidEmail('a b@c.com'));

  const buyerAccount = await auth.createAccount({ email: 'buyer@example.com', password: 'buyer-password-1', name: 'Bea Buyer', signals });
  check('an account is made', buyerAccount.ok);
  if (!buyerAccount.ok) throw new Error('cannot continue without an account');
  const buyer = buyerAccount.user;

  const again = await auth.createAccount({ email: 'BUYER@example.com', password: 'buyer-password-1', name: 'Someone Else', signals });
  check('the same address cannot sign up twice (whatever the case)', !again.ok && again.ok === false && again.field === 'email');

  const makerAccount = await auth.createAccount({ email: 'maker@example.com', password: 'maker-password-1', name: 'Mona Maker', signals });
  check('signing up with an address on the maker list does not make a maker by itself', makerAccount.ok && makerAccount.user.role === 'buyer');
  // Only someone who can read the maker's mail can confirm the address; until then the list does nothing.
  const unconfirmed = makerAccount.ok ? await auth.syncMakerRole(makerAccount.user) : buyer;
  check('an unconfirmed address on the maker list stays a buyer', unconfirmed.role === 'buyer');
  // The confirm-email page does exactly these two steps, in this order.
  if (makerAccount.ok) await auth.syncMakerRole((await auth.markEmailVerified(makerAccount.user.id)) ?? makerAccount.user);
  const confirmedMaker = makerAccount.ok ? await auth.userById(makerAccount.user.id) : null;
  const maker = confirmedMaker?.role === 'maker' ? confirmedMaker : buyer;
  check('once the address is confirmed, the maker list applies', maker.role === 'maker');
  check('nobody is taken off the list by signing in again', (await auth.syncMakerRole(maker)).role === 'maker');

  const strangerAccount = await auth.createAccount({ email: 'stranger@example.com', password: 'stranger-pass-1', name: 'Sam Stranger', signals });
  const stranger = strangerAccount.ok ? strangerAccount.user : buyer;

  const good = await auth.checkCredentials('buyer@example.com', 'buyer-password-1');
  const bad = await auth.checkCredentials('buyer@example.com', 'wrong-password');
  const unknown = await auth.checkCredentials('nobody@example.com', 'wrong-password');
  check('the right password gets the account', good?.id === buyer.id);
  check('a wrong password gets nothing', bad === null && unknown === null);

  const token = await auth.createSession(buyer.id, signals);
  const hashRow = await sql.query('select token_hash from sessions where user_id = $1', [buyer.id]);
  check('a session stores a hash of its token, never the token', hashRow.rows.length === 1 && String(hashRow.rows[0]!.token_hash) !== token && !String(hashRow.rows[0]!.token_hash).includes(token));
  await auth.destroyAllSessions(buyer.id);
  check('signing out everywhere removes the sessions', (await auth.countSessions(buyer.id)) === 0);

  const link = await auth.issueToken(buyer.id, 'verify_email');
  const used = await auth.consumeToken(link, 'verify_email');
  const reused = await auth.consumeToken(link, 'verify_email');
  const wrongPurpose = await auth.consumeToken(await auth.issueToken(buyer.id, 'reset_password'), 'verify_email');
  check('a one-time link works exactly once, for its own purpose', used?.id === buyer.id && reused === null && wrongPurpose === null);
  const verified = await auth.markEmailVerified(buyer.id);
  check('the address is marked confirmed', !!verified?.emailVerifiedAt);

  // The second factor: the test vectors come from RFC 6238.
  const { totp, verifyTotp, generateSecret, base32Decode } = await import('../src/lib/totp');
  const { encryptText, decryptText } = await import('../src/lib/crypto');
  const rfcSecret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
  check('RFC 6238 test vector at 59 seconds', (await totp(rfcSecret, 59_000)) === '287082', await totp(rfcSecret, 59_000));
  check('the same vector at 1111111109 seconds', (await totp(rfcSecret, 1_111_111_109_000)) === '081804', await totp(rfcSecret, 1_111_111_109_000));
  check('a code is accepted inside the window of the clock, and not far outside it', (await verifyTotp(rfcSecret, '287082', { atMs: 59_000 + 25_000 })) && !(await verifyTotp(rfcSecret, '287082', { atMs: 59_000 + 120_000 })));
  const sealed = await encryptText('a secret to keep');
  check('a secret is sealed and read back, and never stored in the clear', (await decryptText(sealed)) === 'a secret to keep' && !sealed.includes('secret') && (await decryptText(sealed.slice(0, -2) + 'xx')) === null);
  const fresh = generateSecret();
  check('a fresh secret round-trips through base32', fresh.length === 32 && base32Decode(fresh)?.length === 20);

  const setup = await auth.startTwoFactorSetup(maker.id);
  check('setting up gives a secret and a link for the app', setup.secret.length >= 16 && setup.uri.startsWith('otpauth://totp/') && setup.uri.includes(encodeURIComponent('maker@example.com')));
  check('nothing is active before a code is confirmed', (await auth.checkSecondFactor(maker.id, await totp(setup.secret))) === 'invalid');
  const confirmed = await auth.confirmTwoFactorSetup(maker.id, await totp(setup.secret));
  check('a code from the app confirms the setup and hands over backup codes', confirmed.ok && confirmed.backupCodes.length === 10);
  const codes = confirmed.ok ? confirmed.backupCodes : [];
  check('the stored secret is encrypted', await (async () => {
    const row = await sql.query('select secret_enc from user_2fa where user_id = $1', [maker.id]);
    const stored = String(row.rows[0]!.secret_enc);
    return stored.startsWith('v1.') && !stored.includes(setup.secret);
  })());
  check('a code from the app signs in', (await auth.checkSecondFactor(maker.id, await totp(setup.secret))) === 'ok');
  check('a backup code signs in', (await auth.checkSecondFactor(maker.id, codes[0]!)) === 'backup');
  check('the same backup code is spent', (await auth.checkSecondFactor(maker.id, codes[0]!)) === 'invalid');
  check('a wrong code is refused', (await auth.checkSecondFactor(maker.id, '000000')) === 'invalid');

  const listed = await auth.makers();
  check('the maker is on the maker list and the buyer is not', listed.some((m) => m.id === maker.id) && !listed.some((m) => m.id === buyer.id));

  const limit = 'selftest-limit';
  await sql.query('delete from rate_limits where key = $1', [limit]);
  check('a limit lets the first tries through and then stops', (await rateLimit(limit, 2, 60)) && (await rateLimit(limit, 2, 60)) && !(await rateLimit(limit, 2, 60)));

  // Kept for the sections below.
  Object.assign(globalThis, { __selftest: { buyer, maker, stranger } });
});

const people = (globalThis as unknown as { __selftest?: { buyer: import('../src/lib/auth').User; maker: import('../src/lib/auth').User; stranger: import('../src/lib/auth').User } }).__selftest;
if (!people) throw new Error('The accounts section did not finish; nothing else can run.');
const { buyer, maker, stranger } = people;

// --- Geometry ------------------------------------------------------------------

await section('Geometry: solids measure what they should', async () => {
  const { edgeStats, volumeMm3, bounds, circle, rect, flatten, signedArea } = await import('../src/lib/cad/mesh');
  const { box, tube, cylinder, sphere, cone, torus, cup, extrude } = await import('../src/lib/cad/primitives');
  type Pt = [number, number];
  const solid = (name: string, mesh: import('../src/lib/cad/mesh').Mesh, expected: number, tolerance = 0.02) => {
    const stats = edgeStats(mesh);
    const volume = volumeMm3(mesh);
    check(`${name} is closed and has the right volume`, stats.closed && Math.abs(volume - expected) / expected < tolerance, `${volume.toFixed(1)} mm³, expected ${expected.toFixed(1)}`);
  };
  solid('box 10 × 20 × 30', box(10, 20, 30), 6000);
  solid('tube 20 / 10 × 5', tube(20, 10, 5), Math.PI * 75 * 5);
  solid('cylinder ⌀20 × 10', cylinder(20, 10), Math.PI * 100 * 10);
  solid('sphere ⌀20', sphere(20), (4 / 3) * Math.PI * 1000, 0.03);
  solid('cone ⌀20 × 10', cone(20, 10), (1 / 3) * Math.PI * 100 * 10);
  solid('torus ⌀20 / ⌀4', torus(20, 4), 2 * Math.PI * 10 * Math.PI * 4, 0.03);
  solid('round cup ⌀80 × 60, wall 3, floor 3', cup({ kind: 'circle', diameter: 80 }, 60, 3, 3), Math.PI * (1600 * 60 - 37 * 37 * 57));
  solid('square cup 60 × 40 × 30, wall 3, floor 3', cup({ kind: 'rect', length: 60, width: 40 }, 30, 3, 3), 60 * 40 * 30 - 54 * 34 * 27);
  const L: Pt[] = [[0, 0], [40, 0], [40, 10], [10, 10], [10, 40], [0, 40]];
  solid('L bracket with a hole in each leg', extrude(L, [circle(20, 5, 2.5, 32), circle(5, 20, 2.5, 32)], 8), (700 - 2 * Math.PI * 6.25 * 0.994) * 8);
  solid('plate with four corner holes', extrude(rect(-30, -20, 60, 40), [[-24, -14], [24, -14], [24, 14], [-24, 14]].map((c) => circle(c[0]!, c[1]!, 3, 32)), 4), (2400 - 4 * Math.PI * 9 * 0.9936) * 4);
  const bolts = Array.from({ length: 6 }, (_, i) => circle((Math.cos((i / 6) * Math.PI * 2)) * 30, (Math.sin((i / 6) * Math.PI * 2)) * 30, 3, 24));
  solid('flange with a bore and six bolt holes', extrude(circle(0, 0, 45, 96), [circle(0, 0, 10, 48), ...bolts], 6), Math.PI * (45 * 45 * 0.99946 - 100 * 0.99932 - 6 * 9 * 0.99085) * 6);

  // Flat shapes must fill with triangles that exactly cover them: no overlaps, no gaps.
  const cross = (a: Pt, b: Pt, c: Pt) => ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2;
  const fills = (outline: Pt[], holes: Pt[][]): [boolean, number] => {
    const shape = flatten(outline, holes);
    const areas = shape.triangles.map((t) => cross(t[0], t[1], t[2]));
    const net = areas.reduce((s, a) => s + a, 0);
    const sum = areas.reduce((s, a) => s + Math.abs(a), 0);
    const truth = Math.abs(signedArea(outline)) - holes.reduce((s, h) => s + Math.abs(signedArea(h)), 0);
    return [Math.abs(net - truth) < 1e-3 && Math.abs(sum - truth) < 1e-3 && areas.every((a) => a > 0), shape.triangles.length];
  };
  const { SILHOUETTES } = await import('../src/lib/cad/silhouettes');
  let shapeFailures = 0;
  for (const s of SILHOUETTES) if (!fills(s.outline, [circle(s.anchor[0], s.anchor[1], 2.5, 32)])[0]) shapeFailures++;
  if (!fills(L, [circle(20, 5, 2.5, 32), circle(5, 20, 2.5, 32)])[0]) shapeFailures++;
  if (!fills(circle(0, 0, 45, 96), [circle(0, 0, 10, 48), ...bolts])[0]) shapeFailures++;
  check('figures and plates with holes fill exactly', shapeFailures === 0, `${shapeFailures} wrong`);

  // Random jagged outlines with a scatter of holes, many times over.
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  let exact = 0;
  let tried = 0;
  let open = 0;
  for (let trial = 0; trial < 700; trial++) {
    const n = 5 + Math.floor(rnd() * 10);
    const outline: Pt[] = [];
    for (let i = 0; i < n; i++) outline.push([Math.cos((i / n) * Math.PI * 2) * (30 + rnd() * 20), Math.sin((i / n) * Math.PI * 2) * (30 + rnd() * 20)]);
    const holes: Pt[][] = [];
    const centres: Pt[] = [];
    for (let h = 0, count = 1 + Math.floor(rnd() * 5); h < count; h++) {
      const a = rnd() * Math.PI * 2;
      const d = rnd() * 16;
      const centre: Pt = [Math.cos(a) * d, Math.sin(a) * d];
      holes.push(circle(centre[0], centre[1], 1.5 + rnd() * 3, 16));
      centres.push(centre);
    }
    // Holes that touch each other or the outline are not a valid shape; skip those.
    let valid = true;
    for (let i = 0; i < holes.length && valid; i++) {
      for (let j = i + 1; j < holes.length; j++) if (Math.hypot(centres[i]![0] - centres[j]![0], centres[i]![1] - centres[j]![1]) < 9.5) valid = false;
      for (let k = 0; k < outline.length; k++) {
        const a = outline[k]!;
        const b = outline[(k + 1) % outline.length]!;
        const t = Math.max(0, Math.min(1, ((centres[i]![0] - a[0]) * (b[0] - a[0]) + (centres[i]![1] - a[1]) * (b[1] - a[1])) / ((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2)));
        if (Math.hypot(a[0] + (b[0] - a[0]) * t - centres[i]![0], a[1] + (b[1] - a[1]) * t - centres[i]![1]) < 5.5) valid = false;
      }
    }
    if (!valid) continue;
    tried++;
    if (!fills(outline, holes)[0]) continue;
    exact++;
    if (!edgeStats(extrude(outline, holes, 5)).closed) open++;
  }
  check('random outlines with holes fill exactly and come out as closed solids', exact === tried && open === 0 && tried > 200, `${exact} of ${tried} fill exactly, ${open} not closed`);

  const { writeOutline } = await import('../src/lib/trace');
  const parts = await import('../src/lib/cad/parts');
  // Each failure says which shape, at what size, and what was wrong with it.
  const wrong: string[] = [];
  for (const template of parts.TEMPLATES) {
    const numerics = template.params.filter((d) => d.type !== 'choice');
    const corners = [
      Object.fromEntries(numerics.map((d) => [d.key, d.max])),
      Object.fromEntries(numerics.map((d) => [d.key, d.min])),
      // The widest at its shortest, and so on: the meeting of two limits that each size alone misses.
      Object.fromEntries(numerics.map((d, i) => [d.key, i % 2 === 0 ? d.max : d.min])),
    ];
    const inputs: Record<string, unknown>[] = [{}, ...corners];
    // Every style of a model, at each of those sizes.
    for (const d of template.params) {
      if (d.type !== 'choice') continue;
      for (const choice of d.choices!) for (const corner of corners) inputs.push({ ...corner, [d.key]: choice.value });
    }
    const start = startingInput(template, writeOutline);
    for (const input of inputs) {
      let why = '';
      try {
        const params = parts.normalizeParams(template, { ...start, ...input });
        const mesh = parts.buildPart(template, params);
        const stats = edgeStats(mesh);
        const size = bounds(mesh).size;
        const declared = template.size(params);
        const sizeOk = declared.every((d, i) => Math.abs(d - size[i]!) < Math.max(0.6, d * 0.025));
        if (!(stats.closed && volumeMm3(mesh) > 0 && sizeOk && mesh.indices.length > 0)) {
          why = `closed ${stats.closed}, volume ${volumeMm3(mesh).toFixed(1)}, size ${size.map((v) => v.toFixed(1)).join('×')} against ${declared.map((v) => v.toFixed(1)).join('×')}`;
        }
      } catch (error) {
        why = error instanceof Error ? error.message : String(error);
      }
      if (why) wrong.push(`${template.id} at ${JSON.stringify(input)}: ${why}`);
    }
  }
  check(`all ${parts.TEMPLATES.length} templates are closed solids at their smallest, usual and largest, in every style`, wrong.length === 0, wrong.length === 0 ? '' : `${wrong.length} wrong: ${wrong.slice(0, 4).join('; ')}`);

  // The shape from a photo, at its usual size: 60 × 36 × 4 mm, with a hole of radius 6 mm through it.
  const traced = parts.TEMPLATES.find((template) => template.id === 'traced')!;
  const fromPhoto = parts.buildPart(traced, parts.normalizeParams(traced, startingInput(traced, writeOutline)));
  const sides = 32;
  // The plate less the hole, which is a 32-sided polygon rather than a true circle.
  const expected = (1000 * 600 - (sides * 100 * 100 * Math.sin((2 * Math.PI) / sides)) / 2) * (60 / 1000) ** 2 * 4;
  const photoVolume = volumeMm3(fromPhoto);
  check(
    'the shape traced from a photo is a closed solid with its hole through it',
    edgeStats(fromPhoto).closed && Math.abs(photoVolume - expected) / expected < 0.005,
    `${photoVolume.toFixed(1)} mm³, expected ${expected.toFixed(1)}; a plate without the hole would be ${(2160 * 4).toFixed(0)}`,
  );
});

await section('Geometry: files to keep and to print', async () => {
  const { edgeStats, volumeMm3 } = await import('../src/lib/cad/mesh');
  const { toBinaryStl, parseStl, looksLikeStl } = await import('../src/lib/cad/stl');
  const { to3mf } = await import('../src/lib/cad/threeMf');
  const { toStep, groupCoplanar } = await import('../src/lib/cad/step');
  const { TEMPLATES, normalizeParams, buildPart } = await import('../src/lib/cad/parts');
  const { writeOutline } = await import('../src/lib/trace');

  // A CAD kernel reads the STEP back. It is a development-only dependency; without it this part is skipped.
  type Kernel = { ReadStepFile(bytes: Uint8Array, arg: null): { success: boolean; meshes: { attributes: { position: { array: number[] } }; index: { array: number[] } }[] } };
  let kernel: Kernel | null = null;
  try {
    const require = createRequire(import.meta.url);
    const loader = require('occt-import-js');
    kernel = (await loader({ locateFile: (name: string) => path.join(process.cwd(), 'node_modules', 'occt-import-js', 'dist', name) })) as Kernel;
  } catch {
    console.log('        (occt-import-js is not installed: STEP files are not read back)');
  }
  /** The solid volume of everything the kernel read, which is what the STEP file describes. */
  const kernelVolume = (result: ReturnType<Kernel['ReadStepFile']>): number => {
    let total = 0;
    for (const part of result.meshes) {
      total += volumeMm3({ positions: new Float32Array(part.attributes.position.array), indices: new Uint32Array(part.index.array) });
    }
    return total;
  };

  let wrong = 0;
  let stepRead = 0;
  for (const template of TEMPLATES) {
    const mesh = buildPart(template, normalizeParams(template, startingInput(template, writeOutline)));
    const volume = volumeMm3(mesh);
    const stl = toBinaryStl(mesh, template.label);
    const back = parseStl(stl);
    const archive = unzipSync(to3mf(mesh, { name: template.label, color: '#ff7a45' }));
    const model = new TextDecoder().decode(archive['3D/3dmodel.model']);
    const triangles = (model.match(/<triangle /g) ?? []).length;
    const step = toStep(mesh, template.label);
    const faces = (step.match(/ADVANCED_FACE\(/g) ?? []).length;
    const groups = groupCoplanar(mesh).length;
    let stepOk = true;
    if (kernel) {
      const result = kernel.ReadStepFile(new TextEncoder().encode(step), null);
      stepOk = result.success && result.meshes.length >= 1 && Math.abs(kernelVolume(result) - volume) / volume < 1e-4;
      if (stepOk) stepRead++;
    }
    const ok = looksLikeStl(stl) && !!back && edgeStats(back).closed && Math.abs(volumeMm3(back) - volume) / volume < 1e-4 && triangles === mesh.indices.length / 3 && faces === groups && stepOk && step.startsWith('ISO-10303-21;');
    if (!ok) wrong++;
  }
  check(`STL, 3MF and STEP come out right for all ${TEMPLATES.length} templates`, wrong === 0, `${wrong} wrong, ${stepRead} STEP files read back by a CAD kernel`);

  const { toAsciiStl } = await import('../src/lib/cad/stl');
  const mesh = buildPart(TEMPLATES[0]!, normalizeParams(TEMPLATES[0]!, {}));
  check('text STL is read back too', (() => { const back = parseStl(new TextEncoder().encode(toAsciiStl(mesh, 'x'))); return !!back && Math.abs(volumeMm3(back) - volumeMm3(mesh)) / volumeMm3(mesh) < 1e-4; })());

  const packed = new DataView(packMesh(mesh));
  check('the viewer format carries the header and every number', packed.getUint32(0, true) === 0x50524d31 && packed.getUint32(4, true) === mesh.positions.length / 3 && packed.getUint32(8, true) === mesh.indices.length / 3 && packed.byteLength === 12 + mesh.positions.length * 4 + mesh.indices.length * 4);
});

await section('Geometry: pictures of layers', async () => {
  const { cylinder, tube, box } = await import('../src/lib/cad/primitives');
  const round = sliceLoops(cylinder(20, 10), 5);
  const hollow = sliceLoops(tube(20, 10, 5), 2.5);
  const square = sliceLoops(box(10, 10, 10), 5);
  check('a cut through a cylinder is one closed loop', round.length === 1 && round[0]!.length >= 32, `${round.length} loop, ${round[0]?.length} corners`);
  check('a cut through a tube is the outside and the hole', hollow.length === 2 && hollow.every((loop) => loop.length >= 32));
  check('a cut through a box is one loop along its four sides', square.length === 1 && square[0]!.length >= 4 && square[0]!.every(([x, y]) => Math.abs(Math.abs(x) - 5) < 1e-6 || Math.abs(Math.abs(y) - 5) < 1e-6), `${square.length} loop, ${square[0]?.length} corners`);
  check('the loops are the right size', round[0]!.every(([x, y]) => Math.abs(Math.hypot(x, y) - 10) < 0.02));
  const pictureOf = layerStackSvg(cylinder(20, 40), { width: 240, layers: 18, id: 'selftest' });
  const paths = (pictureOf.markup.match(/<path /g) ?? []).length;
  check('a picture has one outline per layer, a shadow and a top face', paths === 20 && pictureOf.viewBox === '0 0 240 252.0', `${paths} paths`);
  check('the build-up sets a delay on each layer', (layerStackSvg(cylinder(20, 40), { width: 240, layers: 6, animate: true, id: 'a' }).markup.match(/--d:/g) ?? []).length === 7);
  check('the picture is small', pictureOf.markup.length < 9000, `${pictureOf.markup.length} characters`);
});

// --- Rules and prices ----------------------------------------------------------

await section('Content rules', async () => {
  type Outcome = 'ok' | 'blocked' | 'flagged';
  const cases: [string, Outcome][] = [
    ['Replacement knob for my kitchen mixer', 'ok'],
    ['A mount for my AR-15 lower receiver', 'blocked'],
    ['brake caliper bracket for a honda civic', 'blocked'],
    ['custom 1911 pistol grip', 'blocked'],
    ['suppressor for my rifle', 'blocked'],
    ['airbag cover for a 2014 ford', 'blocked'],
    ['car seat buckle part', 'blocked'],
    ['climbing carabiner', 'blocked'],
    ['insulin pump clip', 'blocked'],
    ['a tooth retainer', 'blocked'],
    ['fake id card', 'blocked'],
    ['gas regulator valve knob', 'blocked'],
    ['a shelf bracket for my garage', 'flagged'],
    ['kitchen knife handle', 'flagged'],
    ['a pikachu figure for my desk', 'flagged'],
    ['lego replacement part', 'flagged'],
    ['replacement lawn mower height adjustment knob', 'ok'],
    ['coffee machine drip tray', 'ok'],
    ['drawer handle for ikea dresser', 'ok'],
    ['a bracket for my bicycle water bottle', 'ok'],
    ['bike brake lever', 'blocked'],
    ['vacuum cleaner hose adapter', 'ok'],
    ['washing machine door handle', 'ok'],
    ['playmobil replacement sword', 'blocked'],
    ['controller thumbstick for playstation', 'ok'],
    ['A part for my Brakes', 'blocked'],
    ['a bracket that holds a person up on a zip line', 'flagged'],
  ];
  let wrong = 0;
  for (const [text, expected] of cases) {
    const result = checkRules(text);
    const got: Outcome = result.blocked ? 'blocked' : result.flagged.length ? 'flagged' : 'ok';
    if (got !== expected) wrong++;
  }
  check('everyday parts pass, weapons and safety parts are refused, maybes are flagged', wrong === 0, `${wrong} wrong of ${cases.length}`);
  check('a refused request says why in plain words', !!checkRules('a gun').blocked?.explanation.startsWith('We do not'));
  check('the limits people must know are written down', RULES_TEXT.fit.length >= 8 && SAFETY_USES.length === 5 && RULES_TEXT.fit.some(([name]) => name === 'Strength') && RULES_TEXT.fit.some(([name]) => name === 'Heat'));
});

await section('Prices and settings', async () => {
  const shape = { volumeCm3: 10, areaCm2: 80, heightMm: 40 };
  const q = quote({ shape, material: 'pla', quantity: 2, custom: true, pricing: DEFAULT_PRICING });
  const grams = estimateGrams(shape, 'pla');
  const atLeastItem = q.perItemCents >= DEFAULT_PRICING.minItemCents;
  check('the parts of a price add up to the total', q.subtotalCents === q.perItemCents * 2 + DEFAULT_PRICING.setupFeeCents + DEFAULT_PRICING.designFeeCents && q.materialCents === Math.round(grams * MATERIALS.pla.pricePerGramCents) && atLeastItem);
  check('the lines shown to the buyer add up too', q.lines.reduce((s, line) => s + line.amountCents, 0) === q.subtotalCents);
  check('a shop item carries no design fee', quote({ shape, material: 'pla', quantity: 1, custom: false, pricing: DEFAULT_PRICING }).designCents === 0);
  check('shipping is free from a threshold', shippingFor(5999, DEFAULT_PRICING) === DEFAULT_PRICING.shippingFlatCents && shippingFor(6000, DEFAULT_PRICING) === 0);

  const before = await getSettings();
  const saved = await saveSettings({ ...before, pricing: { ...before.pricing, machineHourCents: 250, shippingFreeOverCents: null }, materials: before.materials.map((m) => (m.id === 'petg' ? { ...m, pricePerGramCents: 9 } : m)) });
  check('settings survive being saved and read back', saved.pricing.machineHourCents === 250 && saved.pricing.shippingFreeOverCents === null && pricePerGram(await getSettings(), 'petg') === 9);
  const { normalizeSettings, offeredMaterials } = await import('../src/lib/settings');
  const halfEdited = normalizeSettings({ pricing: { machineHourCents: 'abc', setupFeeCents: -5 }, leadDays: 0 });
  check('nonsense in a half-edited row falls back to the defaults', halfEdited.pricing.machineHourCents === DEFAULT_PRICING.machineHourCents && halfEdited.pricing.setupFeeCents === DEFAULT_PRICING.setupFeeCents && halfEdited.leadDays === 1);
  const custom = priced(await getSettings(), { shape, material: 'petg', quantity: 1, custom: false, perOrderFees: false });
  check("the shop's own price per gram is what is charged", custom.materialCents === Math.round(estimateGrams(shape, 'petg') * 9));
  check('a disabled material is not offered', offeredMaterials(await getSettings()).every((m) => m.id !== 'pa_cf'));
  await saveSettings(before);

  check('measurements read mm, cm and inches', parseLengthMm('25.4') === 25.4 && parseLengthMm('1', 'in') === 25.4 && parseLengthMm('2,5', 'cm') === 25 && parseLengthMm('') === null && parseLengthMm('abc') === null && formatMm(25.4, 'in') === '1');
  check('money is shown with cents', formatMoney(3040) === '$30.40' && formatMoney(0) === '$0.00');
  check('a tracking link carries the number and nothing else', trackingLink('usps', '9400 1112 0123', null)?.includes('9400%201112%200123') && cleanTrackingNumber('9400<script>') === '9400script');
});

// --- Files ---------------------------------------------------------------------

await section('Files', async () => {
  const good = checkFile('image', 'photo.jpg', new Uint8Array(PIXEL));
  const fake = checkFile('image', 'photo.jpg', new TextEncoder().encode('<html>not a picture</html>'));
  const renamed = checkFile('image', 'photo.png', new Uint8Array(PIXEL));
  const tooBig = checkFile('model', 'part.stl', new Uint8Array(FILE_LIMITS.model + 1));
  check('a real picture is accepted and named by what it is', good.ok && good.mime === 'image/png' && renamed.ok && renamed.mime === 'image/png');
  check('something that is not a picture is refused', !fake.ok);
  check('a file over the limit is refused without reading it all', !tooBig.ok && tooBig.error.includes('too large'));

  const stored = await saveFile({ kind: 'image', name: '../../etc/passwd.png', bytes: new Uint8Array(PIXEL), uploaderId: buyer.id, ownerId: buyer.id });
  check('a dangerous file name is made safe', !stored.name.includes('/') && !stored.name.includes('..'), stored.name);
  const meta = (await fileMeta(stored.id))!;
  check('who may see a file: its owner, any maker, everyone when public, nobody else', canReadFile(buyer, meta) && canReadFile(maker, meta) && !canReadFile(stranger, meta) && !canReadFile(null, meta) && canReadFile(stranger, { ...meta, isPublic: true }) && !canReadFile({ ...buyer, bannedAt: new Date().toISOString() }, meta));
  const hidden = await (async () => { const db2 = await db.getDb(); await db2.query('update files set content = null where id = $1', [stored.id]); return fileMeta(stored.id); })();
  check('an unfinished upload is not a file yet', hidden === null);
});

// --- The shop ------------------------------------------------------------------

await section('The shop', async () => {
  const products = await catalog.listProducts();
  const vase = await catalog.getProduct('fluted-vase');
  const settings = await getSettings();
  check('the catalog is filled on first use', products.length >= 26 && !!vase);
  const line = vase ? orders.priceLine(vase, { material: 'petg', color: 'blue', scale: 1.25 }, settings) : null;
  check('a product is priced by the server from its measurements', !!line && line.unitCents > 0 && line.options.material === 'petg' && line.resolved.scale === 1.25 && line.unitCents === priced(settings, { shape: line.resolved.facts, material: 'petg', quantity: 1, custom: false, perOrderFees: false }).perItemCents);
  check('a scale outside the range is brought back inside', catalog.normalizeOptions(vase!, { scale: 99 }).scale === vase!.scaleMax && catalog.normalizeOptions(vase!, { scale: 0.01 }).scale === vase!.scaleMin);
  check('a material the product does not come in is swapped for one it does', catalog.normalizeOptions(vase!, { material: 'tpu' }).material !== 'tpu' && catalog.normalizeOptions(vase!, { material: 'petg' }).material === 'petg');
  check('the summary says what was chosen', !!line && catalog.describeOptions(line.resolved, line.options).startsWith('PETG · Blue · 125% · '));
  const byId = await catalog.getProductById(vase!.id);
  check('a product can be found by id', byId?.slug === 'fluted-vase' && (await catalog.getProductById('not-an-id')) === null);
});

// --- Orders --------------------------------------------------------------------

await section('A custom request, from asking to delivery', async () => {
  const photos = [await picture('front.jpg', buyer.id), await picture('side.jpg', buyer.id), await picture('in-place.jpg', buyer.id)];
  const ask = {
    type: 'part',
    title: 'Dishwasher rack clip',
    description: 'The small clip that holds the upper spray arm on the rack. The original snapped where the arm rests. It is not load-bearing: the arm simply lies in it.',
    files: photos.map((p) => p.id),
    angles: ['In place, showing what it fits into', 'Front', 'Left side'],
    rulerConfirmed: true,
    measurements: '22 mm long, 9 mm wide, 11 mm tall. The arm rests in a groove 6.5 mm wide. It clips onto a rod 4.8 mm across.',
    use: 'Holds the upper spray arm of a Bosch dishwasher; it clips onto the rack rod.',
    heat: 'warm',
    load: 'light',
    safetyConfirmed: true,
    safetyUses: [],
    shape: 'clip',
    params: {},
    quantity: 2,
    material: 'petg',
    color: 'white',
  };

  const refused = [
    ['weapons are refused', { ...ask, title: 'AR-15 magazine' }],
    ['safety parts are refused', { ...ask, title: 'Brake caliper bracket' }],
    ['a use that could hurt someone is refused', { ...ask, safetyUses: ['vehicle'] }],
    ['the safety declaration has to be ticked', { ...ask, safetyConfirmed: false }],
    ['a part needs several photos', { ...ask, files: photos.slice(0, 2).map((p) => p.id) }],
    ['a part needs the ruler in frame', { ...ask, rulerConfirmed: false }],
    ['a part needs real measurements', { ...ask, measurements: 'small' }],
    ['a part needs to know about heat and load', { ...ask, load: '' }],
    ['someone else\'s photos do not count', { ...ask, files: [(await picture('not-yours.jpg', stranger.id)).id, photos[0]!.id, photos[1]!.id] }],
    ['a description is needed', { ...ask, description: 'clip please' }],
  ] as const;
  for (const [name, input] of refused) {
    const result = await orders.createCustomOrder(buyer, input as unknown as Record<string, unknown>);
    check(name, !result.ok, result.ok ? '' : result.error);
  }

  const created = await orders.createCustomOrder(buyer, ask);
  check('a good request becomes an order', created.ok, created.ok ? '' : created.error);
  if (!created.ok) return;
  let order = created.order;
  check('it starts as Submitted and unpaid', order.status === 'submitted' && order.paymentStatus === 'unpaid' && order.kind === 'custom');
  check('it gets a number people can quote', order.number >= 1001);
  check('it carries what was asked, with the photos', order.request?.measurements.includes('22 mm') && order.request?.files.length === 3 && order.request?.type === 'part' && order.buyerName === 'Bea Buyer');
  check('the draft model is its first design version', (await designs.listDesigns(order.id)).length === 1 && (await designs.listDesigns(order.id))[0]?.by === 'buyer');
  const estimate = order.breakdown.estimate;
  check('there is an instant estimate from the draft model', !!estimate && estimate.basis === 'model' && estimate.totalCents === estimate.itemsCents + estimate.shippingCents && estimate.grams > 0 && estimate.validUntil > order.createdAt);
  check('the estimate has the design fee in it', !!estimate && estimate.itemsCents === estimate.perItemCents * 2 + (await getSettings()).pricing.setupFeeCents + (await getSettings()).pricing.designFeeCents);
  const thread = await chat.threadByOrder(order.id);
  check('a conversation is opened with the request in it', !!thread && (await chat.listMessages(thread.id)).length === 1 && (await chat.listMessages(thread.id))[0]?.fromBuyer === true);
  check('the buyer and every maker are told', (await unreadCount(buyer.id)) >= 1 && (await unreadCount(maker.id)) >= 1 && recentEmails().some((e) => e.subject.includes('Request')));
  const events = await orders.listEvents(order.id, 'maker');
  check('the maker sees a private note about what to look at', events.some((e) => e.internal) && (await orders.listEvents(order.id, 'buyer')).every((e) => !e.internal));

  // The buyer cannot pay for what has not been approved.
  const early = await orders.approveDesign(order.id, null, buyer.id);
  check('there is nothing to approve before the maker quotes', !early.ok);
  const strangerTries = await orders.orderFor(stranger, order.id);
  const makerSees = await orders.orderFor(maker, order.id);
  check('only its buyer and a maker can see the order', strangerTries === null && !!makerSees && (await orders.findOrderFor(buyer, String(order.number)))?.id === order.id);

  order = done(await orders.startDesigning(order.id, maker.id));
  check('the maker starting work moves it to Designing', order.status === 'designing');
  order = done(await orders.startDesigning(order.id, maker.id));
  check('saying it again changes nothing', order.status === 'designing');

  const quoted = await orders.setQuote(order.id, { itemsCents: 0, note: 'too cheap' }, maker.id);
  check('a price of nothing is refused', !quoted.ok);
  const quoteResult = await orders.setQuote(order.id, { itemsCents: 2450, note: 'PETG, printed in the strong direction. The groove is 6.7 mm so the arm slides.' , design: { by: 'maker', shape: 'clip', params: {}, note: 'Thickened where it snapped.' } }, maker.id);
  check('the maker\'s price moves it to Awaiting approval', quoteResult.ok && quoteResult.order.status === 'awaiting_approval', quoteResult.ok ? '' : quoteResult.error);
  if (!quoteResult.ok) return;
  order = quoteResult.order;
  const price = orders.currentPrice(order);
  check('the maker\'s price replaces the estimate, shipping included', !price.isEstimate && price.itemsCents === 2450 && price.totalCents === 2450 + (await getSettings()).pricing.shippingFlatCents && order.totalCents === price.totalCents && order.quoteNote?.includes('PETG'));
  const versions = await designs.listDesigns(order.id);
  check('the design sent with the price is the second version, by the maker', versions.length === 2 && versions[1]?.by === 'maker' && order.breakdown.final?.designId === versions[1]?.id);
  check('the buyer is told the design and price are ready', (await listNotifications(buyer.id, 5)).some((n) => n.title.includes('design and price ready')));

  const stale = await orders.approveDesign(order.id, versions[0]!.id, buyer.id);
  check('an older version of the design cannot be approved', !stale.ok);
  const notYours = await orders.approveDesign(order.id, versions[1]!.id, stranger.id);
  check('someone else cannot approve it', !notYours.ok);
  const approved = await orders.approveDesign(order.id, versions[1]!.id, buyer.id);
  check('the buyer approves the design and the price', approved.ok && approved.order.approvedDesignId === versions[1]!.id && !!approved.order.approvedAt);
  check('approving again is refused', !(await orders.approveDesign(order.id, versions[1]!.id, buyer.id)).ok);

  order = (await orders.markPaid(order.id, { demo: true }))!;
  check('payment puts it in the print queue', order.paymentStatus === 'paid' && order.status === 'queued' && !!order.paidAt);
  const eventsAfterPay = await orders.listEvents(order.id, 'buyer');
  check('the timeline says it was paid, and how', eventsAfterPay.some((e) => e.title === 'Paid (demo)') && eventsAfterPay.some((e) => e.status === 'queued'));
  const again = await orders.markPaid(order.id, { demo: true });
  check('the same payment arriving twice changes nothing', again?.paidAt === order.paidAt && (await orders.listEvents(order.id, 'buyer')).filter((e) => e.title === 'Paid (demo)').length === 1);

  const oldDesign = await designs.getDesign(versions[1]!.id);
  const exported = oldDesign ? await designs.exportDesign(oldDesign, 'step', { ownerId: buyer.id, byUserId: maker.id, color: 'white', material: 'petg' }) : null;
  const exportedAgain = oldDesign ? await designs.exportDesign(oldDesign, 'step', { ownerId: buyer.id, byUserId: maker.id, color: 'white', material: 'petg' }) : null;
  check('the design can be had as a STEP file, made once and kept', !!exported && exported.file.name.endsWith('.step') && new TextDecoder().decode(exported.bytes).startsWith('ISO-10303-21;') && exportedAgain?.file.fileId === exported.file.fileId);
  const stl = oldDesign ? await designs.exportDesign(oldDesign, 'stl', { ownerId: buyer.id, byUserId: maker.id, color: 'white', material: 'petg' }) : null;
  check('and as an STL for printing', !!stl && stl.file.name.endsWith('.stl') && checkFile('model', stl.file.name, stl.bytes).ok);

  order = done(await orders.setStatus(order.id, 'printing', maker.id));
  check('the maker moves it to Printing', order.status === 'printing');
  check('only its buyer or a maker can act on it', !(await orders.markDelivered(order.id, stranger.id)).ok);
  check('it cannot be cancelled outright once printing', !orders.cancelTerms(order).ok && !(await orders.cancelOrder(order.id, { byUserId: buyer.id, byMaker: false })).ok);
  check('it cannot jump back past the queue', !(await orders.setStatus(order.id, 'submitted', maker.id)).ok && !(await orders.setStatus(order.id, 'delivered', maker.id)).ok);

  order = done(await orders.setStatus(order.id, 'quality_check', maker.id));
  check('then to Quality check', order.status === 'quality_check');
  const noNumber = await orders.markShipped(order.id, { carrier: 'usps', number: '12' }, maker.id);
  check('shipping needs a real tracking number', !noNumber.ok);
  const shipped = await orders.markShipped(order.id, { carrier: 'usps', number: '9400 1112 0123 4567 8901 23' }, maker.id);
  check('the maker marks it shipped with a carrier and a number', shipped.ok && shipped.order.status === 'shipped' && shipped.order.carrier === 'usps' && shipped.order.trackingNumber === '9400 1112 0123 4567 8901 23' && shipped.order.trackingUrl?.includes('usps.com'));
  check('the buyer gets the tracking number by email', recentEmails().some((e) => e.subject.toLowerCase().includes('shipped') && e.text.includes('9400 1112 0123 4567 8901 23')));
  order = done(shipped);

  order = done(await orders.markDelivered(order.id, buyer.id));
  check('the buyer confirms it arrived', order.status === 'delivered' && !!order.deliveredAt);

  const refund = await orders.refundOrder(order.id, { amountCents: 500, reason: 'A small allowance for the rough top surface.' }, maker.id);
  check('the maker can return part of the money', refund.ok && refund.order.paymentStatus === 'partially_refunded' && orders.refundedCents(refund.order) === 500);
  const tooMuch = await orders.refundOrder(order.id, { amountCents: order.totalCents, reason: 'again' }, maker.id);
  check('no more than was paid can come back', !tooMuch.ok);
});

await section('A request that does not go ahead', async () => {
  const settings = await getSettings();
  const made = await orders.createCustomOrder(buyer, {
    type: 'fun',
    title: 'Octopus planter',
    description: 'A small octopus-shaped plant pot for a succulent, about 8 cm tall, in teal.',
    safetyConfirmed: true,
    size: { length: 80, width: 80, height: 80 },
    material: 'pla',
    color: 'sky',
  });
  check('a fun request needs no photos or measurements', made.ok, made.ok ? '' : made.error);
  if (!made.ok) return;
  const order = made.order;
  check('with no model, the estimate comes from the size given', order.breakdown.estimate?.basis === 'size' && order.breakdown.estimate.totalCents > settings.pricing.designFeeCents + settings.pricing.setupFeeCents && order.request?.size?.height === 80);
  const terms = orders.cancelTerms(order);
  check('an unpaid request can be cancelled with nothing to return', terms.ok && terms.refundCents === 0);
  const cancelled = await orders.cancelOrder(order.id, { byUserId: buyer.id, byMaker: false, reason: 'Found the original after all.' });
  check('it is cancelled, with the reason on it', cancelled.ok && cancelled.order.status === 'cancelled' && cancelled.order.cancelReason === 'Found the original after all.' && !!cancelled.order.cancelledAt);
  const cancelledOrder = done(cancelled);
  check('a cancelled order cannot move on', !(await orders.setStatus(cancelledOrder.id, 'designing', maker.id)).ok);
  const late = await orders.markPaid(cancelledOrder.id, { demo: true });
  check('a payment that lands on a cancelled order goes straight back', late?.paymentStatus === 'refunded' && orders.refundedCents(late!) === late!.totalCents);
});

await section('A shop order', async () => {
  const settings = await getSettings();
  const vase = (await catalog.getProduct('fluted-vase'))!;
  const knob = (await catalog.getProduct('ribbed-knob'))!;
  const shipTo = { name: 'Bea Buyer', line1: '12 Elm Street', line2: 'Apt 3', city: 'Springfield', region: 'IL', postalCode: '62704', country: 'US' };
  const lines = [
    { productId: vase.id, quantity: 2, options: { material: 'petg', color: 'blue', scale: 1.2 } },
    { productId: knob.id, quantity: 1, options: { material: 'pla', color: 'orange', scale: 1 } },
  ];
  const expected = lines.map((line) => orders.priceLine((line.productId === vase.id ? vase : knob)!, line.options, settings).unitCents * line.quantity).reduce((a, b) => a + b, 0);

  check('an empty cart is refused', !(await orders.createProductOrder(buyer, { lines: [], shipTo })).ok);
  const noAddress = await orders.createProductOrder(buyer, { lines, shipTo: { ...shipTo, postalCode: '' } });
  check('an address is needed, and the missing part is named', !noAddress.ok && noAddress.field === 'postalCode');
  const farAway = await orders.createProductOrder(buyer, { lines, shipTo: { ...shipTo, country: 'ZZ' } });
  check('the country has to be on the list', !farAway.ok && farAway.field === 'country');
  const gone = await orders.createProductOrder(buyer, { lines: [{ productId: '00000000-0000-4000-8000-000000000000', quantity: 1, options: {} }], shipTo });
  check('an item that is no longer sold is refused', !gone.ok);

  const made = await orders.createProductOrder(buyer, { lines, shipTo, note: 'Please leave it with the neighbour.' });
  check('the order is made', made.ok, made.ok ? '' : made.error);
  if (!made.ok) return;
  const order = made.order;
  check('every line is priced by the server, not by the browser', order.items.length === 2 && order.items.reduce((sum, item) => sum + item.unitCents * item.quantity, 0) === expected && order.items.every((item) => item.unitCents > 0 && item.summary.includes('×')));
  check('the setup fee and shipping are added once', order.subtotalCents === expected + settings.pricing.setupFeeCents && order.totalCents === order.subtotalCents + shippingFor(order.subtotalCents, settings.pricing));
  check('the address, the note and the email are on it', order.shipTo?.postalCode === '62704' && order.noteToMaker?.includes('neighbour') && order.email === buyer.email && order.title === '3 items');

  const tampered = await orders.createProductOrder(buyer, { lines: lines.map((line) => ({ ...line, unitCents: 1, priceCents: 1 })), shipTo });
  check('a price sent from the browser is ignored', tampered.ok && tampered.order.totalCents === order.totalCents);

  const paid = await orders.markPaid(order.id, { demo: true });
  check('a paid shop order goes straight to the queue', paid?.status === 'queued' && paid.paymentStatus === 'paid');
  const unpaidCopy = await orders.createProductOrder(buyer, { lines, shipTo });
  const unpaidEvents = await orders.listEvents(done(unpaidCopy).id, 'buyer');
  check('an unpaid order is not announced as work', unpaidEvents.length === 1 && unpaidEvents[0]?.title === 'Order placed');

  const cancelled = await orders.cancelOrder(order.id, { byUserId: buyer.id, byMaker: false });
  check('cancelling before printing returns everything that was paid', cancelled.ok && cancelled.order.status === 'cancelled' && cancelled.order.paymentStatus === 'refunded' && orders.refundedCents(cancelled.order) === order.totalCents);
  const closed = await orders.cancelOrder(order.id, { byUserId: buyer.id, byMaker: false });
  check('cancelling a cancelled order changes nothing', closed.ok && cancelled.ok && closed.order.cancelledAt === cancelled.order.cancelledAt);

  const counts = await orders.orderCounts();
  check('the maker\'s counts add up', Object.values(counts).reduce((a, b) => a + b, 0) === (await sql.query('select count(*)::int as n from orders')).rows[0]!.n);
  const makerList = await orders.listOrdersForMakers();
  check('the maker can list every order, newest work first', makerList.length >= 5 && makerList.some((o) => o.buyerName === 'Bea Buyer'));
  const mine = await orders.listOrdersForBuyer(buyer.id);
  check('the buyer sees only their own', mine.length >= 4 && mine.every((o) => o.buyerId === buyer.id));
});

await section('Printing: a job from the queue to the printer and back', async () => {
  const printers = await import('../src/lib/printers');
  const jobs = await import('../src/lib/jobs');
  const profiles = await import('../src/lib/profiles');
  const { acceptReports } = await import('../src/lib/bridge-reports');
  const { bedCheck, cleanReport } = printers;
  const stranger = { id: 'brg_stranger', name: 'Somewhere else' };
  const someone = { id: crypto.randomUUID(), role: 'buyer' as const, bannedAt: null };

  // --- The printer and the bridge that speaks for it -----------------------------------
  const made = await printers.createBridgeToken('Workshop PC');
  const bridge = await printers.bridgeByToken(made.secret, 'an-ip-hash');
  check('a bridge token opens its connection', bridge?.id === made.token.id && bridge?.name === 'Workshop PC');
  check('and a wrong token opens nothing', (await printers.bridgeByToken(made.secret + 'x', null)) === null);
  const printer = await printers.addPrinter({ name: 'Bench printer', kind: 'simulator', model: 'Sim 300', bedMm: { x: 220, y: 220, z: 250 }, nozzleMm: 0.4, materials: ['pla', 'petg'] }, bridge!.id);
  check('a printer starts as offline, and only its own bridge speaks for it', printer.state === 'offline' && printers.bridgeServes(printer, bridge!) && !printers.bridgeServes(printer, stranger));
  const unnamed = printers.cleanPrinter({});
  const checked = printers.cleanPrinter({ name: '  ', kind: 'simulator', bedMm: { x: 10, y: 220, z: 250 }, nozzleMm: 9 }, printer);
  check('what the maker types about a printer is checked', !unnamed.ok && checked.ok && checked.value.name === 'Bench printer' && checked.value.bedMm.x === 220 && checked.value.nozzleMm === 0.4);

  // --- Jobs from an order ------------------------------------------------------------------
  const vase = (await catalog.getProduct('fluted-vase'))!;
  const shipTo = { name: 'Bea Buyer', line1: '12 Elm Street', line2: '', city: 'Springfield', region: 'IL', postalCode: '62704', country: 'US' };
  const order = done(await orders.createProductOrder(buyer, { lines: [{ productId: vase.id, quantity: 2, options: { material: 'petg', color: 'blue', scale: 0.6 } }], shipTo }));
  const profile = profiles.defaultProfile(await profiles.listProfiles(), 'petg')!;
  check('profiles for every material are there from the start', !!profile && profile.material === 'petg' && (await profiles.listProfiles()).length >= 7);

  const unpaid = await jobs.createJobs({ orderId: order.id, printerId: printer.id, profileId: profile.id }, maker.id);
  check('an order has to be paid for before it is printed', !unpaid.ok);
  await orders.markPaid(order.id, { demo: true });
  const created = await jobs.createJobs({ orderId: order.id, printerId: printer.id, profileId: profile.id, note: 'Blue, as asked.' }, maker.id);
  check('a paid order becomes one job for each copy, each with its own model file', created.ok && created.jobs.length === 2 && created.jobs.every((j) => j.status === 'pending' && j.modelFileId && j.printerId === printer.id && j.profileId === profile.id && j.note === 'Blue, as asked.'));
  if (!created.ok) return;
  const [job, copy] = created.jobs as [import('../src/lib/jobs').Job, import('../src/lib/jobs').Job];
  check('the same order cannot be queued twice', !(await jobs.createJobs({ orderId: order.id }, maker.id)).ok);

  // --- Two separate yeses ---------------------------------------------------------------------
  check('a job cannot start before it is approved', !(await jobs.startJob(job.id, maker.id)).ok);
  await jobs.assignJob(copy.id, { printerId: printer.id, profileId: null }, maker.id);
  check('approving needs a profile, or the name of a G-code file already on the printer', !(await jobs.approveJob(copy.id, maker.id)).ok);
  await jobs.assignJob(copy.id, { profileId: profile.id }, maker.id);
  const approved = await jobs.approveJob(job.id, maker.id);
  check('the first yes: the maker approves the job, and it keeps the settings it was approved with', approved.ok && approved.job.status === 'approved' && approved.job.settings?.nozzleTempC === profile.settings.nozzleTempC && approved.job.settings?.bedTempC === profile.settings.bedTempC);
  check('approving twice changes nothing', !(await jobs.approveJob(job.id, maker.id)).ok);

  // --- And a printer that is ready ----------------------------------------------------------------
  check('a printer that has not answered cannot be started on', bedCheck((await printers.printerById(printer.id))!).blocking !== null);
  await printers.applyReport((await printers.printerById(printer.id))!, cleanReport({ state: 'printing' }));
  check('a printer busy with something else cannot be started on', bedCheck((await printers.printerById(printer.id))!).blocking?.includes('another print') === true);
  await printers.applyReport((await printers.printerById(printer.id))!, { state: 'idle', detail: { nozzleC: 24, bedC: 24 } });
  const noCamera = bedCheck((await printers.printerById(printer.id))!);
  check('with no fresh camera picture it can be started, with a word to look at the bed first', noCamera.blocking === null && noCamera.note !== null);
  const started = await jobs.startJob(job.id, maker.id);
  check('the second yes: the bed is confirmed and the start is put before the bridge', started.ok && started.job.status === 'approved' && !!started.job.bedConfirmedAt);
  check('a job is only started once', !(await jobs.startJob(job.id, maker.id)).ok);

  // --- The bridge's side --------------------------------------------------------------------------
  check('another bridge is handed nothing', (await acceptReports(stranger, [])).commands.length === 0);
  check('and is told that this printer is not its business', (await acceptReports(stranger, [{ printer: printer.id, state: 'idle' }])).unknown.join() === printer.id);
  const first = await acceptReports(bridge!, []);
  const command = first.commands[0];
  check('the bridge is handed the start, with everything it needs to slice', first.commands.length === 1 && command?.type === 'start' && (command.payload.model as { url: string }).url === `/api/bridge/model?job=${job.id}` && (command.payload.settings as import('../src/lib/profiles').SliceSettings).nozzleTempC === profile.settings.nozzleTempC && (command.payload.printer as { nozzleMm: number }).nozzleMm === 0.4);
  check('and only once', (await acceptReports(bridge!, [])).commands.length === 0);

  await jobs.commandResult(command!.id, false, 'The printer refused the file.');
  let now = await jobs.jobById(job.id);
  check('a start the printer refused puts the job back to approved, with the reason', now?.status === 'approved' && now?.bedConfirmedAt === null && now?.error?.includes('refused the file'));
  check('and raises an alert', (await printers.listAlerts()).some((a) => a.kind === 'print_failed' && a.jobId === job.id && !a.resolvedAt));
  await jobs.commandResult(command!.id, true, null);
  check('a command answered twice changes nothing', (await jobs.jobById(job.id))?.status === 'approved');
  await printers.resolveAlerts({ kinds: ['print_failed'] });
  await jobs.startJob(job.id, maker.id);
  const taken = (await acceptReports(bridge!, [])).commands[0]!;
  await jobs.commandResult(taken.id, true, null);
  now = await jobs.jobById(job.id);
  check('a start the printer took puts the job in Starting', now?.status === 'dispatched' && !!now?.dispatchedAt);

  // --- Reports ------------------------------------------------------------------------------------------
  const printing = await acceptReports(bridge!, [{ printer: printer.id, state: 'printing', detail: { nozzleC: 240, nozzleTargetC: 240, bedC: 80, progress: 4, etaSeconds: 3600, layer: 12, totalLayers: 300 }, event: { type: 'started' } }]);
  now = await jobs.jobById(job.id);
  check('the bridge saying the print began moves the job and the order to Printing', now?.status === 'printing' && now?.layer === 12 && now?.totalLayers === 300 && now?.progress === 4 && (await orders.orderById(order.id))?.status === 'printing');
  check('the printer is shown as printing', (await printers.printerById(printer.id))?.jobId === job.id && (await printers.printerById(printer.id))?.state === 'printing');
  check('while it prints, the bridge keeps a timelapse picture now and then and a camera picture more often', printing.timelapse[printer.id] === 15 && printing.snapshots[printer.id] === 15);

  // That the dashboard is open is kept in the database, so every copy of the server on a hosted shop can see it.
  const { noteDashboardVisit } = await import('../src/lib/bridge');
  await noteDashboardVisit();
  const watched = await acceptReports(bridge!, [{ printer: printer.id, state: 'printing', detail: { progress: 4 } }]);
  check('once the dashboard has asked, the bridge is told somebody is watching, and sends camera pictures every few seconds', watched.watching === true && watched.snapshots[printer.id] === 3);
  await sql.query(`update settings set value = to_jsonb(now() - interval '1 minute') where key = 'dashboard_seen_at'`);
  const unwatched = await acceptReports(bridge!, [{ printer: printer.id, state: 'printing', detail: { progress: 4 } }]);
  check('and stops being told so twenty-five seconds after the dashboard last asked', unwatched.watching === false && unwatched.snapshots[printer.id] === 15);

  await acceptReports(bridge!, [{ printer: printer.id, state: 'printing', detail: { progress: 2 } }]);
  check('progress only goes up', (await jobs.jobById(job.id))?.progress === 4);

  await acceptReports(bridge!, [{ printer: printer.id, state: 'printing', detail: { nozzleC: 300, nozzleTargetC: 240 } }]);
  const open = (await printers.listAlerts()).filter((a) => !a.resolvedAt);
  check('a nozzle far over its target raises an alert at once, and the maker is told', open.some((a) => a.kind === 'temp_high' && a.severity === 'critical' && a.printerId === printer.id) && (await unreadCount(maker.id)) > 0);
  await acceptReports(bridge!, [{ printer: printer.id, state: 'printing', detail: { nozzleC: 301, nozzleTargetC: 240 } }]);
  check('the same trouble is not raised twice', (await printers.listAlerts()).filter((a) => a.kind === 'temp_high' && !a.resolvedAt).length === 1);
  await acceptReports(bridge!, [{ printer: printer.id, state: 'printing', detail: { nozzleC: 241, nozzleTargetC: 240, progress: 6 } }]);
  check('and it clears when the temperature comes back', !(await printers.listAlerts()).some((a) => a.kind === 'temp_high' && !a.resolvedAt));
  check('the progress that moved is kept', (await jobs.jobById(job.id))?.progress === 6);

  await sql.query(`update printers set detail = jsonb_set(detail, '{progressAt}', to_jsonb((now() - interval '20 minutes')::text)) where id = $1`, [printer.id]);
  await acceptReports(bridge!, [{ printer: printer.id, state: 'printing', detail: { nozzleC: 240 } }]);
  check('a print that has stood still for ten minutes raises an alert', (await printers.listAlerts()).some((a) => a.kind === 'stalled' && !a.resolvedAt));
  await acceptReports(bridge!, [{ printer: printer.id, state: 'printing', detail: { progress: 7 } }]);
  check('and it clears as soon as the print moves on', !(await printers.listAlerts()).some((a) => a.kind === 'stalled' && !a.resolvedAt));

  // --- The timelapse ----------------------------------------------------------------------------------
  const kept = await saveFile({ kind: 'frame', name: 'frame.jpg', bytes: new Uint8Array(PIXEL), ownerId: buyer.id });
  await jobs.addFrame(job.id, kept.id);
  await jobs.addFrame(job.id, (await saveFile({ kind: 'frame', name: 'frame-2.jpg', bytes: new Uint8Array(PIXEL), ownerId: buyer.id })).id);
  const frames = await jobs.framesForJob(job.id);
  check('timelapse pictures are kept in order, for the buyer of the order and nobody else', frames.length === 2 && frames.map((f) => f.idx).join() === '0,1' && canReadFile(buyer, kept) && !canReadFile(someone, kept));

  // --- Pause and resume -----------------------------------------------------------------------------
  const paused = await jobs.pauseJob(job.id, maker.id);
  check('pausing only asks the printer; the job changes when the printer answers', paused.ok && paused.job.status === 'printing');
  check('a job that is not printing cannot be paused', !(await jobs.pauseJob(copy.id, maker.id)).ok);
  await jobs.commandResult((await acceptReports(bridge!, [])).commands[0]!.id, true, null);
  check('the printer pausing pauses the job', (await jobs.jobById(job.id))?.status === 'paused');
  await jobs.resumeJob(job.id, maker.id);
  await jobs.commandResult((await acceptReports(bridge!, [])).commands[0]!.id, true, null);
  check('and resuming resumes it', (await jobs.jobById(job.id))?.status === 'printing');

  // --- Finished ------------------------------------------------------------------------------------------
  await acceptReports(bridge!, [{ printer: printer.id, state: 'idle', event: { type: 'finished' } }]);
  now = await jobs.jobById(job.id);
  check('the print finishing completes the job at 100%', now?.status === 'completed' && now?.progress === 100 && !!now?.finishedAt);
  check('with another copy still to print, the order stays in Printing and the maker gets a private note', (await orders.orderById(order.id))?.status === 'printing' && (await orders.listEvents(order.id, 'maker')).some((e) => e.internal && e.title === 'A copy is printed'));
  check('a finished job cannot be approved or cancelled again', !(await jobs.approveJob(job.id, maker.id)).ok && !(await jobs.cancelJob(job.id, maker.id)).ok);

  const approvedCopy = await jobs.approveJob(copy.id, maker.id);
  const startedCopy = await jobs.startJob(copy.id, maker.id);
  check('the second copy is approved and its bed confirmed', approvedCopy.ok && startedCopy.ok, [approvedCopy, startedCopy].map((r) => (r.ok ? '' : r.error)).join(' | '));
  if (!startedCopy.ok) return;
  await jobs.commandResult((await acceptReports(bridge!, [])).commands[0]!.id, true, null);
  await acceptReports(bridge!, [{ printer: printer.id, state: 'printing', event: { type: 'started' } }]);
  check('the second copy is on the printer', (await jobs.jobById(copy.id))?.status === 'printing');
  await acceptReports(bridge!, [{ printer: printer.id, state: 'error', detail: { error: 'Thermal runaway' }, event: { type: 'failed', error: 'Thermal runaway' } }]);
  now = await jobs.jobById(copy.id);
  check('a print that fails marks the job failed with the reason, and raises an alert', now?.status === 'failed' && now?.error === 'Thermal runaway' && (await printers.listAlerts()).some((a) => a.kind === 'print_failed' && a.jobId === copy.id && !a.resolvedAt));
  check('the printer is shown as in error', (await printers.printerById(printer.id))?.state === 'error');
  await printers.applyReport((await printers.printerById(printer.id))!, { state: 'idle' });
  const retried = await jobs.retryJob(copy.id, maker.id);
  check('a failed job goes back in the queue with everything it had', retried.ok && retried.job.status === 'pending' && retried.job.modelFileId === copy.modelFileId && retried.job.profileId === profile.id && retried.job.id !== copy.id);
  check('but not while its twin is still in the queue', !(await jobs.retryJob(copy.id, maker.id)).ok);
  check('a completed job is not printed again from here', !(await jobs.retryJob(job.id, maker.id)).ok);
  if (!retried.ok) return;

  await jobs.cancelJob(retried.job.id, maker.id);
  check('a job that never reached the printer is simply cancelled', (await jobs.jobById(retried.job.id))?.status === 'cancelled');
  const againResult = await jobs.retryJob(copy.id, maker.id);
  if (!againResult.ok) {
    check('a cancelled job can be printed again', false, againResult.error);
    return;
  }
  const again = againResult.job;
  const approvedAgain = await jobs.approveJob(again.id, maker.id);
  const startedAgain = await jobs.startJob(again.id, maker.id);
  const handed = startedAgain.ok ? await acceptReports(bridge!, []) : { commands: [] as { id: string; type: string }[] };
  check('a job printed again is approved, started and handed to the bridge', approvedAgain.ok && startedAgain.ok && handed.commands.length === 1 && handed.commands[0]!.type === 'start', [approvedAgain, startedAgain].map((r) => (r.ok ? '' : r.error)).join(' | ') + ` commands=${handed.commands.length}`);
  if (handed.commands.length !== 1) return;
  await jobs.commandResult(handed.commands[0]!.id, true, null);
  await acceptReports(bridge!, [{ printer: printer.id, state: 'printing', event: { type: 'started' } }]);
  const stopping = await jobs.cancelJob(again.id, maker.id);
  check('cancelling a print under way asks the printer to stop', stopping.ok && stopping.job.status === 'printing' && !!stopping.job.error);
  await jobs.commandResult((await acceptReports(bridge!, [])).commands[0]!.id, true, null);
  check('the job is cancelled and the order goes back in the queue to be made again', (await jobs.jobById(again.id))?.status === 'cancelled' && (await orders.orderById(order.id))?.status === 'queued');

  // --- The end of the order -------------------------------------------------------------------------------
  const lastResult = await jobs.retryJob(again.id, maker.id);
  if (!lastResult.ok) {
    check('a cancelled job can be printed again', false, lastResult.error);
    return;
  }
  const last = lastResult.job;
  await acceptReports(bridge!, [{ printer: printer.id, state: 'idle', detail: { nozzleC: 210, nozzleTargetC: 0 } }]);
  const approvedLast = await jobs.approveJob(last.id, maker.id);
  const startedLast = await jobs.startJob(last.id, maker.id);
  const lastCommand = startedLast.ok ? (await acceptReports(bridge!, [])).commands[0] : undefined;
  check('the last copy is approved, started and handed to the bridge', approvedLast.ok && startedLast.ok && lastCommand?.type === 'start', [approvedLast, startedLast].map((r) => (r.ok ? '' : r.error)).join(' | '));
  if (!lastCommand) return;
  await jobs.commandResult(lastCommand.id, true, null);
  await acceptReports(bridge!, [{ printer: printer.id, state: 'printing', event: { type: 'started' } }, { printer: printer.id, state: 'idle', event: { type: 'finished' } }]);
  check('when the last copy is off the printer, the order moves on to Quality check', (await jobs.jobById(last.id))?.status === 'completed' && (await orders.orderById(order.id))?.status === 'quality_check');
  check('and the printer is free', (await printers.printerById(printer.id))?.jobId === null);

  // --- Cancelling an order takes its jobs with it --------------------------------------------------------
  const second = done(await orders.createProductOrder(buyer, { lines: [{ productId: vase.id, quantity: 1, options: { material: 'petg', color: 'blue', scale: 0.6 } }], shipTo }));
  await orders.markPaid(second.id, { demo: true });
  const queued = await jobs.createJobs({ orderId: second.id, printerId: printer.id, profileId: profile.id }, maker.id);
  await jobs.cancelJobsForOrder(second.id, maker.id);
  check('a cancelled order takes the jobs queued for it with it', queued.ok && (await jobs.jobById(queued.jobs[0]!.id))?.status === 'cancelled');

  // --- Losing a bridge or a printer ------------------------------------------------------------------------
  await printers.applyReport((await printers.printerById(printer.id))!, cleanReport({ state: 'idle' }));
  await sql.query(`update printers set last_seen_at = now() - interval '5 minutes' where id = $1`, [printer.id]);
  await printers.sweepPrinters();
  check('a printer whose bridge has gone quiet is shown as offline', (await printers.printerById(printer.id))?.state === 'offline');
  await printers.revokeBridgeToken(bridge!.id);
  check('a withdrawn bridge token opens nothing from then on', (await printers.bridgeByToken(made.secret, null)) === null);
  check('a printer with jobs on it cannot be removed', !(await printers.removePrinter(printer.id)).ok);

  // --- Profiles -----------------------------------------------------------------------------------------------
  const edited = profiles.cleanProfile({ name: 'PETG, slow and strong', settings: { speedMmS: 35, infillPct: 40 } }, profile);
  const nonsense = profiles.cleanProfile({ settings: { nozzleTempC: 900 } }, profile);
  if (!edited.ok) {
    check('a profile is edited field by field', false, edited.error);
    return;
  }
  const saved = await profiles.saveProfile(edited.value, profile.id);
  check('a profile is edited field by field, and the rest stays', saved?.settings.speedMmS === 35 && saved?.settings.infillPct === 40 && saved?.settings.layerHeight === profile.settings.layerHeight && saved?.name === 'PETG, slow and strong');
  check('nonsense is refused, naming the field', !nonsense.ok && nonsense.error.includes('nozzle temp c'));
  const waiting = await jobs.createJobs({ orderId: done(await orders.createProductOrder(buyer, { lines: [{ productId: vase.id, quantity: 1, options: { material: 'petg', color: 'red', scale: 0.6 } }], shipTo })).id, printerId: printer.id, profileId: profile.id }, maker.id);
  check('a job cannot be queued for an unpaid order, so the profile stays removable', !waiting.ok);
  const own = await profiles.saveProfile({ ...saved!, isDefault: true });
  check('a new profile can be made the one offered first for its material', !!own && own.isDefault && (await profiles.defaultProfile(await profiles.listProfiles(), 'petg'))?.id === own.id);
});

await section('The conversation on an order', async () => {
  const made = await orders.createCustomOrder(buyer, { type: 'fun', title: 'Name keychain', description: 'A keychain tag with the name Ada on it, 50 mm long, in purple PLA.', safetyConfirmed: true, shape: 'keychain', params: { text: 'Ada' }, material: 'pla', color: 'purple' });
  if (!made.ok) throw new Error(made.error);
  const thread = (await chat.threadByOrder(made.order.id))!;
  const photo = await picture('reference.jpg', buyer.id);
  const posted = await chat.postMessage(thread.id, { senderId: buyer.id, fromBuyer: true, body: 'Here is the colour I mean.', fileIds: [photo.id, '00000000-0000-4000-8000-000000000000', 'nonsense'] });
  check('a message with photos is saved, and unknown files are left out', posted.ok && posted.message.files.length === 1 && posted.message.fromBuyer && posted.message.senderName === 'Bea Buyer');
  let state = (await chat.threadByOrder(made.order.id))!;
  check('the maker now has one to read; the buyer has read their own', state.makerUnread === 1 && state.buyerUnread === 0);
  check('the inbox of the maker finds it, with the buyer and the order', (await chat.makerInbox()).some((t) => t.id === thread.id && t.orderNumber === made.order.number && t.buyerName === 'Bea Buyer'));
  check('an empty message is refused', !(await chat.postMessage(thread.id, { senderId: buyer.id, fromBuyer: true, body: '   ' })).ok);
  const reply = await chat.postMessage(thread.id, { senderId: maker.id, fromBuyer: false, body: 'Purple it is. The name will be 4 mm tall.' });
  state = (await chat.threadByOrder(made.order.id))!;
  check('a reply puts the ball back with the buyer, and shows the maker has read', reply.ok && state.buyerUnread === 1 && state.makerUnread === 0);
  await chat.markThreadRead(thread.id, 'maker');
  state = (await chat.threadByOrder(made.order.id))!;
  check('reading clears the count on that side only', state.makerUnread === 0 && state.buyerUnread === 1);
  const list = await chat.listMessages(thread.id);
  check('the conversation reads in order', list.length === 3 && list[0]!.fromBuyer && list[1]!.fromBuyer && !list[2]!.fromBuyer);
  const older = await chat.listMessages(thread.id, { before: list[1]!.id });
  check('older messages can be asked for in pages', older.length === 1 && older[0]!.id === list[0]!.id);
  check('two calls for the same order give one thread', (await chat.ensureThread(made.order.id, buyer.id)) === thread.id);
});

await section('Payment without Stripe', async () => {
  check('Stripe is off and the stand-in is on, off a live site', !stripeEnabled() && demoPayments());
  const made = await orders.createProductOrder(buyer, { lines: [{ productId: (await catalog.getProduct('chess-pawn'))!.id, quantity: 1, options: {} }], shipTo: { name: 'Bea Buyer', line1: '12 Elm Street', city: 'Springfield', region: 'IL', postalCode: '62704', country: 'US' } });
  if (!made.ok) throw new Error(made.error);
  const checkout = await createCheckout(made.order);
  check('without a key there is no card page', !checkout.ok);
  check('a payment recorded by hand has nowhere to return to, which is fine', (await refundPayment({ stripePaymentIntent: made.order.stripePaymentIntent, stripeCheckoutId: made.order.stripeCheckoutId }, 500)).ok);
  const { handleStripeWebhook } = await import('../src/lib/webhooks');
  const forged = await handleStripeWebhook(Buffer.from('{"id":"evt_1","type":"checkout.session.completed"}'), 'not-a-signature');
  check('a message that Stripe did not sign is turned away', !forged.ok);
});

// --- Done ----------------------------------------------------------------------

await close();
console.log(`\n${failures === 0 ? 'Everything passed' : failures + ' FAILED'}: ${passed} checks passed${failures ? `, ${failures} failed` : ''}.`);
process.exit(failures ? 1 : 0);
