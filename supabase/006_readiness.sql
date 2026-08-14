-- The Readiness Escalation Line: Juliet phones a role-based responder chain when
-- Echo flags an athlete RED, capturing a structured acknowledgment and escalating
-- until someone confirms. Additive + idempotent.
--   tsx --env-file=.env scripts/apply-sql.ts supabase/006_readiness.sql

-- A readiness classification that needs a human acknowledgment.
create table if not exists public.readiness_flags (
  id uuid primary key default gen_random_uuid(),
  owner_user_id uuid not null,
  workspace_id uuid,
  athlete_name text not null,
  team_id text,
  metric text,
  level text not null default 'red' check (level in ('green', 'amber', 'red')),
  driver text,
  recommendation text,
  status text not null default 'open'
    check (status in ('open', 'acknowledged', 'escalated', 'unacknowledged', 'closed')),
  acknowledged_by text,
  acknowledged_at timestamptz,
  created_at timestamptz not null default now()
);

-- Ordered responder chain per team. Phones MUST be on the CALL-E allowlist.
create table if not exists public.escalation_contacts (
  id uuid primary key default gen_random_uuid(),
  owner_user_id uuid not null,
  workspace_id uuid,
  team_id text,
  role text not null,
  name text,
  phone_e164 text not null,
  chain_order int not null,
  created_at timestamptz not null default now(),
  unique (owner_user_id, team_id, chain_order)
);

-- Link each call attempt to the flag + responder role it served.
alter table public.call_logs add column if not exists flag_id uuid;
alter table public.call_logs add column if not exists responder_role text;

alter table public.readiness_flags enable row level security;
alter table public.escalation_contacts enable row level security;

grant select on public.readiness_flags to authenticated;
grant select on public.escalation_contacts to authenticated;

-- Owner-only reads (same pattern as decisions/tasks) so the Command Center can
-- render a Readiness panel under RLS.
drop policy if exists "owner reads readiness_flags" on public.readiness_flags;
create policy "owner reads readiness_flags" on public.readiness_flags
  for select using (auth.uid() = owner_user_id);
drop policy if exists "owner reads escalation_contacts" on public.escalation_contacts;
create policy "owner reads escalation_contacts" on public.escalation_contacts
  for select using (auth.uid() = owner_user_id);

create index if not exists readiness_flags_idx on public.readiness_flags (owner_user_id, status, created_at desc);
create index if not exists escalation_contacts_idx on public.escalation_contacts (owner_user_id, team_id, chain_order);
create index if not exists call_logs_flag_idx on public.call_logs (flag_id);

-- Realtime so the Readiness panel reflects open → escalated → acknowledged live.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'readiness_flags'
    ) then
      execute 'alter publication supabase_realtime add table public.readiness_flags';
    end if;
  end if;
end $$;
