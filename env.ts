// Central place for every environment variable the app reads.
// Nothing else should touch process.env directly.

function str(value: string | undefined, fallback = ''): string {
  const v = value?.trim();
  return v ? v : fallback;
}

function int(value: string | undefined, fallback: number): number {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

/** Comma-separated list, without the empty ones. */
function list(value: string | undefined): string[] {
  return (value ?? '').split(',').map((s) => s.trim()).filter(Boolean);
}

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

const port = str(process.env.PORT, '3002');
const DEV_SIGNAL_SECRET = 'insecure-dev-signal-secret';

/** Where Vercel says the site lives, when it is there and nobody said (APP_URL). Vercel gives the name without the https://. */
function vercelAddress(): string {
  const host = str(process.env.VERCEL_PROJECT_PRODUCTION_URL, str(process.env.VERCEL_URL));
  return host ? (/^https?:\/\//i.test(host) ? host : `https://${host}`) : '';
}

/** Absolute origin of the app (emails, Stripe redirects, the bridge). No trailing slash. */
const appUrl = (str(process.env.APP_URL) || vercelAddress() || `http://localhost:${port}`).replace(/\/$/, '');

export const env = {
  isProd: process.env.NODE_ENV === 'production',

  /** Name of the shop, shown in the header, emails and page titles. */
  appName: str(process.env.SHOP_NAME, 'Printr'),
  /** Name of the sign-in cookie. The `__Host-` prefix stops other hosts from planting one. */
  sessionCookie: process.env.NODE_ENV === 'production' ? '__Host-printr_session' : 'printr_session',
  appUrl,

  /** Hosted Postgres. When empty the built-in local database is used. */
  databaseUrl: str(process.env.DATABASE_URL) || null,
  /** Where the built-in local database keeps its files (default: OS temp folder). */
  pgliteDir: str(process.env.PGLITE_DIR) || null,

  /** Accounts on this list run the shop: they review designs, control the printers and ship orders. */
  makerEmails: new Set(list(process.env.MAKER_EMAILS).map((e) => e.toLowerCase())),
  /** Where buyers can reach a human (help page, legal pages, emails). */
  supportEmail: str(process.env.SUPPORT_EMAIL, 'support@' + hostOf(appUrl)),
  /** Name and place of the operator, shown on the legal pages. */
  legalName: str(process.env.LEGAL_ENTITY, 'the operator of this website'),
  legalJurisdiction: str(process.env.LEGAL_JURISDICTION, ''),

  /** Random string (`openssl rand -hex 32`). Hashes IPs for abuse checks and locks stored secrets. */
  signalSecret: str(process.env.SIGNAL_SECRET, DEV_SIGNAL_SECRET),

  email: {
    /** 'log' keeps emails in the local outbox (/dev/inbox); 'none' sends nothing at all; 'resend' and 'smtp' really send. */
    transport: str(process.env.EMAIL_TRANSPORT) as '' | 'log' | 'none' | 'resend' | 'smtp',
    apiKey: str(process.env.RESEND_API_KEY) || null,
    from: str(process.env.EMAIL_FROM, `${str(process.env.SHOP_NAME, 'Printr')} <no-reply@localhost>`),
    smtp: {
      host: str(process.env.SMTP_HOST) || null,
      port: int(process.env.SMTP_PORT, 587),
      user: str(process.env.SMTP_USER) || null,
      pass: str(process.env.SMTP_PASS) || null,
    },
  },

  stripe: {
    /** Keep a TEST key (sk_test_...) on this computer; the live key goes only to the live host. */
    secretKey: str(process.env.STRIPE_SECRET_KEY) || null,
    webhookSecret: str(process.env.STRIPE_WEBHOOK_SECRET) || null,
  },

  /** Push alerts about prints to the maker's phone through ntfy (https://ntfy.sh), e.g. https://ntfy.sh/my-secret-topic */
  alertNtfyUrl: str(process.env.ALERT_NTFY_URL) || null,

  vercel: {
    token: str(process.env.VERCEL_TOKEN) || null,
    projectId: str(process.env.VERCEL_PROJECT_ID) || null,
    teamId: str(process.env.VERCEL_TEAM_ID) || null,
  },
};

/** True when emails should really be sent rather than kept in the local outbox. */
export function emailSendingEnabled(): boolean {
  const t = env.email.transport;
  if (t === 'log' || t === 'none') return false;
  if (t === 'resend') return !!env.email.apiKey;
  if (t === 'smtp') return !!env.email.smtp.host;
  return env.isProd;
}

/** Which system sends email, once sending is on. */
export function emailTransport(): 'resend' | 'smtp' | null {
  if (!emailSendingEnabled()) return null;
  if (env.email.transport === 'smtp') return 'smtp';
  if (env.email.transport === 'resend') return 'resend';
  return env.email.apiKey ? 'resend' : env.email.smtp.host ? 'smtp' : null;
}

/**
 * Settings a live site cannot run without. The site says what is missing
 * rather than starting half-configured and quietly losing orders, or quietly
 * never sending a password reset. The one way out, on purpose: EMAIL_TRANSPORT=none
 * says the shop sends no email at all and accepts that.
 * Naming a folder for the built-in database (PGLITE_DIR) instead of a hosted
 * one is also a deliberate choice: a shop that runs on one always-on computer.
 */
export function startupProblems(): string[] {
  if (!env.isProd) return [];
  const problems: string[] = [];
  if (!env.databaseUrl && !env.pgliteDir) problems.push('DATABASE_URL');
  if (env.signalSecret === DEV_SIGNAL_SECRET) problems.push('SIGNAL_SECRET');
  if (env.email.transport !== 'none' && !emailTransport()) problems.push('EMAIL_TRANSPORT');
  return problems;
}

export { port };
