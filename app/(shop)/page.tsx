// The front page: what the shop does, how it works, and where to start.
import { ArrowRight, Box, Camera, Check, Ruler, Sparkles, Truck } from 'lucide-react';
import Link from 'next/link';
import { getProduct, listProducts, normalizeOptions, resolveProduct } from '@/lib/catalog';
import { colorById } from '@/lib/materials';
import { pictureFile, type PictureFile } from '@/lib/pictures';
import { formatHours, formatGrams } from '@/lib/pricing';
import { RULES_TEXT } from '@/lib/rules';
import { getSettings, priced } from '@/lib/settings';
import { LayerPicture } from '@/components/layer-picture';
import { ProductCard } from '@/components/product-card';
import { ProductPicture } from '@/components/product-picture';
import { Badge, Button, SectionTitle } from '@/components/ui';

const STEPS = [
  {
    icon: Camera,
    title: 'Show us what you need',
    body: 'Upload photos from several sides with a ruler in frame, the real measurements, and what the part is up against: heat, load, water, movement.',
  },
  {
    icon: Box,
    title: 'Turn the draft model',
    body: 'We model it and send a preview you can rotate, resize and recolour. Tell us what is off, right there in the same thread.',
  },
  {
    icon: Check,
    title: 'Approve design and price',
    body: 'A maker reviews and fixes every model first. Nothing is printed and nothing is charged until you approve the final design and its price.',
  },
  {
    icon: Truck,
    title: 'We print, check and ship',
    body: 'Watch the timelapse of your own print, follow the carrier tracking, and ask questions in the order chat until it is on your doorstep.',
  },
];

/** The limits people most often need to know before they order. */
const LIMITS = ['Size', 'Strength', 'Heat'] as const;

