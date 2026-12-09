-- Impostazioni riservate all'amministratore (es. link del foglio "Conti con Creact").
-- Solo l'admin può leggerle o modificarle; Creact non vede nemmeno che esistono.
create table public.admin_settings (
  key        text primary key check (key ~ '^[a-z_]{1,40}$'),
  value      text check (length(value) <= 2000),
  updated_at timestamptz not null default now()
);
alter table public.admin_settings enable row level security;
revoke all on public.admin_settings from anon, authenticated;
grant select, insert, update, delete on public.admin_settings to authenticated;
create policy admin_settings_all on public.admin_settings for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
