-- Ambiente minimo che riproduce gli elementi di Supabase usati dalle
-- migrazioni (ruoli, auth.uid(), auth.users, storage.objects), per poter
-- verificare le policy RLS su un PostgreSQL locale. NON usare in produzione.
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create role supabase_auth_admin nologin;
\ir mock_supabase_db.sql
