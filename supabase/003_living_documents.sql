-- Phase 1: make documents LIVING and TEAM-WIDE.
--
-- Shift documents from owner-scoped silos to a workspace-scoped, versioned,
-- access-controlled library. document_versions already exists — it's the
-- "living" mechanism (each edit is a new version; the doc stays canonical).
--
-- Run this when you start Phase 1, not for the hackathon hero slice.

-- 1) Ensure documents carry a workspace and a visibility level.
alter table public.documents
  add column if not exists workspace_id uuid;

alter table public.documents
  add column if not exists visibility text not null default 'private'
    check (visibility in ('private', 'workspace', 'role'));

-- 'role' visibility uses this to gate which roles may read (e.g. ['owner','member']).
alter table public.documents
  add column if not exists allowed_roles text[] default '{}';

-- Backfill workspace_id for existing docs from their owner's active workspace,
-- then decide which become team-wide (visibility='workspace'). Example backfill:
--   update public.documents d set workspace_id = m.workspace_id
--   from public.workspace_members m where m.user_id = d.owner_user_id
--     and d.workspace_id is null;

-- 2) Add a role to workspace_members if not already present.
alter table public.workspace_members
  add column if not exists role text not null default 'member'
    check (role in ('owner', 'member', 'viewer'));

-- 3) Replace owner-only RLS with membership + visibility.
--    (Drop the old owner-only SELECT policy name used in the current migrations first.)
-- drop policy if exists "Users can view own documents" on public.documents;

create policy "team can read shared docs" on public.documents
  for select using (
    auth.uid() = owner_user_id
    or (
      visibility in ('workspace', 'role')
      and exists (
        select 1 from public.workspace_members m
        where m.workspace_id = documents.workspace_id
          and m.user_id = auth.uid()
          and (documents.visibility = 'workspace' or m.role = any (documents.allowed_roles))
      )
    )
  );

-- Writes stay with the owner (or an owner-role teammate) — tighten to taste.
create policy "owner writes docs" on public.documents
  for update using (auth.uid() = owner_user_id);

create index if not exists documents_workspace_idx
  on public.documents (workspace_id, visibility);
