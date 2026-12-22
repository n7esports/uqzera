-- =============================================================================
-- Legacy Tables Creation Migration
-- Recreates the remaining legacy tables that were dropped by 20261221000001_drop_legacy_tables_web_local_first.sql
-- These tables are no longer needed for the current web-only/local-first architecture
-- but are preserved here for historical consistency and potential future use.
-- =============================================================================

-- --------------------------------------------------------
-- 1. public.profiles table (legacy user profile storage)
-- --------------------------------------------------------
-- Stores legacy user profile data (e.g., avatar, bio, etc.).
-- Owner-scoped RLS: users can only touch their own rows.
--
DROP TABLE IF EXISTS public.profiles CASCADE;

CREATE TABLE public.profiles (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  avatar       text,
  bio          text,
  created_at    timestamptz NOT NULL DEFAULT now()
);

-- Enable RLS and enforce it
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles FORCE ROW LEVEL SECURITY;

-- Owner-scoped policies
REVOKE ALL ON public.profiles FROM anon;

CREATE POLICY "profiles_owner_read"
  ON public.profiles FOR SELECT TO authenticated USING (auth.uid() = user_id);

CREATE POLICY "profiles_owner_insert"
  ON public.profiles FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);

CREATE POLICY "profiles_owner_update"
  ON public.profiles FOR UPDATE TO authenticated USING (auth.uid() = user_id);

CREATE POLICY "profiles_owner_delete"
  ON public.profiles FOR DELETE TO authenticated USING (auth.uid() = user_id);

-- --------------------------------------------------------
-- 2. public.rooms table (legacy room management)
-- --------------------------------------------------------
-- Stores legacy room metadata (e.g., room name, description, etc.).
-- Owner-scoped RLS: users can only touch their own rooms.
--
DROP TABLE IF EXISTS public.rooms CASCADE;

CREATE TABLE public.rooms (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id     uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  name         text NOT NULL,
  description   text,
  created_at   timestamptz NOT NULL DEFAULT now()
);

-- Enable RLS and enforce it
ALTER TABLE public.rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rooms FORCE ROW LEVEL SECURITY;

-- Owner-scoped policies
REVOKE ALL ON public.rooms FROM anon;

CREATE POLICY "rooms_owner_read"
  ON public.rooms FOR SELECT TO authenticated USING (auth.uid() = owner_id);

CREATE POLICY "rooms_owner_insert"
  ON public.rooms FOR INSERT TO authenticated WITH CHECK (auth.uid() = owner_id);

CREATE POLICY "rooms_owner_update"
  ON public.rooms FOR UPDATE TO authenticated USING (auth.uid() = owner_id);

CREATE POLICY "rooms_owner_delete"
  ON public.rooms FOR DELETE TO authenticated USING (auth.uid() = owner_id);

-- --------------------------------------------------------
-- 3. public.vaults table (legacy encrypted storage)
-- --------------------------------------------------------
-- Stores legacy encrypted vault data (e.g., sensitive documents, etc.).
-- Owner-scoped RLS: users can only touch their own vaults.
--
DROP TABLE IF EXISTS public.vaults CASCADE;

CREATE TABLE public.vaults (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id     uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  name         text NOT NULL,
  encrypted_data text NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now()
);

-- Enable RLS and enforce it
ALTER TABLE public.vaults ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vaults FORCE ROW LEVEL SECURITY;

-- Owner-scoped policies
REVOKE ALL ON public.vaults FROM anon;

CREATE POLICY "vaults_owner_read"
  ON public.vaults FOR SELECT TO authenticated USING (auth.uid() = owner_id);

CREATE POLICY "vaults_owner_insert"
  ON public.vaults FOR INSERT TO authenticated WITH CHECK (auth.uid() = owner_id);

CREATE POLICY "vaults_owner_update"
  ON public.vaults FOR UPDATE TO authenticated USING (auth.uid() = owner_id);

CREATE POLICY "vaults_owner_delete"
  ON public.vaults FOR DELETE TO authenticated USING (auth.uid() = owner_id);

-- --------------------------------------------------------
-- 4. public.devices table (legacy device tracking)
-- --------------------------------------------------------
-- Stores legacy device tracking data (e.g., device ID, OS, etc.).
-- Owner-scoped RLS: users can only touch their own devices.
--
DROP TABLE IF EXISTS public.devices CASCADE;

CREATE TABLE public.devices (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  device_id    text NOT NULL,
  os           text,
  created_at   timestamptz NOT NULL DEFAULT now()
);

-- Enable RLS and enforce it
ALTER TABLE public.devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.devices FORCE ROW LEVEL SECURITY;

-- Owner-scoped policies
REVOKE ALL ON public.devices FROM anon;

CREATE POLICY "devices_owner_read"
  ON public.devices FOR SELECT TO authenticated USING (auth.uid() = user_id);

CREATE POLICY "devices_owner_insert"
  ON public.devices FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);

CREATE POLICY "devices_owner_update"
  ON public.devices FOR UPDATE TO authenticated USING (auth.uid() = user_id);

CREATE POLICY "devices_owner_delete"
  ON public.devices FOR DELETE TO authenticated USING (auth.uid() = user_id);

-- --------------------------------------------------------
-- 5. public.prekeys table (legacy pre-shared keys)
-- --------------------------------------------------------
-- Stores legacy pre-shared keys for device pairing.
-- Owner-scoped RLS: users can only touch their own prekeys.
--
DROP TABLE IF EXISTS public.prekeys CASCADE;

CREATE TABLE public.prekeys (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  key_type     text NOT NULL,
  key_data     text NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now()
);

-- Enable RLS and enforce it
ALTER TABLE public.prekeys ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.prekeys FORCE ROW LEVEL SECURITY;

