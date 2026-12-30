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
-- The parts of Supabase Storage that the photo rules rely on.
create schema storage;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets(id), name text, unique (bucket_id, name));
alter table storage.objects enable row level security;
create function storage.foldername(name text) returns text[] language sql immutable as $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
grant usage on schema storage to anon, authenticated;
grant select, insert, update, delete on storage.objects to anon, authenticated;
