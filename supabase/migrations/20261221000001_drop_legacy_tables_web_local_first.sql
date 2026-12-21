-- =============================================================================
-- UQZERA Web-Only Local-First Cleanup Migration
-- Date: 2026-12-21
-- Target: Supabase Postgres (v15+)
-- Idempotent: YES (safe to re-run)
--
-- Architecture Note:
--   The current UQZERA `testing` branch is strictly web-only, vault-free,
--   and zero-server-message-storage:
--     - Device identity keys (X25519 + Ed25519) & encrypted SQLite chats/notes
--       are stored exclusively on-device in IndexedDB / localStorage.
--     - Real-time message delivery uses the blind in-memory WebSocket relay
--       (`server/src/index.js`) with Ed25519 Proof-of-Possession and short-lived
--       v1 HMAC tokens (`/api/relay/token`).
--   Therefore, ZERO Supabase database tables are required.
--
-- Safety:
--   Review before executing against a live Supabase project.
-- =============================================================================

BEGIN;

-- 1. Drop legacy UQZERA / Cloak tables (cascades dependent policies, triggers, and views)
DROP TABLE IF EXISTS public.messages     CASCADE;
DROP TABLE IF EXISTS public.chats        CASCADE;
DROP TABLE IF EXISTS public.sessions     CASCADE;
DROP TABLE IF EXISTS public.contacts     CASCADE;
DROP TABLE IF EXISTS public.relay_queue  CASCADE;
DROP TABLE IF EXISTS public.consent_log  CASCADE;
DROP TABLE IF EXISTS public.users        CASCADE;

-- Defensive cleanup for any older Cloak / pre-reset tables if present
DROP TABLE IF EXISTS public.profiles     CASCADE;
DROP TABLE IF EXISTS public.rooms        CASCADE;
DROP TABLE IF EXISTS public.vaults       CASCADE;
DROP TABLE IF EXISTS public.devices      CASCADE;
DROP TABLE IF EXISTS public.prekeys      CASCADE;

-- 2. Drop any obsolete helper functions / views if present
DROP VIEW IF EXISTS public.active_sessions CASCADE;
DROP FUNCTION IF EXISTS public.handle_new_user() CASCADE;
DROP FUNCTION IF EXISTS public.purge_expired_relay_queue() CASCADE;

COMMIT;
