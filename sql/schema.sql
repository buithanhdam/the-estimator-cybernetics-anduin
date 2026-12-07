-- The Estimator — Neon Postgres schema (schema: estimator_aduin)
-- Run once as the project owner (Neon SQL Editor or psql):
--   psql "$DATABASE_URL" -f sql/schema.sql
-- Permissions are managed by the owner directly on Neon.

create schema if not exists estimator_aduin;

create table if not exists estimator_aduin.requests (
  id uuid primary key default gen_random_uuid(),
  client_name text not null,
  title text not null,
  raw_text text not null default '',
  summary text not null default '',
  status text not null default 'new',
  assumptions jsonb not null default '[]',
  risks jsonb not null default '[]',
  week integer,
  received_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create table if not exists estimator_aduin.documents (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references estimator_aduin.requests(id) on delete cascade,
  name text not null,
  doc_type text not null,
  page_count integer,
  field_count integer,
  tier text not null,
  features jsonb not null default '[]',
  notes text not null default ''
);

create table if not exists estimator_aduin.missing_items (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references estimator_aduin.requests(id) on delete cascade,
  question text not null,
  why_it_matters text not null default '',
  blocking boolean not null default false
);

create table if not exists estimator_aduin.estimates (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references estimator_aduin.requests(id) on delete cascade,
  version integer not null default 1,
  rubric_version text not null,
  calibrated boolean not null default false,
  factor_snapshot jsonb not null default '{}',
  line_items jsonb not null default '[]',
  total_hours numeric(10, 2) not null,
  confidence text not null default 'medium',
  created_at timestamptz not null default now()
);

create table if not exists estimator_aduin.actuals (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references estimator_aduin.requests(id) on delete cascade,
  items jsonb not null default '[]',
  total_hours numeric(10, 2) not null,
  completed_at timestamptz not null default now(),
  notes text not null default ''
);

create index if not exists idx_documents_request on estimator_aduin.documents(request_id);
create index if not exists idx_missing_request on estimator_aduin.missing_items(request_id);
create index if not exists idx_estimates_request on estimator_aduin.estimates(request_id);
create index if not exists idx_actuals_request on estimator_aduin.actuals(request_id);
create index if not exists idx_requests_status on estimator_aduin.requests(status);
create index if not exists idx_requests_week on estimator_aduin.requests(week);
