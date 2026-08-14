-- Decision de-duplication. Give each decision a stable dedupe_key (a slug from the
-- source: task id, deadline id, or normalized subject). escalate_to_jason and the
-- sweep upsert on it — a re-escalation of the same issue refreshes one card
-- instead of piling up a new one every sweep. Additive + idempotent.
--   tsx --env-file=.env scripts/apply-sql.ts supabase/005_decisions_dedupe.sql

alter table public.decisions add column if not exists dedupe_key text;

-- Lookup path for the upsert: "is there already an open/approved card for this key?"
create index if not exists decisions_dedupe_idx
  on public.decisions (owner_user_id, dedupe_key, status);