export default async function HomePage() {
  const [settings, featured, vase, knob, cat] = await Promise.all([
    getSettings(),
    listProducts({ featured: true }),
    getProduct('fluted-vase'),
    getProduct('ribbed-knob'),
    getProduct('figure-cat'),
  ]);
  const picks = featured.slice(0, 4);
  const heroOptions = vase ? normalizeOptions(vase, null) : null;
  const hero = vase && heroOptions ? resolveProduct(vase, heroOptions) : null;
  const heroQuote = hero ? priced(settings, { shape: hero.facts, material: heroOptions?.material ?? 'pla', quantity: 1, custom: false, perOrderFees: false }) : null;

  return (
    <>
      {/* What this is, and the two ways to start. */}
      <section className="aurora border-b border-line">
        <div className="mx-auto grid max-w-[1440px] items-center gap-10 px-4 pb-12 pt-10 sm:px-6 lg:grid-cols-[1.1fr_0.9fr] lg:px-8 lg:pb-16 lg:pt-16">
          <div className="max-w-xl">
            <Badge tone="brand" dot>
              Custom 3D printing, made to measure
            </Badge>
            <h1 className="mt-4 text-4xl font-extrabold leading-[1.04] tracking-tight text-ink sm:text-5xl lg:text-[3.6rem]">
              The part nobody sells any more.{' '}
              <span className="text-gradient">The thing nobody has made yet.</span>
            </h1>
            <p className="mt-5 text-lg leading-relaxed text-ink-soft">
              Send photos and real measurements of something broken, or an idea for something fun. A maker models it, you approve the design and the price, and it arrives with tracking.
            </p>
            <div className="mt-7 flex flex-col gap-3 sm:flex-row">
              <Button href="/custom?type=part" size="lg">
                Get a part made <ArrowRight className="h-5 w-5" />
              </Button>
              <Button href="/custom?type=fun" size="lg" variant="secondary">
                <Sparkles className="h-5 w-5 text-brand" /> Something fun
              </Button>
            </div>
            <ul className="mt-7 flex flex-wrap gap-x-5 gap-y-2 text-sm font-semibold text-ink-soft">
              {['Every model reviewed by a maker', 'Approve the design and price before you pay', 'Tracked shipping and a clear refund policy'].map((line) => (
                <li key={line} className="flex items-center gap-1.5">
                  <Check className="h-4 w-4 shrink-0 text-ok" strokeWidth={2.6} /> {line}
                </li>
              ))}
            </ul>
          </div>

          <div className="relative mx-auto w-full max-w-[460px]">
            <div className="bed absolute inset-x-0 bottom-4 top-10 -z-10 rounded-[2rem] opacity-70 [mask-image:radial-gradient(ellipse_at_center,black_45%,transparent_78%)]" aria-hidden="true" />
            {hero && heroOptions ? (
              <LayerPicture
                mesh={hero.mesh}
                color={colorById(heroOptions.color).hex}
                label={`${vase?.name ?? 'A fluted vase'}, printed layer by layer`}
                className="w-full"
                options={{ width: 480, layers: 40, animate: true, id: 'hero' }}
              />
            ) : null}
            {heroQuote && (
              <>
                <div className="card absolute left-0 top-6 px-3 py-2 shadow-pop max-sm:hidden">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-muted">Filament</p>
                  <p className="text-sm font-extrabold text-ink">
                    {formatGrams(heroQuote.grams)} of {heroOptions?.material.toUpperCase()}
                  </p>
                </div>
                <div className="card absolute bottom-10 right-0 px-3 py-2 shadow-pop max-sm:bottom-2">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-muted">On the printer</p>
                  <p className="text-sm font-extrabold text-ink">about {formatHours(heroQuote.hours)}</p>
                </div>
              </>
            )}
          </div>
        </div>
      </section>

      {/* Two kinds of requests. */}
      <section className="mx-auto max-w-[1200px] px-4 py-14 sm:px-6 lg:px-8 lg:py-20">
        <SectionTitle kicker="What do you need?" title="Two kinds of requests, one careful process">
          Every order gets its own saved chat with the maker, a design to approve before printing, and tracking to your door.
        </SectionTitle>
        <div className="mt-9 grid gap-5 md:grid-cols-2">
          <RequestCard
            href="/custom?type=part"
            kicker="Replacement part"
            title="Measured from the real thing"
            body="A knob, a bracket, a clip, a foot, a gear. Send several angles with a ruler in frame and tell us what it has to withstand, and we model it to size."
            bullets={['Real measurements, several angles', 'Fit checked against what it goes into', 'STEP, STL or 3MF files to keep']}
            icon={<Ruler className="h-5 w-5" />}
            picture={knob?.template ? pictureFile(knob, { width: 320, layers: 24, turn: 20 }) : null}
            name={knob?.name}
          />
          <RequestCard
            href="/custom?type=fun"
            kicker="Fun item"
            title="From a picture or just an idea"
            body="Figurines, fidgets, planters, cake toppers, a gift with a name on it. Describe it, add a reference picture, and pick the size, material and colour."
            bullets={['Draft preview you can turn and recolour', 'Sizes from 2 cm to 24 cm', 'Fifteen colours, seven materials']}
            icon={<Sparkles className="h-5 w-5" />}
            picture={cat?.template ? pictureFile(cat, { width: 320, layers: 24, tilt: 52 }) : null}
            name={cat?.name}
          />
        </div>
      </section>

      {/* Ready-made things, sized to order. */}
      {picks.length > 0 && (
        <section className="border-y border-line bg-surface-2">
          <div className="mx-auto max-w-[1200px] px-4 py-14 sm:px-6 lg:px-8 lg:py-20">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <SectionTitle align="left" kicker="From the shop" title="Ready to size, colour and order">
                Parametric designs: change the measurements, material and colour, and see the price before you add it to the cart.
              </SectionTitle>
              <Button href="/shop" variant="secondary">
                See everything <ArrowRight className="h-4 w-4" />
              </Button>
            </div>
            <div className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-2 sm:gap-5 lg:grid-cols-4">
              {picks.map((product) => (
                <ProductCard key={product.id} product={product} settings={settings} />
              ))}
            </div>
          </div>
        </section>
      )}

      {/* How it works. */}
      <section className="mx-auto max-w-[1200px] px-4 py-14 sm:px-6 lg:px-8 lg:py-20">
        <SectionTitle kicker="How it works" title="You always know what is happening">
          Each order has a status you can follow, and a chat that is saved with it.
        </SectionTitle>
        <ol className="mt-9 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {STEPS.map((step, i) => (
            <li key={step.title} className="card p-5">
              <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand-soft text-brand" aria-hidden="true">
                <step.icon className="h-5 w-5" />
              </span>
              <p className="mt-4 text-xs font-extrabold uppercase tracking-wider text-muted">
                Step {i + 1} of {STEPS.length}
              </p>
              <h3 className="mt-1 text-xl font-extrabold text-ink">{step.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-ink-soft">{step.body}</p>
            </li>
          ))}
        </ol>
      </section>

      {/* What printed parts cannot do. Said up front. */}
      <section className="mx-auto max-w-[1200px] px-4 pb-14 sm:px-6 lg:px-8 lg:pb-20">
        <div className="card strata p-6 sm:p-8">
          <SectionTitle align="left" kicker="Honest limits" title="What a printed part can and cannot do">
            3D printing makes one-off parts possible. It is not the same as injection moulding, and we would rather say so before you pay than after.
          </SectionTitle>
          <dl className="mt-7 grid gap-6 sm:grid-cols-3">
            {LIMITS.map((name) => {
              const limit = RULES_TEXT.fit.find(([key]) => key === name);
              return limit ? (
                <div key={limit[0]}>
                  <dt className="text-base font-extrabold text-ink">{limit[0]}</dt>
                  <dd className="mt-1 text-sm leading-relaxed text-ink-soft">{limit[1]}</dd>
                </div>
              ) : null;
            })}
          </dl>
          <div className="mt-7 flex flex-wrap gap-3">
            <Button href="/rules" variant="secondary">
              All fit and strength limits
            </Button>
            <Button href="/refund-policy" variant="ghost">
              Refund policy <ArrowRight className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </section>

      {/* Last nudge. */}
      <section className="mx-auto max-w-[1200px] px-4 pb-14 sm:px-6 lg:px-8 lg:pb-20">
        <div className="relative overflow-hidden rounded-[1.75rem] bg-carbon px-6 py-10 text-center sm:px-10">
          <div className="glow absolute inset-0 opacity-70" aria-hidden="true" />
          <div className="relative">
            <h2 className="text-3xl font-extrabold text-paper sm:text-4xl">Not sure it can be printed?</h2>
            <p className="mx-auto mt-3 max-w-xl text-base text-paper/75">Describe it and send a photo. You will get a straight answer and an instant estimate, with no obligation to order.</p>
            <Button href="/custom" size="lg" className="mt-6">
              Describe what you need <ArrowRight className="h-5 w-5" />
            </Button>
          </div>
        </div>
      </section>
    </>
  );
}

