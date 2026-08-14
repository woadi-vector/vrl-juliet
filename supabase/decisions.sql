-- New tables for the Strands rebuild. Run against the SAME Supabase project
-- Juliet already uses. These are the two the agent writes and the Lovable UI reads.

-- Decisions Juliet surfaces when she can't act autonomously.
create table if not exists public.decisions (
  id uuid primary key default gen_random_uuid(),
  owner_user_id uuid not null,
  workspace_id uuid,
  summary text not null,
  options jsonb not null default '[]',
  context text,
  urgency text not null default 'normal' check (urgency in ('low', 'normal', 'high')),
  status text not null default 'pending' check (status in ('pending', 'approved', 'declined', 'resolved')),
  resolution text,
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);

-- Every phone call Juliet places, with its structured result.
create table if not exists public.call_logs (
  id uuid primary key default gen_random_uuid(),
  owner_user_id uuid not null,
  workspace_id uuid,
  to_number text not null,
  audience text check (audience in ('teammate', 'approved_callback', 'customer')),
  task text not null,
  status text,
  result jsonb,
  calle_call_id text,
  created_at timestamptz not null default now()
);

alter table public.decisions enable row level security;
alter table public.call_logs enable row level security;

-- Match Juliet's existing owner-scoped access pattern. Tighten as needed.
create policy "owner reads decisions" on public.decisions
  for select using (auth.uid() = owner_user_id);
create policy "owner updates decisions" on public.decisions
  for update using (auth.uid() = owner_user_id);
create policy "owner reads call_logs" on public.call_logs
  for select using (auth.uid() = owner_user_id);

create index if not exists decisions_pending_idx
  on public.decisions (owner_user_id, status, created_at desc);
create index if not exists call_logs_recent_idx
  on public.call_logs (owner_user_id, created_at desc);
