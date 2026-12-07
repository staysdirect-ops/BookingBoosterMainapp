-- Email deliverability (server/email-ops.js). The live Supabase function does not change tables itself,
-- so run this once in the Supabase SQL editor (or as a migration). Same as server/schema.js. Additive only.
-- email deliverability (server/email-ops.js): addresses that bounced or complained, and webhook lookups by provider id
create table if not exists email_suppress (email text primary key, reason text not null, detail text, source text, at bigint not null);
create index if not exists outbox_pid on outbox(provider_id);
create index if not exists outbox_status on outbox(status, created_at);
alter table email_suppress enable row level security; -- the app connects as the owner; nothing else may read the list