function RequestCard({
  href,
  kicker,
  title,
  body,
  bullets,
  icon,
  picture,
  name,
}: {
  href: string;
  kicker: string;
  title: string;
  body: string;
  bullets: string[];
  icon: React.ReactNode;
  picture: PictureFile | null;
  name?: string;
}) {
  return (
    <Link href={href} className="card group grid overflow-hidden no-underline transition hover:-translate-y-0.5 hover:shadow-pop md:grid-cols-[1.15fr_0.85fr]">
      <div className="p-6 sm:p-7">
        <p className="flex items-center gap-2 text-sm font-extrabold uppercase tracking-wider text-brand">
          {icon}
          {kicker}
        </p>
        <h3 className="mt-2 text-2xl font-extrabold text-ink">{title}</h3>
        <p className="mt-2 text-sm leading-relaxed text-ink-soft">{body}</p>
        <ul className="mt-4 space-y-1.5">
          {bullets.map((line) => (
            <li key={line} className="flex items-start gap-2 text-sm font-semibold text-ink-soft">
              <Check className="mt-0.5 h-4 w-4 shrink-0 text-ok" strokeWidth={2.6} /> {line}
            </li>
          ))}
        </ul>
        <span className="mt-5 inline-flex items-center gap-1.5 text-sm font-extrabold text-brand group-hover:gap-2.5">
          Start a request <ArrowRight className="h-4 w-4" />
        </span>
      </div>
      <div className="bed relative min-h-[220px] border-t border-line md:border-l md:border-t-0">
        {picture && name && <ProductPicture file={picture} name={name} />}
      </div>
    </Link>
  );
}
