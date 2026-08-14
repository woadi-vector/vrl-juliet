-- Phase 0 tables: two-layer memory, the nudge channel, and opportunity discovery.

-- Personal memory — scoped to one teammate.
create table if not exists public.user_memory (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  workspace_id uuid,
  kind text not null default 'fact' check (kind in ('preference','fact','decision','pattern')),
  content text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Org knowledge — shared across the workspace, with a promotion/approval workflow.
create table if not exists public.org_knowledge (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  source_user_id uuid,
  kind text not null default 'fact' check (kind in ('preference','fact','decision','pattern')),
  content text not null,
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  approved_by uuid,
  created_at timestamptz not null default now(),
  approved_at timestamptz
);

-- Out-of-band nudges.
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  workspace_id uuid,
  title text not null,
  body text not null,
  urgency text not null default 'normal' check (urgency in ('low','normal','high')),
  channel text not null default 'auto' check (channel in ('auto','sms','push','email')),
  status text not null default 'sent',
  read_at timestamptz,
  created_at timestamptz not null default now()
);

-- Discovered federal opportunities.
create table if not exists public.opportunities (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  source text not null check (source in ('sam','sbir','grants')),
  external_id text not null,
  title text not null,
  agency text,
  url text,
  close_date date,
  set_aside text,
  naics text,
  summary text,
  fit_score numeric,
  status text not null default 'new' check (status in ('new','reviewing','pursuing','passed')),
  created_at timestamptz not null default now(),
  unique (workspace_id, source, external_id)
);

alter table public.user_memory enable row level security;
alter table public.org_knowledge enable row level security;
alter table public.notifications enable row level security;
alter table public.opportunities enable row level security;

-- Personal memory + notifications: owner-only. Org knowledge + opportunities: any workspace member.
create policy "own memory" on public.user_memory
  for select using (auth.uid() = user_id);
create policy "own notifications" on public.notifications
  for select using (auth.uid() = user_id);

-- NOTE: org_knowledge / opportunities policies should check workspace membership
-- (via public.workspace_members). Add once membership helper is confirmed, e.g.:
--   using (exists (select 1 from public.workspace_members m
--                  where m.workspace_id = org_knowledge.workspace_id and m.user_id = auth.uid()));

create index if not exists user_memory_idx on public.user_memory (user_id, created_at desc);
create index if not exists org_knowledge_idx on public.org_knowledge (workspace_id, status, created_at desc);
create index if not exists notifications_idx on public.notifications (user_id, created_at desc);
create index if not exists opportunities_idx on public.opportunities (workspace_id, status, close_date);
