-- Let the Command Center react live. Safe/idempotent-ish: skip any table already in the publication.
do $$
begin
  begin alter publication supabase_realtime add table public.decisions; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.readiness_flags; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.opportunities; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.notifications; exception when duplicate_object then null; end;
end $$;
