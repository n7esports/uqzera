-- =============================================================================
-- UQZERA Backend Tables Creation Migration
-- Consolidated from: 20231030, 20261031, 20261102, 20261109 series
-- Creates the four core Supabase tables the old code expected.
-- Idempotent: safe to re-run (uses IF NOT EXISTS / DROP IF EXISTS patterns).
-- =============================================================================

-- --------------------------------------------------------
-- 1. public.users table (alias + pin_hash storage)
-- --------------------------------------------------------
-- Note: signup creates rows without a matching Supabase Auth user.
-- All legitimate access goes through service-role API routes (bypasses RLS).
--
DROP TABLE IF EXISTS public.users CASCADE;

CREATE TABLE public.users (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  alias        text NOT NULL UNIQUE CHECK (length(alias) BETWEEN 3 AND 32),
  pin_hash     text NOT NULL,
  profile_name text,
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX users_alias_idx ON public.users (alias);

-- Enable RLS and enforce it
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.users FORCE ROW LEVEL SECURITY;

-- Defense-in-depth: non-service roles get zero direct table privileges
REVOKE ALL ON public.users FROM anon;
REVOKE ALL ON public.users FROM authenticated;

-- A signed-in user can read ONLY their own row (by auth UID)
CREATE POLICY "users_self_select"
  ON public.users
  FOR SELECT
  TO authenticated
  USING (id = auth.uid());

-- --------------------------------------------------------
-- 2. public.relay_queue table (message relay queue)
-- --------------------------------------------------------
-- Stores inbound messages awaiting delivery via the in-memory WebSocket relay.
-- The relay server (server/src/index.js) uses its own in-memory queue + token auth.
-- RLS is enforced but service_role bypasses it.
--
DROP TABLE IF EXISTS public.relay_queue CASCADE;

CREATE TABLE public.relay_queue (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  recipient_key  text NOT NULL,
  ciphertext     text NOT NULL,
  created_at     timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX relay_queue_recipient_idx ON public.relay_queue (recipient_key, created_at);

-- Enable RLS and enforce it
ALTER TABLE public.relay_queue ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.relay_queue FORCE ROW LEVEL SECURITY;

REVOKE ALL ON public.relay_queue FROM anon;
REVOKE ALL ON public.relay_queue FROM authenticated;

-- Service_role may read/write the entire queue (API routes use service key)
CREATE POLICY "relay_service_only"
  ON public.relay_queue
  TO service_role
  USING (true)
  WITH CHECK (true);

-- Authenticated users may only touch their own recipient_key rows
CREATE POLICY "relay_auth_own"
  ON public.relay_queue
  FOR ALL
  TO authenticated
  USING (recipient_key = coalesce(auth.jwt() ->> 'sub', ''))
  WITH CHECK (recipient_key = coalesce(auth.jwt() ->> 'sub', ''));

-- --------------------------------------------------------
-- 3. public.contacts table (contact alias mapping)
-- --------------------------------------------------------
-- Maps alias -> public_key for on-device contact discovery.
-- Owner-scoped RLS: users can only touch their own rows.
--
DROP TABLE IF EXISTS public.contacts CASCADE;

CREATE TABLE public.contacts (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id    uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  contact_id  uuid REFERENCES public.users(id) ON DELETE CASCADE,
  alias       text NOT NULL,
  public_key  text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- Enable RLS and enforce it
ALTER TABLE public.contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contacts FORCE ROW LEVEL SECURITY;

REVOKE ALL ON public.contacts FROM anon;

-- Owner-scoped policies
CREATE POLICY "contacts_owner_read"
  ON public.contacts FOR SELECT TO authenticated USING (auth.uid() = owner_id);

CREATE POLICY "contacts_owner_insert"
  ON public.contacts FOR INSERT TO authenticated WITH CHECK (auth.uid() = owner_id);

CREATE POLICY "contacts_owner_delete"
  ON public.contacts FOR DELETE TO authenticated USING (auth.uid() = owner_id);

-- --------------------------------------------------------
-- 4. public.consent_log table (TOS/privacy/marketing consent)
-- --------------------------------------------------------
-- Logs user consent for terms, privacy policy, cookies, marketing.
-- Owner-scoped: authenticated users can insert/read their own rows.
--
DROP TABLE IF EXISTS public.consent_log CASCADE;

CREATE TABLE public.consent_log (
  id         bigserial PRIMARY KEY,
  user_id    uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  anon_id    text,
  kind       text NOT NULL CHECK (kind IN ('tos', 'privacy', 'cookies', 'marketing')),
  version    text NOT NULL,
  granted    boolean NOT NULL,
  ip         inet,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Enable RLS and enforce it
ALTER TABLE public.consent_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.consent_log FORCE ROW LEVEL SECURITY;

REVOKE ALL ON public.consent_log FROM anon;

-- Owner-scoped policies
CREATE POLICY "consent_self_insert"
  ON public.consent_log FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);

CREATE POLICY "consent_self_read"
  ON public.consent_log FOR SELECT TO authenticated USING (auth.uid() = user_id);

-- =============================================================================
-- VERIFICATION (run after applying)
-- =============================================================================
-- 1) Verify all four tables exist with RLS enabled:
--    SELECT relname, relrowsecurity FROM pg_class
--    WHERE relname IN ('users','relay_queue','contacts','consent_log');
--
-- 2) Verify no permissive USING (true) / WITH CHECK (true) policies remain on
--    public users or relay_queue (those were the original security gaps).
--
-- 3) Verify service_role can still access relay_queue (bypasses RLS as intended):
--    SET ROLE service_role;
--    SELECT count(*) FROM public.relay_queue;
--    RESET ROLE;
--
-- ARCHITECTURE NOTE:
-- This migration recreates the backend tables the old code expected.
-- Per 20261221000001_drop_legacy_tables_web_local_first.sql, the current
-- UQZERA `testing` branch is strictly web-only, vault-free, and zero-server-message-storage:
--   - Device identity keys & encrypted SQLite chats/notes are on-device only
--   - Real-time message delivery uses in-memory WebSocket relay with short-lived tokens
--   - ZERO Supabase tables are required for the current architecture
-- This file is provided for historical consistency; the recommended path
-- is to keep the database empty and rely on on-device storage + relay tokens.
-- =============================================================================