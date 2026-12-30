// Postgres tables (Supabase in production, PGlite for local runs and tests). Times are milliseconds since 1970.
'use strict';
module.exports = `
create table if not exists workspaces (
  id text primary key, kind text not null, state text not null, version integer not null default 1,
  slug text unique, plan text, stripe_account text, stripe_customer text, billing_status text,
  created_at bigint not null, updated_at bigint not null, last_seen bigint not null);
create table if not exists users (
  id text primary key, email text not null, name text, pass text not null,
  workspace_id text not null references workspaces(id), verified integer not null default 0, created_at bigint not null);
create unique index if not exists users_email_lower on users (lower(email));
create table if not exists sessions (
  token text primary key, user_id text not null references users(id) on delete cascade, created_at bigint not null, expires_at bigint not null);
create table if not exists domains (
  host text primary key, workspace_id text not null references workspaces(id) on delete cascade, property_id text not null, verified integer not null default 0);
create table if not exists registrations (
  host text primary key, workspace_id text not null, property_id text not null, status text not null, years integer not null default 1,
  contact text, error text, attempts integer not null default 0, registered_at bigint, expires_at bigint, renewed_at bigint,
  created_at bigint not null, updated_at bigint not null);
create table if not exists outbox (
  id bigserial primary key, workspace_id text, channel text not null, recipient text not null, subject text, body text,
  html text, status text not null, provider text, provider_id text, error text, meta text, created_at bigint not null);
create table if not exists leads (
  id bigserial primary key, kind text not null, email text, name text, data text, created_at bigint not null);
create table if not exists payments (
  id text primary key, workspace_id text not null, booking_id text not null, kind text not null, amount integer not null,
  status text not null, provider_ref text, created_at bigint not null, updated_at bigint not null);
create table if not exists secrets (workspace_id text not null, name text not null, value text not null, updated_at bigint not null, primary key (workspace_id, name));
create table if not exists resets (token text primary key, user_id text not null, expires_at bigint not null);
create table if not exists lead_seq (lead_id bigint primary key, seq text not null, idx integer not null default 0, status text not null,
  next_at bigint, sent text not null default '{}', vars text not null default '{}', updated_at bigint not null);
create table if not exists lead_optout (email text primary key, at bigint not null);
create table if not exists kv (k text primary key, v text not null);
create table if not exists ai_credit (workspace_id text primary key, anchor bigint not null, period text not null,
  allowance bigint not null default 0, allowance_left bigint not null default 0, topup_left bigint not null default 0, updated_at bigint not null);
create table if not exists ai_ledger (id bigserial primary key, workspace_id text not null, kind text not null, amount bigint not null,
  feature text, model text, tokens_in integer, tokens_out integer, ref text unique, created_at bigint not null);
create index if not exists ai_ledger_ws on ai_ledger(workspace_id, created_at);
create table if not exists affiliates (
  id text primary key, code text not null unique, email text not null, name text not null, pass text not null,
  payout text not null default '', status text not null default 'active', created_at bigint not null);
create unique index if not exists affiliates_email_lower on affiliates (lower(email));
create table if not exists aff_sessions (token text primary key, affiliate_id text not null references affiliates(id) on delete cascade, expires_at bigint not null);
create table if not exists aff_clicks (affiliate_id text not null, day text not null, n integer not null default 0, primary key (affiliate_id, day));
alter table aff_clicks add column if not exists views integer not null default 0;
create table if not exists referrals (workspace_id text primary key, affiliate_id text not null references affiliates(id), how text not null, created_at bigint not null);
create table if not exists commissions (
  id text primary key, affiliate_id text not null references affiliates(id), workspace_id text not null, kind text not null, source text not null,
  gross integer not null, amount integer not null, reversed integer not null default 0, refs text not null default '', note text,
  clears_at bigint not null, created_at bigint not null, updated_at bigint not null);
create table if not exists aff_payouts (id bigserial primary key, affiliate_id text not null references affiliates(id), amount integer not null, reference text, created_at bigint not null);
create index if not exists comm_aff on commissions(affiliate_id, created_at);
create index if not exists ref_aff on referrals(affiliate_id);
-- bulk imports (server/lead-import.js): phone, the list it came from, when the person consented, and whether we hold an email
alter table leads add column if not exists phone text;
alter table leads add column if not exists source text;
alter table leads add column if not exists consent_at text;
alter table leads add column if not exists has_email integer;
alter table leads add column if not exists import_batch text;
create index if not exists leads_email_lower on leads (lower(email));
create index if not exists leads_phone on leads (phone);
update leads set has_email = case when coalesce(email, '') = '' then 0 else 1 end where has_email is null;
create table if not exists dial_calls (
  id bigserial primary key, lead_id bigint not null, agent text not null, mode text not null, phone text, status text,
  outcome text, notes text, follow_up_at bigint, follow_up_done integer not null default 0, duration integer not null default 0,
  provider_id text, recording text, answered_at bigint, started_at bigint not null, ended_at bigint, created_at bigint not null);
create index if not exists dial_calls_lead on dial_calls(lead_id, started_at);
create index if not exists dial_calls_agent on dial_calls(agent, started_at);
create index if not exists dial_calls_fu on dial_calls(follow_up_done, follow_up_at);
create table if not exists dial_locks (lead_id bigint primary key, agent text not null, until bigint not null);
create index if not exists lead_seq_due on lead_seq(status, next_at);
create index if not exists outbox_ws on outbox(workspace_id, created_at);
-- email deliverability (server/email-ops.js): addresses that bounced or complained, and webhook lookups by provider id
create table if not exists email_suppress (email text primary key, reason text not null, detail text, source text, at bigint not null);
create index if not exists outbox_pid on outbox(provider_id);
create index if not exists outbox_status on outbox(status, created_at);
create index if not exists pay_ws on payments(workspace_id, booking_id);
-- the daily sales operation (server/sales.js): stage changes, cash, refunds and the team's tallies, one row each
create table if not exists sales_events (id bigserial primary key, at bigint not null, day text not null, agent text, lead_id bigint, kind text not null,
  stage text, amount integer not null default 0, ref text unique, note text);
create index if not exists sales_events_day on sales_events(day, kind);
create index if not exists sales_events_lead on sales_events(lead_id, at);
-- ManyChat conversations (server/manychat.js): every DM message ManyChat sends us, and every reply we send back through ManyChat
create table if not exists dm_messages (id bigserial primary key, sub text not null, channel text not null, dir text not null, text text, meta text, created_at bigint not null);
create index if not exists dm_messages_sub on dm_messages(sub, created_at);
`;
