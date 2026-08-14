-- Command Center (juliet-web) support: table GRANTs, the two missing RLS
-- policies, and realtime for decisions. Additive and idempotent — safe to re-run,
-- destroys nothing. Apply with:  tsx --env-file=.env scripts/apply-sql.ts supabase/004_command_center.sql
--
-- Why each piece:
--  * The signed-in UI uses the ANON key and the `authenticated` role. RLS decides
--    which ROWS are visible, but the role still needs table-level GRANTs to touch
--    the table at all. Part B tables (decisions/call_logs/notifications/
--    opportunities) never got explicit grants, so add them.
--  * notifications had only a SELECT policy — mark-read needs UPDATE.
--  * opportunities had RLS enabled but NO policy (nobody could read under RLS) —
--    add a workspace-member SELECT policy via the existing is_workspace_member().
--  * decisions cards must vanish in realtime on approve/decline — add the table to
--    the supabase_realtime publication.

-- ---------- table GRANTs for the authenticated (signed-in) role ----------
grant select, update on public.decisions     to authenticated;
grant select          on public.call_logs     to authenticated;
grant select, update on public.notifications  to authenticated;
grant select          on public.opportunities to authenticated;

-- ---------- notifications: owner can mark their own read (UPDATE) ----------
drop policy if exists "owner updates notifications" on public.notifications;
create policy "owner updates notifications" on public.notifications
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- ---------- opportunities: any workspace member can read ----------
drop policy if exists "member reads opportunities" on public.opportunities;
create policy "member reads opportunities" on public.opportunities
  for select using (public.is_workspace_member(workspace_id, auth.uid()));

-- ---------- realtime for decisions (so approved/declined cards vanish live) ----------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'decisions'
    ) then
      execute 'alter publication supabase_realtime add table public.decisions';
    end if;
  end if;
end $$;
