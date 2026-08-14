-- ============================================================
-- Juliet full schema for a fresh, self-owned Supabase project
-- Part A: 32 original Lovable migrations (in order)
-- Part B: juliet-strands new tables (decisions, memory, etc.)
-- Apply via psql/connection string. Then create a test auth user
-- and seed against its id (see the Claude Code instruction).
-- ============================================================

-- ===================== PART A: MIGRATIONS =====================

-- ---- migration: 20260524120041_16c04530-88db-497a-8688-c0d2af57f252.sql ----
CREATE TABLE public.notes (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  text TEXT NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

ALTER TABLE public.notes ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone can view notes" ON public.notes FOR SELECT USING (true);
CREATE POLICY "Anyone can insert notes" ON public.notes FOR INSERT WITH CHECK (true);
CREATE POLICY "Anyone can update notes" ON public.notes FOR UPDATE USING (true);
CREATE POLICY "Anyone can delete notes" ON public.notes FOR DELETE USING (true);

-- ---- migration: 20260524120100_a457e714-0ec3-4f35-9732-255783aed558.sql ----
DROP POLICY IF EXISTS "Anyone can view notes" ON public.notes;
DROP POLICY IF EXISTS "Anyone can insert notes" ON public.notes;
DROP POLICY IF EXISTS "Anyone can update notes" ON public.notes;
DROP POLICY IF EXISTS "Anyone can delete notes" ON public.notes;

-- ---- migration: 20260524131107_79719d5b-55b1-4979-8daa-a6a1a78e7c80.sql ----
CREATE TABLE public.deadlines (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  name TEXT NOT NULL,
  due_date DATE NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

-- Enable Row Level Security
ALTER TABLE public.deadlines ENABLE ROW LEVEL SECURITY;

-- Public read policy (deadlines are project-wide, not user-specific)
CREATE POLICY "Anyone can read deadlines"
ON public.deadlines
FOR SELECT
TO anon, authenticated
USING (true);

-- Admin-only insert/update/delete (using simple true for now since no auth enforced yet)
CREATE POLICY "Anyone can insert deadlines"
ON public.deadlines
FOR INSERT
TO anon, authenticated
WITH CHECK (true);

CREATE POLICY "Anyone can update deadlines"
ON public.deadlines
FOR UPDATE
TO anon, authenticated
USING (true);

CREATE POLICY "Anyone can delete deadlines"
ON public.deadlines
FOR DELETE
TO anon, authenticated
USING (true);

-- Seed initial deadlines
INSERT INTO public.deadlines (name, due_date) VALUES
  ('NV033 (Navy SBIR)', '2026-06-03'),
  ('ARC Prize Milestone 1', '2026-06-30'),
  ('ARC Prize final', '2026-11-02');

-- ---- migration: 20260524132642_6f0850c6-1603-40da-a2fd-cad2714e37fe.sql ----
CREATE TABLE public.proposals (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  name TEXT NOT NULL,
  status TEXT NOT NULL,
  due_date DATE,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

ALTER TABLE public.proposals ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone can read proposals"
ON public.proposals
FOR SELECT
TO anon, authenticated
USING (true);

CREATE POLICY "Anyone can insert proposals"
ON public.proposals
FOR INSERT
TO anon, authenticated
WITH CHECK (true);

CREATE POLICY "Anyone can update proposals"
ON public.proposals
FOR UPDATE
TO anon, authenticated
USING (true);

CREATE POLICY "Anyone can delete proposals"
ON public.proposals
FOR DELETE
TO anon, authenticated
USING (true);

INSERT INTO public.proposals (name, status, due_date) VALUES
('NV033 (Navy SBIR)', 'drafting', '2026-06-03'),
('AFWERX 26.1', 'submitted', NULL),
('AFRL CHEERS', 'in technical review', NULL),
('USSOCOM BAA', 'pre-proposal submitted', NULL),
('AAL white paper', 'submitted', NULL),
('MHSRS abstract', 'submitted', NULL),
('NSF I-Corps (Vanderbilt)', 'active cohort', NULL),
('PenFed Foundation', 'finalist', NULL);

-- ---- migration: 20260524153929_b10a4876-fe97-46c5-bd8b-195922c5f4c9.sql ----
CREATE TABLE public.contacts (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  name TEXT NOT NULL,
  context TEXT NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

ALTER TABLE public.contacts ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone can read contacts" ON public.contacts FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "Anyone can insert contacts" ON public.contacts FOR INSERT TO anon, authenticated WITH CHECK (true);
CREATE POLICY "Anyone can update contacts" ON public.contacts FOR UPDATE TO anon, authenticated USING (true);
CREATE POLICY "Anyone can delete contacts" ON public.contacts FOR DELETE TO anon, authenticated USING (true);

INSERT INTO public.contacts (name, context) VALUES
('LT Brittany Neilson', 'PhD, NAWCAD — key Navy government contact, genuinely interested in collaborating'),
('Galen Longo', 'Advisor at TSBDC/MTSU — gives feedback on investor materials'),
('Andrew Keen', 'Clinical Advisor (HealthTrust/HCA)'),
('David Phelps', 'Exit Strategy Advisor (CEO, CreoSalus)'),
('Bryan Kiple', 'Hardware Design Advisor (Google)');

-- ---- migration: 20260524160041_6faf90db-e3fe-4bd4-80db-2e39c59e5e00.sql ----
-- Create arc_tracker table
CREATE TABLE public.arc_tracker (
    id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
    name TEXT NOT NULL,
    date DATE,
    details TEXT,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

-- Enable Row Level Security
ALTER TABLE public.arc_tracker ENABLE ROW LEVEL SECURITY;

-- Permissive policies (matches other tool tables)
CREATE POLICY "Anyone can read arc_tracker"
    ON public.arc_tracker
    FOR SELECT
    TO anon, authenticated
    USING (true);

CREATE POLICY "Anyone can insert arc_tracker"
    ON public.arc_tracker
    FOR INSERT
    TO anon, authenticated
    WITH CHECK (true);

CREATE POLICY "Anyone can update arc_tracker"
    ON public.arc_tracker
    FOR UPDATE
    TO anon, authenticated
    USING (true);

CREATE POLICY "Anyone can delete arc_tracker"
    ON public.arc_tracker
    FOR DELETE
    TO anon, authenticated
    USING (true);

-- Seed data
INSERT INTO public.arc_tracker (name, date, details) VALUES
    ('Milestone 1', '2026-06-30', '$25K'),
    ('Final deadline', '2026-11-02', NULL),
    ('Total prize pool', NULL, '$850K'),
    ('Open-source requirement', NULL, 'Winners must open-source under CC-BY 4.0. Jason has H100s available.');

-- ---- migration: 20260524171702_e573879e-e4c5-4a5e-b4e4-1a896736460d.sql ----
CREATE TABLE public.chat_messages (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  session_id text NOT NULL,
  role text NOT NULL,
  content text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_chat_messages_session ON public.chat_messages (session_id, created_at);

ALTER TABLE public.chat_messages ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone can read chat_messages" ON public.chat_messages FOR SELECT USING (true);
CREATE POLICY "Anyone can insert chat_messages" ON public.chat_messages FOR INSERT WITH CHECK (true);
CREATE POLICY "Anyone can update chat_messages" ON public.chat_messages FOR UPDATE USING (true);
CREATE POLICY "Anyone can delete chat_messages" ON public.chat_messages FOR DELETE USING (true);

-- ---- migration: 20260525082457_36e74c36-c033-4dd6-b20d-2344f476cbab.sql ----

-- 1. Add owner_user_id column to all tables (nullable for backfill)
ALTER TABLE public.proposals    ADD COLUMN IF NOT EXISTS owner_user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public.deadlines    ADD COLUMN IF NOT EXISTS owner_user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public.contacts     ADD COLUMN IF NOT EXISTS owner_user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public.arc_tracker  ADD COLUMN IF NOT EXISTS owner_user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public.notes        ADD COLUMN IF NOT EXISTS owner_user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public.chat_messages ADD COLUMN IF NOT EXISTS owner_user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE;

-- 2. Default new rows to auth.uid()
ALTER TABLE public.proposals    ALTER COLUMN owner_user_id SET DEFAULT auth.uid();
ALTER TABLE public.deadlines    ALTER COLUMN owner_user_id SET DEFAULT auth.uid();
ALTER TABLE public.contacts     ALTER COLUMN owner_user_id SET DEFAULT auth.uid();
ALTER TABLE public.arc_tracker  ALTER COLUMN owner_user_id SET DEFAULT auth.uid();
ALTER TABLE public.notes        ALTER COLUMN owner_user_id SET DEFAULT auth.uid();
ALTER TABLE public.chat_messages ALTER COLUMN owner_user_id SET DEFAULT auth.uid();

-- 3. Drop existing permissive policies
DROP POLICY IF EXISTS "Anyone can read proposals"     ON public.proposals;
DROP POLICY IF EXISTS "Anyone can insert proposals"   ON public.proposals;
DROP POLICY IF EXISTS "Anyone can update proposals"   ON public.proposals;
DROP POLICY IF EXISTS "Anyone can delete proposals"   ON public.proposals;

DROP POLICY IF EXISTS "Anyone can read deadlines"     ON public.deadlines;
DROP POLICY IF EXISTS "Anyone can insert deadlines"   ON public.deadlines;
DROP POLICY IF EXISTS "Anyone can update deadlines"   ON public.deadlines;
DROP POLICY IF EXISTS "Anyone can delete deadlines"   ON public.deadlines;

DROP POLICY IF EXISTS "Anyone can read contacts"      ON public.contacts;
DROP POLICY IF EXISTS "Anyone can insert contacts"    ON public.contacts;
DROP POLICY IF EXISTS "Anyone can update contacts"    ON public.contacts;
DROP POLICY IF EXISTS "Anyone can delete contacts"    ON public.contacts;

DROP POLICY IF EXISTS "Anyone can read arc_tracker"   ON public.arc_tracker;
DROP POLICY IF EXISTS "Anyone can insert arc_tracker" ON public.arc_tracker;
DROP POLICY IF EXISTS "Anyone can update arc_tracker" ON public.arc_tracker;
DROP POLICY IF EXISTS "Anyone can delete arc_tracker" ON public.arc_tracker;

DROP POLICY IF EXISTS "Anyone can read chat_messages"   ON public.chat_messages;
DROP POLICY IF EXISTS "Anyone can insert chat_messages" ON public.chat_messages;
DROP POLICY IF EXISTS "Anyone can update chat_messages" ON public.chat_messages;
DROP POLICY IF EXISTS "Anyone can delete chat_messages" ON public.chat_messages;

-- 4. Ensure RLS is enabled on all tables (notes already had it on)
ALTER TABLE public.proposals     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.deadlines     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contacts      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.arc_tracker   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notes         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_messages ENABLE ROW LEVEL SECURITY;

-- 5. Owner-only policies for each table
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['proposals','deadlines','contacts','arc_tracker','notes','chat_messages']
  LOOP
    EXECUTE format('CREATE POLICY "Owner can select %1$s" ON public.%1$s FOR SELECT TO authenticated USING (auth.uid() = owner_user_id)', t);
    EXECUTE format('CREATE POLICY "Owner can insert %1$s" ON public.%1$s FOR INSERT TO authenticated WITH CHECK (auth.uid() = owner_user_id)', t);
    EXECUTE format('CREATE POLICY "Owner can update %1$s" ON public.%1$s FOR UPDATE TO authenticated USING (auth.uid() = owner_user_id) WITH CHECK (auth.uid() = owner_user_id)', t);
    EXECUTE format('CREATE POLICY "Owner can delete %1$s" ON public.%1$s FOR DELETE TO authenticated USING (auth.uid() = owner_user_id)', t);
  END LOOP;
END $$;

-- 6. One-time backfill: first user to sign up inherits all orphaned rows
CREATE OR REPLACE FUNCTION public.claim_legacy_rows()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Only the very first user (id-ordered) claims legacy rows
  IF (SELECT COUNT(*) FROM auth.users) = 1 THEN
    UPDATE public.proposals     SET owner_user_id = NEW.id WHERE owner_user_id IS NULL;
    UPDATE public.deadlines     SET owner_user_id = NEW.id WHERE owner_user_id IS NULL;
    UPDATE public.contacts      SET owner_user_id = NEW.id WHERE owner_user_id IS NULL;
    UPDATE public.arc_tracker   SET owner_user_id = NEW.id WHERE owner_user_id IS NULL;
    UPDATE public.notes         SET owner_user_id = NEW.id WHERE owner_user_id IS NULL;
    UPDATE public.chat_messages SET owner_user_id = NEW.id WHERE owner_user_id IS NULL;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS claim_legacy_rows_trigger ON auth.users;
CREATE TRIGGER claim_legacy_rows_trigger
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.claim_legacy_rows();


-- ---- migration: 20260525082513_65922400-8629-44a1-b797-dc9558382327.sql ----

REVOKE EXECUTE ON FUNCTION public.claim_legacy_rows() FROM PUBLIC, anon, authenticated;


-- ---- migration: 20260525082816_d2ad5f0c-731f-4430-908d-aeaeaacc91d6.sql ----
ALTER TABLE public.chat_messages ALTER COLUMN session_id DROP NOT NULL;

-- ---- migration: 20260607164516_a3b642ff-f39c-46cf-bec8-6792e69cee1a.sql ----
ALTER TABLE public.proposals ADD COLUMN IF NOT EXISTS amount NUMERIC;

-- ---- migration: 20260607171931_fafc5a94-00e7-4412-b751-848a931bf6cc.sql ----
DELETE FROM public.chat_messages
WHERE id IN ('b46853dc-f096-4da3-9444-cea7597988d9', '6b9538a5-2b35-4b4f-9d87-dba60d1d6f62');

-- ---- migration: 20260607172431_f1d9c855-a5cc-4fb4-b021-6dbc53d125b9.sql ----
DELETE FROM public.chat_messages
WHERE role = 'assistant'
  AND content LIKE '%. Here''s where things stand:%';

-- ---- migration: 20260607172555_f234f54c-009c-4d98-b94e-48bba148b2cd.sql ----
ALTER TABLE public.proposals
  ADD COLUMN IF NOT EXISTS deliverable_due_date date,
  ADD COLUMN IF NOT EXISTS deliverable_requirements text,
  ADD COLUMN IF NOT EXISTS announcement_date date;

-- ---- migration: 20260607172918_71a544dc-44a8-430c-ab89-238af8e9021a.sql ----

CREATE TABLE public.documents (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  owner_user_id UUID NOT NULL DEFAULT auth.uid(),
  filename TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'other' CHECK (category IN ('proposal','budget','contract','research','marketing','other')),
  current_version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (owner_user_id, filename)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.documents TO authenticated;
GRANT ALL ON public.documents TO service_role;
ALTER TABLE public.documents ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owner can select documents" ON public.documents FOR SELECT TO authenticated USING (auth.uid() = owner_user_id);
CREATE POLICY "Owner can insert documents" ON public.documents FOR INSERT TO authenticated WITH CHECK (auth.uid() = owner_user_id);
CREATE POLICY "Owner can update documents" ON public.documents FOR UPDATE TO authenticated USING (auth.uid() = owner_user_id) WITH CHECK (auth.uid() = owner_user_id);
CREATE POLICY "Owner can delete documents" ON public.documents FOR DELETE TO authenticated USING (auth.uid() = owner_user_id);

CREATE TABLE public.document_versions (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  document_id UUID NOT NULL REFERENCES public.documents(id) ON DELETE CASCADE,
  owner_user_id UUID NOT NULL DEFAULT auth.uid(),
  version_number INTEGER NOT NULL,
  storage_path TEXT NOT NULL,
  file_size BIGINT NOT NULL DEFAULT 0,
  content_type TEXT,
  extracted_text TEXT,
  notes TEXT,
  uploaded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (document_id, version_number)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.document_versions TO authenticated;
GRANT ALL ON public.document_versions TO service_role;
ALTER TABLE public.document_versions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owner can select document_versions" ON public.document_versions FOR SELECT TO authenticated USING (auth.uid() = owner_user_id);
CREATE POLICY "Owner can insert document_versions" ON public.document_versions FOR INSERT TO authenticated WITH CHECK (auth.uid() = owner_user_id);
CREATE POLICY "Owner can update document_versions" ON public.document_versions FOR UPDATE TO authenticated USING (auth.uid() = owner_user_id) WITH CHECK (auth.uid() = owner_user_id);
CREATE POLICY "Owner can delete document_versions" ON public.document_versions FOR DELETE TO authenticated USING (auth.uid() = owner_user_id);

CREATE INDEX documents_owner_idx ON public.documents(owner_user_id);
CREATE INDEX document_versions_doc_idx ON public.document_versions(document_id);

CREATE OR REPLACE FUNCTION public.touch_updated_at() RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public AS $$
BEGIN NEW.updated_at = now(); RETURN NEW; END; $$;

CREATE TRIGGER documents_touch_updated_at BEFORE UPDATE ON public.documents
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- Storage RLS: owner-scoped by first path segment = user id
CREATE POLICY "Owner can read documents bucket"
  ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'documents' AND auth.uid()::text = (storage.foldername(name))[1]);
CREATE POLICY "Owner can upload documents bucket"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'documents' AND auth.uid()::text = (storage.foldername(name))[1]);
CREATE POLICY "Owner can update documents bucket"
  ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'documents' AND auth.uid()::text = (storage.foldername(name))[1]);
CREATE POLICY "Owner can delete documents bucket"
  ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'documents' AND auth.uid()::text = (storage.foldername(name))[1]);


-- ---- migration: 20260607174614_c830844d-c615-4a86-a28a-924183216831.sql ----

CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

-- Per-user settings for briefs & sync
CREATE TABLE public.user_settings (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text,
  timezone text NOT NULL DEFAULT 'America/New_York',
  briefs_enabled boolean NOT NULL DEFAULT true,
  morning_brief_hour int NOT NULL DEFAULT 7,
  evening_brief_hour int NOT NULL DEFAULT 18,
  weekly_retro_dow int NOT NULL DEFAULT 5,    -- 0=Sun..6=Sat, 5=Fri
  weekly_retro_hour int NOT NULL DEFAULT 16,
  quiet_hours_start int,                       -- 0-23 (optional)
  quiet_hours_end int,                         -- 0-23
  beacon_sync_enabled boolean NOT NULL DEFAULT true,
  beacon_sync_hour int NOT NULL DEFAULT 2,     -- nightly hour local
  last_morning_sent_date date,
  last_evening_sent_date date,
  last_weekly_sent_date date,
  last_beacon_sync_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.user_settings TO authenticated;
GRANT ALL ON public.user_settings TO service_role;
ALTER TABLE public.user_settings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owner manages user_settings" ON public.user_settings
  FOR ALL TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE TRIGGER user_settings_touch BEFORE UPDATE ON public.user_settings
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- Reminders (for future Gmail/email triage; populated now empty)
CREATE TABLE public.reminders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  text text NOT NULL,
  due_at timestamptz,
  source text,                                 -- e.g. 'manual','gmail','calendar'
  done boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.reminders TO authenticated;
GRANT ALL ON public.reminders TO service_role;
ALTER TABLE public.reminders ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owner manages reminders" ON public.reminders
  FOR ALL TO authenticated USING (auth.uid() = owner_user_id) WITH CHECK (auth.uid() = owner_user_id);

-- Job run log
CREATE TABLE public.scheduled_jobs_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_name text NOT NULL,
  user_id uuid,
  ran_at timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL,
  details text
);
GRANT SELECT ON public.scheduled_jobs_log TO authenticated;
GRANT ALL ON public.scheduled_jobs_log TO service_role;
ALTER TABLE public.scheduled_jobs_log ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owner reads own job log" ON public.scheduled_jobs_log
  FOR SELECT TO authenticated USING (auth.uid() = user_id);


-- ---- migration: 20260607174856_b7ab74e2-344e-4f45-add5-3522ce032f07.sql ----

DO $$
BEGIN
  PERFORM cron.unschedule('ea-scheduler-hourly')
  WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname='ea-scheduler-hourly');
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

SELECT cron.schedule(
  'ea-scheduler-hourly',
  '0 * * * *',
  $cron$
  SELECT net.http_post(
    url := 'https://exeassist.lovable.app/api/public/hooks/scheduler',
    headers := '{"Content-Type":"application/json","apikey":"eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Iml6ZHllZXdxcWFseXJ5cXZmIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzk1ODk3OTQsImV4cCI6MjA5NTE2NTc5NH0.SqI1bXIBXzCtjYinKIgftHqiDRV3lUoaoNt8PXs0CoU"}'::jsonb,
    body := '{}'::jsonb
  );
  $cron$
);


-- ---- migration: 20260607174919_faff8f56-3f75-4213-81b8-1761dd7040d9.sql ----

SELECT cron.unschedule('ea-scheduler-hourly');

SELECT cron.schedule(
  'ea-scheduler-hourly',
  '0 * * * *',
  $cron$
  SELECT net.http_post(
    url := 'https://exeassist.lovable.app/api/public/hooks/scheduler',
    headers := '{"Content-Type":"application/json","apikey":"eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Iml6ZHllZXdxcWJna3FsYXJ5cXZmIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzk1ODk3OTQsImV4cCI6MjA5NTE2NTc5NH0.SqI1bXIBXzCtjYinKIgftHqiDRV3lUoaoNt8PXs0CoU"}'::jsonb,
    body := '{}'::jsonb
  );
  $cron$
);


-- ---- migration: 20260607181645_37f75432-9703-453a-a75f-57cff39bafbe.sql ----
CREATE TABLE public.tasks (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  owner_user_id uuid NOT NULL DEFAULT auth.uid(),
  title text NOT NULL,
  notes text,
  priority text NOT NULL DEFAULT 'med',
  status text NOT NULL DEFAULT 'open',
  due_at timestamptz,
  snooze_until timestamptz,
  source text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.tasks TO authenticated;
GRANT ALL ON public.tasks TO service_role;

ALTER TABLE public.tasks ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Owner manages tasks" ON public.tasks
  FOR ALL TO authenticated
  USING (auth.uid() = owner_user_id)
  WITH CHECK (auth.uid() = owner_user_id);

CREATE TRIGGER tasks_touch_updated_at
  BEFORE UPDATE ON public.tasks
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE INDEX tasks_owner_status_idx ON public.tasks (owner_user_id, status, due_at);

ALTER TABLE public.user_settings
  ADD COLUMN IF NOT EXISTS meeting_prep_hour integer NOT NULL DEFAULT 22,
  ADD COLUMN IF NOT EXISTS last_meeting_prep_sent_date date,
  ADD COLUMN IF NOT EXISTS last_post_meeting_sent_date date;


-- ---- migration: 20260607182528_c14d9ecf-5f76-4258-bfbd-4dd1c7af1307.sql ----

ALTER TABLE public.proposals
  ADD COLUMN IF NOT EXISTS funder text,
  ADD COLUMN IF NOT EXISTS win_probability smallint,
  ADD COLUMN IF NOT EXISTS win_loss_reason text,
  ADD COLUMN IF NOT EXISTS decided_at date,
  ADD COLUMN IF NOT EXISTS tags text[];

ALTER TABLE public.contacts
  ADD COLUMN IF NOT EXISTS email text,
  ADD COLUMN IF NOT EXISTS org text,
  ADD COLUMN IF NOT EXISTS role text,
  ADD COLUMN IF NOT EXISTS last_interaction_at timestamptz;

CREATE TABLE IF NOT EXISTS public.contact_interactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id uuid NOT NULL DEFAULT auth.uid(),
  contact_id uuid,
  contact_name text NOT NULL,
  kind text NOT NULL DEFAULT 'note',
  occurred_at timestamptz NOT NULL DEFAULT now(),
  summary text NOT NULL,
  source text,
  created_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.contact_interactions TO authenticated;
GRANT ALL ON public.contact_interactions TO service_role;

ALTER TABLE public.contact_interactions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Owner manages contact_interactions"
  ON public.contact_interactions FOR ALL
  TO authenticated
  USING (auth.uid() = owner_user_id)
  WITH CHECK (auth.uid() = owner_user_id);

CREATE INDEX IF NOT EXISTS contact_interactions_owner_occurred_idx
  ON public.contact_interactions (owner_user_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS contact_interactions_contact_idx
  ON public.contact_interactions (owner_user_id, contact_id);


-- ---- migration: 20260607183917_3c7baae4-2ca3-4800-89fa-23c185b4765e.sql ----

-- =====================================================================
-- RUN 7: WORKSPACES + SHARED FOLDERS + TEAM CALENDAR
-- =====================================================================

-- ---------- 1. Core workspace tables ----------

CREATE TABLE public.workspaces (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.workspaces TO authenticated;
GRANT ALL ON public.workspaces TO service_role;
ALTER TABLE public.workspaces ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.workspace_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  role text NOT NULL DEFAULT 'member' CHECK (role IN ('owner','admin','member')),
  joined_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, user_id)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.workspace_members TO authenticated;
GRANT ALL ON public.workspace_members TO service_role;
ALTER TABLE public.workspace_members ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.workspace_invites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  email text NOT NULL,
  role text NOT NULL DEFAULT 'member' CHECK (role IN ('owner','admin','member')),
  token text NOT NULL UNIQUE DEFAULT encode(gen_random_bytes(24), 'hex'),
  invited_by uuid NOT NULL,
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '14 days'),
  accepted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.workspace_invites TO authenticated;
GRANT ALL ON public.workspace_invites TO service_role;
ALTER TABLE public.workspace_invites ENABLE ROW LEVEL SECURITY;

-- ---------- 2. Security definer helpers (avoid recursive RLS) ----------

CREATE OR REPLACE FUNCTION public.is_workspace_member(_workspace_id uuid, _user_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.workspace_members
    WHERE workspace_id = _workspace_id AND user_id = _user_id
  );
$$;

CREATE OR REPLACE FUNCTION public.workspace_role(_workspace_id uuid, _user_id uuid)
RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT role FROM public.workspace_members
  WHERE workspace_id = _workspace_id AND user_id = _user_id LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.is_workspace_admin(_workspace_id uuid, _user_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.workspace_members
    WHERE workspace_id = _workspace_id
      AND user_id = _user_id
      AND role IN ('owner','admin')
  );
$$;

-- ---------- 3. RLS for workspace tables ----------

CREATE POLICY "Members can view workspaces" ON public.workspaces
  FOR SELECT TO authenticated
  USING (public.is_workspace_member(id, auth.uid()));

CREATE POLICY "Anyone authenticated can create workspaces" ON public.workspaces
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = created_by);

CREATE POLICY "Admins can update workspace" ON public.workspaces
  FOR UPDATE TO authenticated
  USING (public.is_workspace_admin(id, auth.uid()))
  WITH CHECK (public.is_workspace_admin(id, auth.uid()));

CREATE POLICY "Owners can delete workspace" ON public.workspaces
  FOR DELETE TO authenticated
  USING (public.workspace_role(id, auth.uid()) = 'owner');

CREATE POLICY "Members can view membership" ON public.workspace_members
  FOR SELECT TO authenticated
  USING (public.is_workspace_member(workspace_id, auth.uid()));

CREATE POLICY "Admins can add members" ON public.workspace_members
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_workspace_admin(workspace_id, auth.uid())
    OR NOT EXISTS (SELECT 1 FROM public.workspace_members wm WHERE wm.workspace_id = workspace_members.workspace_id)
  );

CREATE POLICY "Admins can update members" ON public.workspace_members
  FOR UPDATE TO authenticated
  USING (public.is_workspace_admin(workspace_id, auth.uid()))
  WITH CHECK (public.is_workspace_admin(workspace_id, auth.uid()));

CREATE POLICY "Admins or self can remove members" ON public.workspace_members
  FOR DELETE TO authenticated
  USING (
    public.is_workspace_admin(workspace_id, auth.uid())
    OR user_id = auth.uid()
  );

CREATE POLICY "Members can view invites" ON public.workspace_invites
  FOR SELECT TO authenticated
  USING (public.is_workspace_member(workspace_id, auth.uid()));

CREATE POLICY "Admins can create invites" ON public.workspace_invites
  FOR INSERT TO authenticated
  WITH CHECK (public.is_workspace_admin(workspace_id, auth.uid()) AND invited_by = auth.uid());

CREATE POLICY "Admins can update invites" ON public.workspace_invites
  FOR UPDATE TO authenticated
  USING (public.is_workspace_admin(workspace_id, auth.uid()))
  WITH CHECK (public.is_workspace_admin(workspace_id, auth.uid()));

CREATE POLICY "Admins can delete invites" ON public.workspace_invites
  FOR DELETE TO authenticated
  USING (public.is_workspace_admin(workspace_id, auth.uid()));

-- ---------- 4. Backfill: one workspace per existing user ----------

DO $$
DECLARE
  u record;
  new_ws_id uuid;
BEGIN
  FOR u IN SELECT id, COALESCE(email, 'user') AS email FROM auth.users LOOP
    INSERT INTO public.workspaces (name, created_by)
    VALUES (split_part(u.email, '@', 1) || '''s Workspace', u.id)
    RETURNING id INTO new_ws_id;

    INSERT INTO public.workspace_members (workspace_id, user_id, role)
    VALUES (new_ws_id, u.id, 'owner');
  END LOOP;
END $$;

-- ---------- 5. Add workspace_id to existing tables (nullable, backfill, set NOT NULL) ----------

ALTER TABLE public.proposals            ADD COLUMN workspace_id uuid;
ALTER TABLE public.deadlines            ADD COLUMN workspace_id uuid;
ALTER TABLE public.contacts             ADD COLUMN workspace_id uuid;
ALTER TABLE public.contact_interactions ADD COLUMN workspace_id uuid;
ALTER TABLE public.arc_tracker          ADD COLUMN workspace_id uuid;
ALTER TABLE public.notes                ADD COLUMN workspace_id uuid;
ALTER TABLE public.chat_messages        ADD COLUMN workspace_id uuid;
ALTER TABLE public.tasks                ADD COLUMN workspace_id uuid;
ALTER TABLE public.reminders            ADD COLUMN workspace_id uuid;
ALTER TABLE public.documents            ADD COLUMN workspace_id uuid;
ALTER TABLE public.document_versions    ADD COLUMN workspace_id uuid;

-- Backfill each row's workspace_id from its owner's personal workspace
UPDATE public.proposals p            SET workspace_id = wm.workspace_id FROM public.workspace_members wm WHERE wm.user_id = p.owner_user_id AND p.workspace_id IS NULL;
UPDATE public.deadlines p            SET workspace_id = wm.workspace_id FROM public.workspace_members wm WHERE wm.user_id = p.owner_user_id AND p.workspace_id IS NULL;
UPDATE public.contacts p             SET workspace_id = wm.workspace_id FROM public.workspace_members wm WHERE wm.user_id = p.owner_user_id AND p.workspace_id IS NULL;
UPDATE public.contact_interactions p SET workspace_id = wm.workspace_id FROM public.workspace_members wm WHERE wm.user_id = p.owner_user_id AND p.workspace_id IS NULL;
UPDATE public.arc_tracker p          SET workspace_id = wm.workspace_id FROM public.workspace_members wm WHERE wm.user_id = p.owner_user_id AND p.workspace_id IS NULL;
UPDATE public.notes p                SET workspace_id = wm.workspace_id FROM public.workspace_members wm WHERE wm.user_id = p.owner_user_id AND p.workspace_id IS NULL;
UPDATE public.chat_messages p        SET workspace_id = wm.workspace_id FROM public.workspace_members wm WHERE wm.user_id = p.owner_user_id AND p.workspace_id IS NULL;
UPDATE public.tasks p                SET workspace_id = wm.workspace_id FROM public.workspace_members wm WHERE wm.user_id = p.owner_user_id AND p.workspace_id IS NULL;
UPDATE public.reminders p            SET workspace_id = wm.workspace_id FROM public.workspace_members wm WHERE wm.user_id = p.owner_user_id AND p.workspace_id IS NULL;
UPDATE public.documents p            SET workspace_id = wm.workspace_id FROM public.workspace_members wm WHERE wm.user_id = p.owner_user_id AND p.workspace_id IS NULL;
UPDATE public.document_versions p    SET workspace_id = wm.workspace_id FROM public.workspace_members wm WHERE wm.user_id = p.owner_user_id AND p.workspace_id IS NULL;

-- Delete any orphan rows that still have no workspace (shouldn't happen, but defensive)
DELETE FROM public.contact_interactions WHERE workspace_id IS NULL;
DELETE FROM public.proposals            WHERE workspace_id IS NULL;
DELETE FROM public.deadlines            WHERE workspace_id IS NULL;
DELETE FROM public.contacts             WHERE workspace_id IS NULL;
DELETE FROM public.arc_tracker          WHERE workspace_id IS NULL;
DELETE FROM public.notes                WHERE workspace_id IS NULL;
DELETE FROM public.chat_messages        WHERE workspace_id IS NULL;
DELETE FROM public.tasks                WHERE workspace_id IS NULL;
DELETE FROM public.reminders            WHERE workspace_id IS NULL;
DELETE FROM public.document_versions    WHERE workspace_id IS NULL;
DELETE FROM public.documents            WHERE workspace_id IS NULL;

-- Enforce NOT NULL + add FKs
ALTER TABLE public.proposals            ALTER COLUMN workspace_id SET NOT NULL, ADD CONSTRAINT proposals_workspace_fk            FOREIGN KEY (workspace_id) REFERENCES public.workspaces(id) ON DELETE CASCADE;
ALTER TABLE public.deadlines            ALTER COLUMN workspace_id SET NOT NULL, ADD CONSTRAINT deadlines_workspace_fk            FOREIGN KEY (workspace_id) REFERENCES public.workspaces(id) ON DELETE CASCADE;
ALTER TABLE public.contacts             ALTER COLUMN workspace_id SET NOT NULL, ADD CONSTRAINT contacts_workspace_fk             FOREIGN KEY (workspace_id) REFERENCES public.workspaces(id) ON DELETE CASCADE;
ALTER TABLE public.contact_interactions ALTER COLUMN workspace_id SET NOT NULL, ADD CONSTRAINT contact_interactions_workspace_fk FOREIGN KEY (workspace_id) REFERENCES public.workspaces(id) ON DELETE CASCADE;
ALTER TABLE public.arc_tracker          ALTER COLUMN workspace_id SET NOT NULL, ADD CONSTRAINT arc_tracker_workspace_fk          FOREIGN KEY (workspace_id) REFERENCES public.workspaces(id) ON DELETE CASCADE;
ALTER TABLE public.notes                ALTER COLUMN workspace_id SET NOT NULL, ADD CONSTRAINT notes_workspace_fk                FOREIGN KEY (workspace_id) REFERENCES public.workspaces(id) ON DELETE CASCADE;
ALTER TABLE public.chat_messages        ALTER COLUMN workspace_id SET NOT NULL, ADD CONSTRAINT chat_messages_workspace_fk        FOREIGN KEY (workspace_id) REFERENCES public.workspaces(id) ON DELETE CASCADE;
ALTER TABLE public.tasks                ALTER COLUMN workspace_id SET NOT NULL, ADD CONSTRAINT tasks_workspace_fk                FOREIGN KEY (workspace_id) REFERENCES public.workspaces(id) ON DELETE CASCADE;
ALTER TABLE public.reminders            ALTER COLUMN workspace_id SET NOT NULL, ADD CONSTRAINT reminders_workspace_fk            FOREIGN KEY (workspace_id) REFERENCES public.workspaces(id) ON DELETE CASCADE;
ALTER TABLE public.documents            ALTER COLUMN workspace_id SET NOT NULL, ADD CONSTRAINT documents_workspace_fk            FOREIGN KEY (workspace_id) REFERENCES public.workspaces(id) ON DELETE CASCADE;
ALTER TABLE public.document_versions    ALTER COLUMN workspace_id SET NOT NULL, ADD CONSTRAINT document_versions_workspace_fk    FOREIGN KEY (workspace_id) REFERENCES public.workspaces(id) ON DELETE CASCADE;

-- ---------- 6. Tasks: assignee ----------
ALTER TABLE public.tasks ADD COLUMN assignee_user_id uuid;

-- ---------- 7. Folders + document visibility ----------

CREATE TABLE public.folders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  parent_folder_id uuid REFERENCES public.folders(id) ON DELETE CASCADE,
  name text NOT NULL,
  visibility text NOT NULL DEFAULT 'private' CHECK (visibility IN ('private','workspace')),
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.folders TO authenticated;
GRANT ALL ON public.folders TO service_role;
ALTER TABLE public.folders ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Members can view shared folders or own private folders" ON public.folders
  FOR SELECT TO authenticated
  USING (
    public.is_workspace_member(workspace_id, auth.uid())
    AND (visibility = 'workspace' OR created_by = auth.uid())
  );

CREATE POLICY "Members can create folders" ON public.folders
  FOR INSERT TO authenticated
  WITH CHECK (public.is_workspace_member(workspace_id, auth.uid()) AND created_by = auth.uid());

CREATE POLICY "Creator or admin can update folders" ON public.folders
  FOR UPDATE TO authenticated
  USING (
    public.is_workspace_member(workspace_id, auth.uid())
    AND (created_by = auth.uid() OR public.is_workspace_admin(workspace_id, auth.uid()))
  )
  WITH CHECK (public.is_workspace_member(workspace_id, auth.uid()));

CREATE POLICY "Creator or admin can delete folders" ON public.folders
  FOR DELETE TO authenticated
  USING (
    public.is_workspace_member(workspace_id, auth.uid())
    AND (created_by = auth.uid() OR public.is_workspace_admin(workspace_id, auth.uid()))
  );

ALTER TABLE public.documents
  ADD COLUMN folder_id uuid REFERENCES public.folders(id) ON DELETE SET NULL,
  ADD COLUMN visibility text NOT NULL DEFAULT 'private' CHECK (visibility IN ('private','workspace'));

-- ---------- 8. Connected calendars ----------

CREATE TABLE public.connected_calendars (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  connection_id text NOT NULL,
  visibility text NOT NULL DEFAULT 'busy_only' CHECK (visibility IN ('busy_only','full')),
  display_color text DEFAULT '#3b82f6',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, user_id)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.connected_calendars TO authenticated;
GRANT ALL ON public.connected_calendars TO service_role;
ALTER TABLE public.connected_calendars ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Members can view team calendars" ON public.connected_calendars
  FOR SELECT TO authenticated
  USING (public.is_workspace_member(workspace_id, auth.uid()));

CREATE POLICY "Users manage own calendar connection" ON public.connected_calendars
  FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid() AND public.is_workspace_member(workspace_id, auth.uid()));

CREATE POLICY "Users update own calendar connection" ON public.connected_calendars
  FOR UPDATE TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

CREATE POLICY "Users delete own calendar connection" ON public.connected_calendars
  FOR DELETE TO authenticated
  USING (user_id = auth.uid());

-- ---------- 9. user_settings: active workspace ----------

ALTER TABLE public.user_settings ADD COLUMN active_workspace_id uuid REFERENCES public.workspaces(id) ON DELETE SET NULL;

UPDATE public.user_settings us
SET active_workspace_id = wm.workspace_id
FROM public.workspace_members wm
WHERE wm.user_id = us.user_id AND us.active_workspace_id IS NULL;

-- ---------- 10. Drop old owner-only RLS and create workspace-membership RLS ----------

-- proposals
DROP POLICY IF EXISTS "Owner can select proposals" ON public.proposals;
DROP POLICY IF EXISTS "Owner can insert proposals" ON public.proposals;
DROP POLICY IF EXISTS "Owner can update proposals" ON public.proposals;
DROP POLICY IF EXISTS "Owner can delete proposals" ON public.proposals;
CREATE POLICY "Workspace members manage proposals" ON public.proposals
  FOR ALL TO authenticated
  USING (public.is_workspace_member(workspace_id, auth.uid()))
  WITH CHECK (public.is_workspace_member(workspace_id, auth.uid()));

-- deadlines
DROP POLICY IF EXISTS "Owner can select deadlines" ON public.deadlines;
DROP POLICY IF EXISTS "Owner can insert deadlines" ON public.deadlines;
DROP POLICY IF EXISTS "Owner can update deadlines" ON public.deadlines;
DROP POLICY IF EXISTS "Owner can delete deadlines" ON public.deadlines;
CREATE POLICY "Workspace members manage deadlines" ON public.deadlines
  FOR ALL TO authenticated
  USING (public.is_workspace_member(workspace_id, auth.uid()))
  WITH CHECK (public.is_workspace_member(workspace_id, auth.uid()));

-- contacts
DROP POLICY IF EXISTS "Owner can select contacts" ON public.contacts;
DROP POLICY IF EXISTS "Owner can insert contacts" ON public.contacts;
DROP POLICY IF EXISTS "Owner can update contacts" ON public.contacts;
DROP POLICY IF EXISTS "Owner can delete contacts" ON public.contacts;
CREATE POLICY "Workspace members manage contacts" ON public.contacts
  FOR ALL TO authenticated
  USING (public.is_workspace_member(workspace_id, auth.uid()))
  WITH CHECK (public.is_workspace_member(workspace_id, auth.uid()));

-- contact_interactions
DROP POLICY IF EXISTS "Owner manages contact_interactions" ON public.contact_interactions;
CREATE POLICY "Workspace members manage contact_interactions" ON public.contact_interactions
  FOR ALL TO authenticated
  USING (public.is_workspace_member(workspace_id, auth.uid()))
  WITH CHECK (public.is_workspace_member(workspace_id, auth.uid()));

-- arc_tracker
DROP POLICY IF EXISTS "Owner can select arc_tracker" ON public.arc_tracker;
DROP POLICY IF EXISTS "Owner can insert arc_tracker" ON public.arc_tracker;
DROP POLICY IF EXISTS "Owner can update arc_tracker" ON public.arc_tracker;
DROP POLICY IF EXISTS "Owner can delete arc_tracker" ON public.arc_tracker;
CREATE POLICY "Workspace members manage arc_tracker" ON public.arc_tracker
  FOR ALL TO authenticated
  USING (public.is_workspace_member(workspace_id, auth.uid()))
  WITH CHECK (public.is_workspace_member(workspace_id, auth.uid()));

-- notes
DROP POLICY IF EXISTS "Owner can select notes" ON public.notes;
DROP POLICY IF EXISTS "Owner can insert notes" ON public.notes;
DROP POLICY IF EXISTS "Owner can update notes" ON public.notes;
DROP POLICY IF EXISTS "Owner can delete notes" ON public.notes;
CREATE POLICY "Workspace members manage notes" ON public.notes
  FOR ALL TO authenticated
  USING (public.is_workspace_member(workspace_id, auth.uid()))
  WITH CHECK (public.is_workspace_member(workspace_id, auth.uid()));

-- chat_messages (stays per-user even within workspace — agent chats are personal)
DROP POLICY IF EXISTS "Owner can select chat_messages" ON public.chat_messages;
DROP POLICY IF EXISTS "Owner can insert chat_messages" ON public.chat_messages;
DROP POLICY IF EXISTS "Owner can update chat_messages" ON public.chat_messages;
DROP POLICY IF EXISTS "Owner can delete chat_messages" ON public.chat_messages;
CREATE POLICY "Users manage own chat_messages" ON public.chat_messages
  FOR ALL TO authenticated
  USING (auth.uid() = owner_user_id AND public.is_workspace_member(workspace_id, auth.uid()))
  WITH CHECK (auth.uid() = owner_user_id AND public.is_workspace_member(workspace_id, auth.uid()));

-- tasks (workspace-shared; assignees and creators both visible)
DROP POLICY IF EXISTS "Owner manages tasks" ON public.tasks;
CREATE POLICY "Workspace members manage tasks" ON public.tasks
  FOR ALL TO authenticated
  USING (public.is_workspace_member(workspace_id, auth.uid()))
  WITH CHECK (public.is_workspace_member(workspace_id, auth.uid()));

-- reminders (stay personal — they're alerts for you)
DROP POLICY IF EXISTS "Owner manages reminders" ON public.reminders;
CREATE POLICY "Users manage own reminders" ON public.reminders
  FOR ALL TO authenticated
  USING (auth.uid() = owner_user_id AND public.is_workspace_member(workspace_id, auth.uid()))
  WITH CHECK (auth.uid() = owner_user_id AND public.is_workspace_member(workspace_id, auth.uid()));

-- documents (visibility-aware)
DROP POLICY IF EXISTS "Owner can select documents" ON public.documents;
DROP POLICY IF EXISTS "Owner can insert documents" ON public.documents;
DROP POLICY IF EXISTS "Owner can update documents" ON public.documents;
DROP POLICY IF EXISTS "Owner can delete documents" ON public.documents;
CREATE POLICY "Members can view shared or own documents" ON public.documents
  FOR SELECT TO authenticated
  USING (
    public.is_workspace_member(workspace_id, auth.uid())
    AND (visibility = 'workspace' OR owner_user_id = auth.uid())
  );
CREATE POLICY "Members can insert documents" ON public.documents
  FOR INSERT TO authenticated
  WITH CHECK (public.is_workspace_member(workspace_id, auth.uid()) AND owner_user_id = auth.uid());
CREATE POLICY "Owner or admin can update documents" ON public.documents
  FOR UPDATE TO authenticated
  USING (
    public.is_workspace_member(workspace_id, auth.uid())
    AND (owner_user_id = auth.uid() OR public.is_workspace_admin(workspace_id, auth.uid()))
  )
  WITH CHECK (public.is_workspace_member(workspace_id, auth.uid()));
CREATE POLICY "Owner or admin can delete documents" ON public.documents
  FOR DELETE TO authenticated
  USING (
    public.is_workspace_member(workspace_id, auth.uid())
    AND (owner_user_id = auth.uid() OR public.is_workspace_admin(workspace_id, auth.uid()))
  );

-- document_versions (mirror document visibility)
DROP POLICY IF EXISTS "Owner can select document_versions" ON public.document_versions;
DROP POLICY IF EXISTS "Owner can insert document_versions" ON public.document_versions;
DROP POLICY IF EXISTS "Owner can update document_versions" ON public.document_versions;
DROP POLICY IF EXISTS "Owner can delete document_versions" ON public.document_versions;
CREATE POLICY "Members can view document_versions per doc" ON public.document_versions
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.documents d
      WHERE d.id = document_versions.document_id
        AND public.is_workspace_member(d.workspace_id, auth.uid())
        AND (d.visibility = 'workspace' OR d.owner_user_id = auth.uid())
    )
  );
CREATE POLICY "Members can insert document_versions" ON public.document_versions
  FOR INSERT TO authenticated
  WITH CHECK (public.is_workspace_member(workspace_id, auth.uid()) AND owner_user_id = auth.uid());
CREATE POLICY "Owner can update document_versions" ON public.document_versions
  FOR UPDATE TO authenticated
  USING (owner_user_id = auth.uid())
  WITH CHECK (owner_user_id = auth.uid());
CREATE POLICY "Owner or admin can delete document_versions" ON public.document_versions
  FOR DELETE TO authenticated
  USING (
    owner_user_id = auth.uid()
    OR public.is_workspace_admin(workspace_id, auth.uid())
  );

-- ---------- 11. Storage policies for 'documents' bucket ----------
-- Path convention: {workspace_id}/{owner_user_id}/{filename}
-- First segment = workspace_id; second segment = owner user id.

DROP POLICY IF EXISTS "Owner can read documents storage" ON storage.objects;
DROP POLICY IF EXISTS "Owner can insert documents storage" ON storage.objects;
DROP POLICY IF EXISTS "Owner can update documents storage" ON storage.objects;
DROP POLICY IF EXISTS "Owner can delete documents storage" ON storage.objects;

CREATE POLICY "Workspace members can read documents bucket"
  ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'documents'
    AND public.is_workspace_member((storage.foldername(name))[1]::uuid, auth.uid())
  );

CREATE POLICY "Workspace members can upload to documents bucket"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'documents'
    AND public.is_workspace_member((storage.foldername(name))[1]::uuid, auth.uid())
    AND (storage.foldername(name))[2]::uuid = auth.uid()
  );

CREATE POLICY "Uploader can update own files in documents bucket"
  ON storage.objects FOR UPDATE TO authenticated
  USING (
    bucket_id = 'documents'
    AND (storage.foldername(name))[2]::uuid = auth.uid()
  );

CREATE POLICY "Uploader or admin can delete files in documents bucket"
  ON storage.objects FOR DELETE TO authenticated
  USING (
    bucket_id = 'documents'
    AND public.is_workspace_member((storage.foldername(name))[1]::uuid, auth.uid())
    AND (
      (storage.foldername(name))[2]::uuid = auth.uid()
      OR public.is_workspace_admin((storage.foldername(name))[1]::uuid, auth.uid())
    )
  );

-- ---------- 12. Trigger: on new user, create personal workspace ----------

CREATE OR REPLACE FUNCTION public.handle_new_user_workspace()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  new_ws_id uuid;
  invite record;
BEGIN
  -- 1. Auto-accept any pending invites matching this user's email
  FOR invite IN
    SELECT * FROM public.workspace_invites
    WHERE lower(email) = lower(NEW.email)
      AND accepted_at IS NULL
      AND expires_at > now()
  LOOP
    INSERT INTO public.workspace_members (workspace_id, user_id, role)
    VALUES (invite.workspace_id, NEW.id, invite.role)
    ON CONFLICT (workspace_id, user_id) DO NOTHING;

    UPDATE public.workspace_invites SET accepted_at = now() WHERE id = invite.id;
  END LOOP;

  -- 2. Always create a personal workspace too
  INSERT INTO public.workspaces (name, created_by)
  VALUES (split_part(COALESCE(NEW.email,'user'), '@', 1) || '''s Workspace', NEW.id)
  RETURNING id INTO new_ws_id;

  INSERT INTO public.workspace_members (workspace_id, user_id, role)
  VALUES (new_ws_id, NEW.id, 'owner');

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created_workspace ON auth.users;
CREATE TRIGGER on_auth_user_created_workspace
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user_workspace();

-- ---------- 13. updated_at triggers ----------

DROP TRIGGER IF EXISTS touch_workspaces ON public.workspaces;
CREATE TRIGGER touch_workspaces BEFORE UPDATE ON public.workspaces FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

DROP TRIGGER IF EXISTS touch_folders ON public.folders;
CREATE TRIGGER touch_folders BEFORE UPDATE ON public.folders FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

DROP TRIGGER IF EXISTS touch_connected_calendars ON public.connected_calendars;
CREATE TRIGGER touch_connected_calendars BEFORE UPDATE ON public.connected_calendars FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


-- ---- migration: 20260607191227_bd9ad024-45cd-4688-9bb5-5dbffe274509.sql ----
CREATE TABLE public.action_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL,
  owner_user_id uuid NOT NULL DEFAULT auth.uid(),
  title text NOT NULL,
  details text,
  owner_label text,
  due_date date,
  status text NOT NULL DEFAULT 'open',
  source text,
  source_document_id uuid,
  source_message_id text,
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.action_items TO authenticated;
GRANT ALL ON public.action_items TO service_role;

ALTER TABLE public.action_items ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Workspace members manage action_items"
  ON public.action_items
  FOR ALL
  TO authenticated
  USING (public.is_workspace_member(workspace_id, auth.uid()))
  WITH CHECK (public.is_workspace_member(workspace_id, auth.uid()));

CREATE TRIGGER action_items_touch_updated_at
  BEFORE UPDATE ON public.action_items
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE INDEX action_items_workspace_status_idx
  ON public.action_items (workspace_id, status, due_date NULLS LAST);
CREATE INDEX action_items_source_doc_idx
  ON public.action_items (source_document_id);

-- ---- migration: 20260607193943_72fbdc54-868b-445f-a93d-8e3d657a2294.sql ----
-- Remove the bootstrap escape that let any authenticated user race to become
-- the first member (and therefore admin) of an empty workspace.
-- The handle_new_user_workspace() trigger already seeds the initial owner
-- via SECURITY DEFINER, so no client-side bootstrap path is needed.
DROP POLICY IF EXISTS "Admins can add members" ON public.workspace_members;

CREATE POLICY "Admins can add members"
ON public.workspace_members
FOR INSERT
TO authenticated
WITH CHECK (public.is_workspace_admin(workspace_id, auth.uid()));


-- ---- migration: 20260607194041_6acc2ea6-b2ce-40b2-8e04-d219a0ae82f0.sql ----
-- Private schema not exposed via PostgREST
CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS private.cron_secret (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  token text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Generate and seed a strong random secret on first install (idempotent)
INSERT INTO private.cron_secret (id, token)
VALUES (true, encode(extensions.gen_random_bytes(32), 'hex'))
ON CONFLICT (id) DO NOTHING;

REVOKE ALL ON TABLE private.cron_secret FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE private.cron_secret TO service_role;

-- Reschedule cron jobs to use the secret token from the private table
DO $$
DECLARE
  v_token text;
  v_project_url text := 'https://exeassist.lovable.app';
BEGIN
  SELECT token INTO v_token FROM private.cron_secret LIMIT 1;

  -- Drop existing schedules if present
  PERFORM cron.unschedule(jobname)
  FROM cron.job
  WHERE jobname IN ('juliet-inbox-sweep-hourly', 'juliet-scheduler-hourly');

  -- Hourly inbox sweep
  PERFORM cron.schedule(
    'juliet-inbox-sweep-hourly',
    '0 * * * *',
    format($cmd$
      SELECT net.http_post(
        url := %L,
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'x-cron-secret', %L
        ),
        body := '{}'::jsonb
      );
    $cmd$, v_project_url || '/api/public/hooks/juliet-inbox-sweep', v_token)
  );

  -- Hourly scheduler (briefs / nudges / beacon sync)
  PERFORM cron.schedule(
    'juliet-scheduler-hourly',
    '5 * * * *',
    format($cmd$
      SELECT net.http_post(
        url := %L,
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'x-cron-secret', %L
        ),
        body := '{}'::jsonb
      );
    $cmd$, v_project_url || '/api/public/hooks/scheduler', v_token)
  );
END $$;


-- ---- migration: 20260607194124_637f77d6-b47d-4d30-aa1d-fba22ed5cbc3.sql ----
CREATE OR REPLACE FUNCTION public.verify_cron_secret(_token text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = private, public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM private.cron_secret
    WHERE token IS NOT NULL
      AND _token IS NOT NULL
      AND length(_token) = length(token)
      AND _token = token
  );
$$;

-- Only the server (service_role) should call this; the function itself is
-- safe (only returns boolean) but we restrict execution to service_role.
REVOKE ALL ON FUNCTION public.verify_cron_secret(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.verify_cron_secret(text) TO service_role;


-- ---- migration: 20260607194406_91515ab5-10ab-44fa-98ff-e8b8e5e77d93.sql ----

ALTER TABLE public.user_settings
  ADD COLUMN IF NOT EXISTS afternoon_recap_enabled boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS afternoon_recap_hour integer NOT NULL DEFAULT 17,
  ADD COLUMN IF NOT EXISTS afternoon_recap_minute integer NOT NULL DEFAULT 30,
  ADD COLUMN IF NOT EXISTS last_afternoon_recap_date date;


-- ---- migration: 20260607194550_576d5b2b-413c-40b2-b432-a3c4924f8ed8.sql ----

DO $$
DECLARE
  v_token text;
  v_project_url text := 'https://exeassist.lovable.app';
BEGIN
  SELECT token INTO v_token FROM private.cron_secret LIMIT 1;

  PERFORM cron.unschedule(jobname)
  FROM cron.job
  WHERE jobname = 'juliet-scheduler-hourly';

  -- Run every 30 minutes (at :05 and :35) so half-hour briefs (e.g. 5:30 PM) fire.
  PERFORM cron.schedule(
    'juliet-scheduler-halfhourly',
    '5,35 * * * *',
    format($cmd$
      SELECT net.http_post(
        url := %L,
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'x-cron-secret', %L
        ),
        body := '{}'::jsonb
      );
    $cmd$, v_project_url || '/api/public/hooks/scheduler', v_token)
  );
END $$;


-- ---- migration: 20260607195206_fab09a8e-9d1b-444f-b61b-685a683150ec.sql ----
CREATE TABLE public.user_google_connections (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  workspace_id uuid NOT NULL,
  connection_id text NOT NULL,
  email text,
  scopes text[] NOT NULL DEFAULT '{}',
  connected_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.user_google_connections TO authenticated;
GRANT ALL ON public.user_google_connections TO service_role;

ALTER TABLE public.user_google_connections ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users insert own google connection"
  ON public.user_google_connections FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid() AND is_workspace_member(workspace_id, auth.uid()));

CREATE POLICY "Users update own google connection"
  ON public.user_google_connections FOR UPDATE TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

CREATE POLICY "Users delete own google connection"
  ON public.user_google_connections FOR DELETE TO authenticated
  USING (user_id = auth.uid());

CREATE POLICY "Workspace members view google connections"
  ON public.user_google_connections FOR SELECT TO authenticated
  USING (is_workspace_member(workspace_id, auth.uid()));

CREATE TRIGGER touch_user_google_connections
  BEFORE UPDATE ON public.user_google_connections
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- ---- migration: 20260607202952_a52e5aa5-0c15-4bfa-b481-ca226e268d48.sql ----

-- 1. Restrict workspace_invites SELECT to admins/owners only
DROP POLICY IF EXISTS "Members can view invites" ON public.workspace_invites;

CREATE POLICY "Admins can view invites"
  ON public.workspace_invites
  FOR SELECT
  TO authenticated
  USING (public.is_workspace_admin(workspace_id, auth.uid()));

-- 2. Storage: mirror documents-table visibility for SELECT on documents bucket
DROP POLICY IF EXISTS "Workspace members can read documents bucket" ON storage.objects;

CREATE POLICY "Members can read visible documents in bucket"
  ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'documents'
    AND public.is_workspace_member((storage.foldername(name))[1]::uuid, auth.uid())
    AND EXISTS (
      SELECT 1 FROM public.document_versions dv
      JOIN public.documents d ON d.id = dv.document_id
      WHERE dv.storage_path = storage.objects.name
        AND (d.visibility = 'workspace' OR d.owner_user_id = auth.uid())
    )
  );

-- 3. Restrict connected_calendars SELECT to the owner only
DROP POLICY IF EXISTS "Members can view team calendars" ON public.connected_calendars;

CREATE POLICY "Owner views own calendar connection"
  ON public.connected_calendars
  FOR SELECT
  TO authenticated
  USING (user_id = auth.uid());


-- ---- migration: 20260607203032_b79d8d25-b415-44a4-9bd4-09c258d62b17.sql ----
DROP POLICY IF EXISTS "Workspace members view google connections" ON public.user_google_connections;

CREATE POLICY "Owner views own google connection"
  ON public.user_google_connections
  FOR SELECT
  TO authenticated
  USING (user_id = auth.uid());

-- ---- migration: 20260607225115_e21bac02-43fa-4f36-b83a-8fb1a78e3f45.sql ----
CREATE TABLE public.scheduled_emails (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id uuid NOT NULL DEFAULT auth.uid(),
  workspace_id uuid NOT NULL,
  to_address text NOT NULL,
  cc text,
  subject text NOT NULL,
  body text NOT NULL,
  thread_id text,
  in_reply_to text,
  references_header text,
  send_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'scheduled',
  attempts int NOT NULL DEFAULT 0,
  last_error text,
  sent_at timestamptz,
  sent_message_id text,
  sent_thread_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX scheduled_emails_due_idx ON public.scheduled_emails (send_at) WHERE status = 'scheduled';
CREATE INDEX scheduled_emails_owner_idx ON public.scheduled_emails (owner_user_id, status, send_at);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.scheduled_emails TO authenticated;
GRANT ALL ON public.scheduled_emails TO service_role;

ALTER TABLE public.scheduled_emails ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users manage own scheduled_emails"
  ON public.scheduled_emails FOR ALL
  TO authenticated
  USING (owner_user_id = auth.uid() AND is_workspace_member(workspace_id, auth.uid()))
  WITH CHECK (owner_user_id = auth.uid() AND is_workspace_member(workspace_id, auth.uid()));

CREATE TRIGGER scheduled_emails_touch_updated_at
  BEFORE UPDATE ON public.scheduled_emails
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- ---- migration: 20260608223351_fbdbe02f-c1bf-4d9c-9f8f-28a0cfd920e5.sql ----
ALTER TABLE public.user_settings
  ADD COLUMN IF NOT EXISTS weekly_preview_enabled boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS weekly_preview_dow integer NOT NULL DEFAULT 5,
  ADD COLUMN IF NOT EXISTS weekly_preview_hour integer NOT NULL DEFAULT 15,
  ADD COLUMN IF NOT EXISTS last_weekly_preview_date date;

-- ================= PART B: NEW STRANDS TABLES =================

-- ---- decisions.sql ----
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


-- ---- 002_memory_notifications_opportunities.sql ----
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


-- ---- 004_personas.sql ----
-- Persona per teammate: name (phonetic), voice, and look. Lives on user_settings.
-- Free to run in the Supabase SQL editor. Powers the persona picker + speaking avatar.

alter table public.user_settings add column if not exists assistant_name text default 'Juliet';
alter table public.user_settings add column if not exists persona_code text default 'J';
alter table public.user_settings add column if not exists assistant_gender text default 'female'
  check (assistant_gender in ('female', 'male', 'neutral'));
alter table public.user_settings add column if not exists voice_provider text default 'browser'
  check (voice_provider in ('browser', 'polly', 'nova', 'elevenlabs'));
alter table public.user_settings add column if not exists voice_id text;
alter table public.user_settings add column if not exists avatar_url text;
alter table public.user_settings add column if not exists speak_enabled boolean default false;

-- NOTE: if user_settings keys on a column other than user_id (e.g. owner_user_id),
-- adjust getPersona()'s filter in src/persona.ts to match.

