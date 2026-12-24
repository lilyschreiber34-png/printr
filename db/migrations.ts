// Schema migrations. Append a new entry to change the database; never edit one
// that has shipped. All tables live in the `printr` schema (search_path is set
// on boot), so names here are unqualified on purpose.

export interface Migration {
  id: string;
  sql: string;
}

export const MIGRATIONS: Migration[] = [
  {
    id: '0001_accounts',
    sql: `
-- Accounts ------------------------------------------------------------------
create table users (
  id uuid primary key,
  email text not null unique,
  password_hash text not null,
  name text not null,
  role text not null default 'buyer' check (role in ('buyer', 'maker')),
  email_verified_at timestamptz,
  stripe_customer_id text unique,
  -- Whether order updates and messages also go out by email.
  email_notifications boolean not null default true,
  banned_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table sessions (
  token_hash text primary key,
  user_id uuid not null references users(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  last_seen_at timestamptz,
  ip_hash text,
  user_agent text,
  -- Two-factor: a maker's session stays pending until the code from their
  -- authenticator app is entered. Until then it can do nothing else.
  mfa_pending boolean not null default false
);
create index sessions_user_idx on sessions(user_id);

-- One-time links: confirm an email address, reset a password.
create table tokens (
  token_hash text primary key,
  user_id uuid references users(id) on delete cascade,
  purpose text not null check (purpose in ('verify_email', 'reset_password')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at timestamptz
);
create index tokens_user_idx on tokens(user_id, purpose) where user_id is not null;

create table user_2fa (
  user_id uuid primary key references users(id) on delete cascade,
  -- The authenticator's shared secret, encrypted at rest (see lib/crypto.ts).
  secret_enc text not null,
  -- Null until the maker has entered one valid code, i.e. their app is set up.
  confirmed_at timestamptz,
  created_at timestamptz not null default now()
);

create table user_backup_codes (
  user_id uuid not null references users(id) on delete cascade,
  code_hash text not null,
  used_at timestamptz,
  primary key (user_id, code_hash)
);

create table rate_limits (
  key text primary key,
  count integer not null,
  window_start timestamptz not null
);

-- Shop -----------------------------------------------------------------------
create table settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

-- Every uploaded or generated file: photos, models, print files, camera frames.
-- Access is decided from the columns here alone (see lib/files.ts): a file is
-- readable by its uploader, by the one customer it belongs to, by any maker,
-- and by everyone only when it is marked public.
create table files (
  id uuid primary key,
  uploader_id uuid references users(id) on delete set null,
  -- The customer the file belongs to (the buyer of the order it is part of).
  owner_id uuid references users(id) on delete cascade,
  public boolean not null default false,
  kind text not null check (kind in ('image', 'model', 'gcode', 'frame', 'snapshot', 'document', 'video')),
  name text not null,
  mime text not null,
  size integer not null,
  sha256 text,
  content bytea,
  created_at timestamptz not null default now()
);
create index files_owner_idx on files(owner_id) where owner_id is not null;

-- Pieces of a large upload, joined into files.content once they are all here.
create table file_chunks (
  file_id uuid not null references files(id) on delete cascade,
  idx integer not null,
  content bytea not null,
  primary key (file_id, idx)
);

create table products (
  id uuid primary key,
  slug text not null unique,
  name text not null,
  category text not null check (category in ('fun', 'part')),
  tagline text not null default '',
  description text not null default '',
  -- A parametric model (see lib/cad/parts.ts) with its parameters, or an
  -- uploaded model file when "template" is null.
  template text,
  params jsonb not null default '{}',
  model_file_id uuid references files(id) on delete set null,
  -- Material and colour ids offered. Empty means: everything the shop stocks.
  materials jsonb not null default '[]',
  colors jsonb not null default '[]',
  -- Fixed price in cents. Null means the price follows size and material.
  price_cents integer,
  scale_min real not null default 0.5,
  scale_max real not null default 2,
  lead_days integer not null default 3,
  active boolean not null default true,
  featured boolean not null default false,
  sort integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Orders are also custom requests: one row follows a job from "Submitted" to
-- "Delivered", whether it is a shop item or something designed for the buyer.
create sequence order_number_seq start with 1001;

create table orders (
  id uuid primary key,
  number integer not null unique default nextval('order_number_seq'),
  buyer_id uuid not null references users(id),
  kind text not null check (kind in ('product', 'custom')),
  title text not null,
  -- Shop items: [{productId, name, qty, options, unitCents}]. Custom: [].
  items jsonb not null default '[]',
  -- What was ordered: for a custom job {shape, params, material, color, scale}.
  options jsonb not null default '{}',
  -- The custom request itself: measurements, photos, what it is used for.
  request jsonb not null default '{}',
  status text not null default 'submitted' check (
    status in ('submitted', 'designing', 'awaiting_approval', 'queued', 'printing', 'quality_check', 'shipped', 'delivered', 'cancelled')
  ),
  payment_status text not null default 'unpaid' check (payment_status in ('unpaid', 'paid', 'refunded', 'partially_refunded')),
  subtotal_cents integer not null default 0,
  shipping_cents integer not null default 0,
  total_cents integer not null default 0,
  -- How the price was built, shown to the buyer: material, time, design, setup.
  breakdown jsonb not null default '{}',
  -- The maker's final price for a custom job, with a note.
  quote_cents integer,
  quote_note text,
  -- The design version the buyer approved, once they have.
  approved_design_id uuid,
  approved_at timestamptz,
  ship_to jsonb not null default '{}',
  note_to_maker text,
  email text not null,
  stripe_checkout_id text unique,
  stripe_payment_intent text,
  paid_at timestamptz,
  shipped_at timestamptz,
  delivered_at timestamptz,
  cancelled_at timestamptz,
  cancel_reason text,
  carrier text,
  tracking_number text,
  tracking_url text,
  -- {amountCents, at, reason, stripeRefundId}
  refund jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index orders_buyer_idx on orders(buyer_id, created_at desc);
create index orders_status_idx on orders(status);

-- The story of an order: every status change and note, shown as a timeline.
create table order_events (
  id uuid primary key,
  order_id uuid not null references orders(id) on delete cascade,
  -- Null for a note that does not change the status.
  status text,
  title text not null,
  body text,
  by_user_id uuid references users(id) on delete set null,
  -- Not shown to the buyer (internal notes).
  internal boolean not null default false,
  created_at timestamptz not null default now()
);
create index order_events_order_idx on order_events(order_id, created_at);

-- Versions of the model for a custom job: the draft made from the buyer's
-- measurements, then whatever the maker fixes or replaces it with.
create table designs (
  id uuid primary key,
  order_id uuid not null references orders(id) on delete cascade,
  version integer not null,
  -- 'buyer': a draft or a change the buyer made. 'maker': reviewed and fixed.
  by text not null check (by in ('buyer', 'maker')),
  shape text,
  params jsonb not null default '{}',
  -- Files the maker uploaded in place of the parametric model, and the ones
  -- generated from it: [{kind: 'stl'|'3mf'|'step'|'gcode', fileId, name, size}]
  files jsonb not null default '[]',
  note text,
  created_at timestamptz not null default now(),
  unique (order_id, version)
);
-- Added after the designs table exists: the two tables point at each other.
alter table orders add constraint orders_approved_design_fk
  foreign key (approved_design_id) references designs(id) on delete set null;

-- One saved conversation per order, between its buyer and the maker.
create table threads (
  id uuid primary key,
  buyer_id uuid not null references users(id) on delete cascade,
  order_id uuid not null unique references orders(id) on delete cascade,
  last_message_at timestamptz,
  buyer_unread integer not null default 0,
  maker_unread integer not null default 0,
  created_at timestamptz not null default now()
);

create table messages (
  id uuid primary key,
  thread_id uuid not null references threads(id) on delete cascade,
  -- Null for a message the shop itself posts (a status change, a quote).
  sender_id uuid references users(id) on delete set null,
  body text not null default '',
  -- A buyer's message is for the maker's eyes and the other way round.
  from_buyer boolean not null default true,
  created_at timestamptz not null default now()
);
create index messages_thread_idx on messages(thread_id, created_at);

create table message_attachments (
  id uuid primary key,
  message_id uuid not null references messages(id) on delete cascade,
  file_id uuid not null references files(id) on delete cascade,
  unique (message_id, file_id)
);

create table notifications (
  id uuid primary key,
  user_id uuid not null references users(id) on delete cascade,
  kind text not null,
  title text not null,
  body text,
  link text,
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index notifications_unread_idx on notifications(user_id, created_at desc) where read_at is null;
`,
  },
  {
    id: '0002_printing',
    sql: `
-- Printers live on the maker's own network. The shop only ever hears about
-- them through the bridge program on the maker's computer (bridge/), which
-- connects out to this app. Nothing here can reach a printer by itself.
create table printers (
  id text primary key,
  name text not null,
  kind text not null check (kind in ('octoprint', 'moonraker', 'prusalink')),
  model text,
  -- Build volume in mm: {x, y, z}
  bed_mm jsonb not null default '{}',
  nozzle_mm numeric(6, 2),
  -- Filaments loaded: material ids.
  materials jsonb not null default '[]',
  state text not null default 'offline' check (state in ('offline', 'idle', 'printing', 'paused', 'error', 'busy')),
  -- Last report from the bridge: temperatures, position, progress, error.
  detail jsonb not null default '{}',
  snapshot_file_id uuid references files(id) on delete set null,
  snapshot_at timestamptz,
  last_seen_at timestamptz,
  sort integer not null default 0
);

-- Slicing profiles: one set of print settings per material and purpose.
create table profiles (
  id uuid primary key,
  name text not null,
  material text not null,
  -- {layerHeight, infill, walls, topBottom, nozzleTemp, bedTemp, fanPct, speed, ...}
  settings jsonb not null default '{}',
  -- A profile file on the maker's computer, when the bridge slices there.
  profile_file text,
  is_default boolean not null default false,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table jobs (
  id uuid primary key,
  order_id uuid references orders(id) on delete set null,
  title text not null,
  -- 'order' comes from an order; 'manual' was added by the maker by hand.
  source text not null default 'order' check (source in ('order', 'manual')),
  status text not null default 'pending' check (
    status in ('pending', 'approved', 'dispatched', 'printing', 'paused', 'completed', 'failed', 'cancelled')
  ),
  printer_id text references printers(id),
  profile_id uuid references profiles(id),
  -- The model to print (STL/3MF) and, once sliced, the print file.
  model_file_id uuid references files(id) on delete set null,
  gcode_file_id uuid references files(id) on delete set null,
  qty integer not null default 1,
  -- A job is only sent to a printer once the maker has approved it AND
  -- confirmed by eye that the print bed is clear. Both are required.
  approved_by uuid references users(id) on delete set null,
  approved_at timestamptz,
  bed_confirmed_at timestamptz,
  dispatched_at timestamptz,
  started_at timestamptz,
  finished_at timestamptz,
  progress real not null default 0,
  layer integer,
  total_layers integer,
  eta_seconds integer,
  error text,
  priority integer not null default 100,
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index jobs_queue_idx on jobs(status, priority, created_at);

-- What the maker asks a printer to do. Written here by the dashboard, carried
-- out by the bridge, which reports back how it went.
create table job_commands (
  id uuid primary key,
  job_id uuid not null references jobs(id) on delete cascade,
  printer_id text references printers(id),
  type text not null check (type in ('start', 'pause', 'resume', 'cancel', 'emergency')),
  payload jsonb not null default '{}',
  created_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now(),
  claimed_at timestamptz,
  status text not null default 'queued' check (status in ('queued', 'claimed', 'done', 'failed')),
  result text
);
create index job_commands_pending_idx on job_commands(job_id, created_at) where status in ('queued', 'claimed');

-- Stills taken by the printer's camera while a job runs, shown as a timelapse.
create table print_frames (
  job_id uuid not null references jobs(id) on delete cascade,
  idx integer not null,
  file_id uuid not null references files(id) on delete cascade,
  captured_at timestamptz,
  primary key (job_id, idx)
);

create table alerts (
  id uuid primary key,
  printer_id text references printers(id) on delete cascade,
  job_id uuid references jobs(id) on delete set null,
  kind text not null check (kind in ('printer_error', 'temp_high', 'temp_low', 'offline', 'stalled', 'print_failed')),
  message text not null,
  severity text not null default 'warning' check (severity in ('info', 'warning', 'critical')),
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  notified_at timestamptz
);
create index alerts_open_idx on alerts(created_at desc) where resolved_at is null;

-- Bridge connections: the maker creates one per computer running the bridge.
-- Only the hash of the token is stored; the token itself is shown once.
create table bridge_tokens (
  id text primary key,
  token_hash text not null unique,
  name text not null,
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  last_ip_hash text,
  revoked_at timestamptz
);
`,
  },
  {
    id: '0003_printing_additions',
    sql: `
-- A simulated printer lets the maker try the whole print dashboard, commands,
-- alerts and timelapse included, without hardware: the bridge program plays it.
alter table printers drop constraint if exists printers_kind_check;
alter table printers add constraint printers_kind_check
  check (kind in ('octoprint', 'moonraker', 'prusalink', 'simulator'));

-- Which bridge connection may speak for this printer. Null: any of them.
alter table printers add column if not exists bridge_id text references bridge_tokens(id) on delete set null;
alter table printers add column if not exists created_at timestamptz not null default now();

-- What a profile is for: quick to print, the usual thing, or the best surface.
alter table profiles add column if not exists purpose text not null default 'standard';

-- A job keeps the material and the settings it was approved with, so a profile
-- edited later does not change what is on the printer's queue. The gcode column
-- names a file already on the printer that the maker chose to print instead.
alter table jobs add column if not exists material text;
alter table jobs add column if not exists settings jsonb not null default '{}';
alter table jobs add column if not exists gcode text;

-- An emergency stop is about a printer, whether or not a job is on it.
alter table job_commands alter column job_id drop not null;
`,
  },
  {
    id: '0004_job_colour',
    sql: `
-- The colour a job is printed in, so the maker loads the right spool and the
-- bridge can say which one it wants.
alter table jobs add column if not exists color text;
`,
  },
];
