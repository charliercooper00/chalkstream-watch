-- Minimal stand-in for Supabase Auth so the migrations and rules can be tested on plain PostgreSQL.
-- For local and automated tests only. Never run this against a Supabase project.
create role anon nologin;
create role authenticated nologin;
create schema extensions;
create schema auth;
grant usage on schema extensions, auth, public to anon, authenticated;
create table auth.users (id uuid primary key, aud text, role text, email text, encrypted_password text, created_at timestamptz, updated_at timestamptz);
create function auth.uid() returns uuid language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''), nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')::uuid $$;
alter default privileges in schema extensions grant execute on functions to public;