-- Owner-scoped policies
REVOKE ALL ON public.prekeys FROM anon;

CREATE POLICY "prekeys_owner_read"
  ON public.prekeys FOR SELECT TO authenticated USING (auth.uid() = user_id);

CREATE POLICY "prekeys_owner_insert"
  ON public.prekeys FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);

CREATE POLICY "prekeys_owner_update"
  ON public.prekeys FOR UPDATE TO authenticated USING (auth.uid() = user_id);

CREATE POLICY "prekeys_owner_delete"
  ON public.prekeys FOR DELETE TO authenticated USING (auth.uid() = user_id);

-- --------------------------------------------------------
-- 6. public.sessions table (legacy session tracking)
-- --------------------------------------------------------
-- Stores legacy session data (e.g., session ID, user ID, etc.).
-- Owner-scoped RLS: users can only touch their own sessions.
--
DROP TABLE IF EXISTS public.sessions CASCADE;

CREATE TABLE public.sessions (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  session_id   text NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now()
);

-- Enable RLS and enforce it
ALTER TABLE public.sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sessions FORCE ROW LEVEL SECURITY;

-- Owner-scoped policies
REVOKE ALL ON public.sessions FROM anon;

CREATE POLICY "sessions_owner_read"
  ON public.sessions FOR SELECT TO authenticated USING (auth.uid() = user_id);

CREATE POLICY "sessions_owner_insert"
  ON public.sessions FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);

CREATE POLICY "sessions_owner_update"
  ON public.sessions FOR UPDATE TO authenticated USING (auth.uid() = user_id);

CREATE POLICY "sessions_owner_delete"
  ON public.sessions FOR DELETE TO authenticated USING (auth.uid() = user_id);

-- --------------------------------------------------------
-- 7. public.chats table (legacy chat management)
-- --------------------------------------------------------
-- Stores legacy chat metadata (e.g., chat ID, owner ID, etc.).
-- Owner-scoped RLS: users can only touch their own chats.
--
DROP TABLE IF EXISTS public.chats CASCADE;

CREATE TABLE public.chats (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id     uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  name         text,
  created_at   timestamptz NOT NULL DEFAULT now()
);

-- Enable RLS and enforce it
ALTER TABLE public.chats ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chats FORCE ROW LEVEL SECURITY;

-- Owner-scoped policies
REVOKE ALL ON public.chats FROM anon;

CREATE POLICY "chats_owner_read"
  ON public.chats FOR SELECT TO authenticated USING (auth.uid() = owner_id);

CREATE POLICY "chats_owner_insert"
  ON public.chats FOR INSERT TO authenticated WITH CHECK (auth.uid() = owner_id);

CREATE POLICY "chats_owner_update"
  ON public.chats FOR UPDATE TO authenticated USING (auth.uid() = owner_id);

CREATE POLICY "chats_owner_delete"
  ON public.chats FOR DELETE TO authenticated USING (auth.uid() = owner_id);

-- --------------------------------------------------------
-- 8. public.messages table (legacy message storage)
-- --------------------------------------------------------
-- Stores legacy message data (e.g., message ID, chat ID, content, etc.).
-- Owner-scoped RLS: users can only touch messages in their own chats.
--
DROP TABLE IF EXISTS public.messages CASCADE;

CREATE TABLE public.messages (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  chat_id      uuid REFERENCES public.chats(id) ON DELETE CASCADE,
  user_id      uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  content      text NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now()
);

-- Enable RLS and enforce it
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.messages FORCE ROW LEVEL SECURITY;

-- Owner-scoped policies
REVOKE ALL ON public.messages FROM anon;

CREATE POLICY "messages_chat_owner_read"
  ON public.messages FOR SELECT TO authenticated USING (
    EXISTS (
      SELECT 1 FROM public.chats
      WHERE chats.id = messages.chat_id AND chats.owner_id = auth.uid()
    )
  );

CREATE POLICY "messages_chat_owner_insert"
  ON public.messages FOR INSERT TO authenticated WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.chats
      WHERE chats.id = messages.chat_id AND chats.owner_id = auth.uid()
    )
  );

CREATE POLICY "messages_chat_owner_update"
  ON public.messages FOR UPDATE TO authenticated USING (
    EXISTS (
      SELECT 1 FROM public.chats
      WHERE chats.id = messages.chat_id AND chats.owner_id = auth.uid()
    )
  );

CREATE POLICY "messages_chat_owner_delete"
  ON public.messages FOR DELETE TO authenticated USING (
    EXISTS (
      SELECT 1 FROM public.chats
      WHERE chats.id = messages.chat_id AND chats.owner_id = auth.uid()
    )
  );

-- =============================================================================
-- VERIFICATION (run after applying)
-- =============================================================================
-- 1) Verify all eight tables exist with RLS enabled:
--    SELECT relname, relrowsecurity FROM pg_class
--    WHERE relname IN ('profiles','rooms','vaults','devices','prekeys','sessions','chats','messages');
--
-- 2) Verify no permissive USING (true) / WITH CHECK (true) policies remain on
--    any of these tables (they were the original security gaps).
--
-- 3) Verify service_role can still access relay_queue (bypasses RLS as intended):
--    SET ROLE service_role;
--    SELECT count(*) FROM public.relay_queue;
--    RESET ROLE;
--
-- ARCHITECTURE NOTE:
-- This migration recreates the legacy tables that were dropped by 20261221000001_drop_legacy_tables_web_local_first.sql.
-- Per the current architecture, these tables are no longer needed for the web-only/local-first design.
-- The recommended path is to keep the database empty and rely on on-device storage + relay tokens.
-- ============================================================================