-- =====================================================================
-- Hook "Before User Created" (facoltativo ma consigliato)
-- =====================================================================
-- Blocca la creazione dell'account Supabase per qualsiasi email Google non
-- presente in public.app_users. È una difesa in più: anche senza hook, le
-- policy RLS impediscono a un account non autorizzato di vedere o
-- modificare qualsiasi dato.
--
-- Attivazione: Dashboard Supabase > Authentication > Hooks >
--   "Before User Created" > Postgres > public.hook_before_user_created
create or replace function public.hook_before_user_created(event jsonb)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_email text := lower(btrim(coalesce(event -> 'user' ->> 'email', '')));
begin
  if v_email <> '' and exists (select 1 from public.app_users where email = v_email) then
    return '{}'::jsonb;
  end if;
  return jsonb_build_object(
    'error', jsonb_build_object(
      'message', 'Questo account Google non è autorizzato ad accedere.',
      'http_code', 403
    )
  );
end;
$$;

grant usage on schema public to supabase_auth_admin;
grant execute on function public.hook_before_user_created(jsonb) to supabase_auth_admin;
revoke execute on function public.hook_before_user_created(jsonb) from authenticated, anon, public;

grant select on public.app_users to supabase_auth_admin;
create policy app_users_auth_admin_read on public.app_users
  for select to supabase_auth_admin using (true);
