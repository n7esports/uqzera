-- Phase 2 SQL Migration: Supabase RLS and Private Realtime Lockdown
-- Ensures Row Level Security is enabled and forced on all sensitive tables,
-- drops any legacy permissive policies, and restricts policies strictly to
-- the owning authenticated user with zero unrestricted permissive policies.
--
-- NOTE: chats / messages / sessions are not created by any migration in this
-- repo (chat state lives in the on-device encrypted SQLite store). Each block
-- below is therefore guarded: it only applies when the table AND its expected
-- columns exist, so this migration is idempotent and never fails or drops data.
-- auth.uid() is wrapped as (select auth.uid()) so Postgres evaluates it once
-- per statement instead of once per row.

DO $$
BEGIN
  -- users (service-role API access; authenticated self-select only, anon revoked)
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'id'
  ) THEN
    EXECUTE 'ALTER TABLE public.users ENABLE ROW LEVEL SECURITY';
    EXECUTE 'ALTER TABLE public.users FORCE ROW LEVEL SECURITY';
    EXECUTE 'REVOKE ALL ON public.users FROM anon';
    EXECUTE 'REVOKE ALL ON public.users FROM authenticated';
    EXECUTE 'DROP POLICY IF EXISTS "users_select" ON public.users';
    EXECUTE 'DROP POLICY IF EXISTS "users_self_select" ON public.users';
    EXECUTE 'DROP POLICY IF EXISTS "users_insert" ON public.users';
    EXECUTE 'DROP POLICY IF EXISTS "users_update" ON public.users';
    EXECUTE 'DROP POLICY IF EXISTS "users_delete" ON public.users';
    EXECUTE 'CREATE POLICY "users_self_select" ON public.users
      FOR SELECT TO authenticated
      USING ((select auth.uid()) = id)';
  END IF;

  -- relay_queue (default-deny for anon/authenticated; service_role bypasses RLS)
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'relay_queue'
  ) THEN
    EXECUTE 'ALTER TABLE public.relay_queue ENABLE ROW LEVEL SECURITY';
    EXECUTE 'ALTER TABLE public.relay_queue FORCE ROW LEVEL SECURITY';
    EXECUTE 'REVOKE ALL ON public.relay_queue FROM anon';
    EXECUTE 'REVOKE ALL ON public.relay_queue FROM authenticated';
    EXECUTE 'DROP POLICY IF EXISTS "relay insert" ON public.relay_queue';
    EXECUTE 'DROP POLICY IF EXISTS "relay read" ON public.relay_queue';
    EXECUTE 'DROP POLICY IF EXISTS "relay delete" ON public.relay_queue';
    EXECUTE 'DROP POLICY IF EXISTS "relay_service_only" ON public.relay_queue';
    EXECUTE 'DROP POLICY IF EXISTS "relay_insert_own" ON public.relay_queue';
    EXECUTE 'DROP POLICY IF EXISTS "relay_read_own" ON public.relay_queue';
    EXECUTE 'DROP POLICY IF EXISTS "relay_delete_own" ON public.relay_queue';
  END IF;

  -- consent_log (owner-scoped for authenticated users; anon direct table access revoked)
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'consent_log' AND column_name = 'user_id'
  ) THEN
    EXECUTE 'ALTER TABLE public.consent_log ENABLE ROW LEVEL SECURITY';
    EXECUTE 'ALTER TABLE public.consent_log FORCE ROW LEVEL SECURITY';
    EXECUTE 'REVOKE ALL ON public.consent_log FROM anon';
    EXECUTE 'DROP POLICY IF EXISTS "Anonymous users can insert consent" ON public.consent_log';
    EXECUTE 'DROP POLICY IF EXISTS "Users can insert their own consent" ON public.consent_log';
    EXECUTE 'DROP POLICY IF EXISTS "consent_self_insert" ON public.consent_log';
    EXECUTE 'DROP POLICY IF EXISTS "consent_self_read" ON public.consent_log';
    EXECUTE 'CREATE POLICY "consent_self_insert" ON public.consent_log
      FOR INSERT TO authenticated
      WITH CHECK ((select auth.uid()) = user_id)';
    EXECUTE 'CREATE POLICY "consent_self_read" ON public.consent_log
      FOR SELECT TO authenticated
      USING ((select auth.uid()) = user_id)';
  END IF;

  -- contacts (owner-scoped; created by 20261109_all_in_one_master.sql)
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'contacts' AND column_name = 'owner_id'
  ) THEN
    EXECUTE 'ALTER TABLE public.contacts ENABLE ROW LEVEL SECURITY';
    EXECUTE 'ALTER TABLE public.contacts FORCE ROW LEVEL SECURITY';
    EXECUTE 'REVOKE ALL ON public.contacts FROM anon';
    EXECUTE 'DROP POLICY IF EXISTS "contacts owner read" ON public.contacts';
    EXECUTE 'DROP POLICY IF EXISTS "contacts owner insert" ON public.contacts';
    EXECUTE 'DROP POLICY IF EXISTS "contacts owner delete" ON public.contacts';
    EXECUTE 'DROP POLICY IF EXISTS "contacts_owner_read" ON public.contacts';
    EXECUTE 'DROP POLICY IF EXISTS "contacts_owner_insert" ON public.contacts';
    EXECUTE 'DROP POLICY IF EXISTS "contacts_owner_delete" ON public.contacts';
    EXECUTE 'DROP POLICY IF EXISTS "Users can manage own contacts" ON public.contacts';
    EXECUTE 'CREATE POLICY "Users can manage own contacts" ON public.contacts
      FOR ALL TO authenticated
      USING ((select auth.uid()) = owner_id)
      WITH CHECK ((select auth.uid()) = owner_id)';
  END IF;

  -- sessions (owner-scoped)
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'sessions' AND column_name = 'owner_id'
  ) THEN
    EXECUTE 'ALTER TABLE public.sessions ENABLE ROW LEVEL SECURITY';
    EXECUTE 'ALTER TABLE public.sessions FORCE ROW LEVEL SECURITY';
    EXECUTE 'REVOKE ALL ON public.sessions FROM anon';
    EXECUTE 'DROP POLICY IF EXISTS "Users can manage own sessions" ON public.sessions';
    EXECUTE 'CREATE POLICY "Users can manage own sessions" ON public.sessions
      FOR ALL TO authenticated
      USING ((select auth.uid()) = owner_id)
      WITH CHECK ((select auth.uid()) = owner_id)';
  END IF;

  -- chats (owner-scoped)
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'chats' AND column_name = 'owner_id'
  ) THEN
    EXECUTE 'ALTER TABLE public.chats ENABLE ROW LEVEL SECURITY';
    EXECUTE 'ALTER TABLE public.chats FORCE ROW LEVEL SECURITY';
    EXECUTE 'REVOKE ALL ON public.chats FROM anon';
    EXECUTE 'DROP POLICY IF EXISTS "Users can view own chats" ON public.chats';
    EXECUTE 'CREATE POLICY "Users can view own chats" ON public.chats
      FOR ALL TO authenticated
      USING ((select auth.uid()) = owner_id)
      WITH CHECK ((select auth.uid()) = owner_id)';

    -- messages (scoped through the owning chat)
    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'messages' AND column_name = 'chat_id'
    ) THEN
      EXECUTE 'ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY';
      EXECUTE 'ALTER TABLE public.messages FORCE ROW LEVEL SECURITY';
      EXECUTE 'REVOKE ALL ON public.messages FROM anon';
      EXECUTE 'DROP POLICY IF EXISTS "Users can manage own messages" ON public.messages';
      EXECUTE 'CREATE POLICY "Users can manage own messages" ON public.messages
        FOR ALL TO authenticated
        USING (EXISTS (
          SELECT 1 FROM public.chats
          WHERE chats.id = messages.chat_id
            AND chats.owner_id = (select auth.uid())
        ))
        WITH CHECK (EXISTS (
          SELECT 1 FROM public.chats
          WHERE chats.id = messages.chat_id
            AND chats.owner_id = (select auth.uid())
        ))';
    END IF;
  END IF;
END
$$;
