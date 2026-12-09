-- =====================================================================
-- Collaboratori (richiesta di Edoardo, 9 dic 2026)
-- =====================================================================
-- * Ogni cliente, preventivo e contratto appartiene a un collaboratore
--   (partner) oppure a nessuno = "solo mio" (visibile solo all'admin).
--   Il collaboratore predefinito è Creact: i dati esistenti restano suoi.
-- * Ogni utente non admin è legato a un collaboratore e vede SOLO i record
--   di quel collaboratore (più le voci mensili, note, allegati e cronologia
--   che ne dipendono). Gli importi personali restano solo dell'admin.
-- * L'admin aggiunge collaboratori e utenti dall'app (funzioni admin_*);
--   nessuno può cambiare il proprio ruolo né diventare admin.
-- =====================================================================

create table public.partners (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (btrim(name) <> '' and length(name) <= 100),
  is_default boolean not null default false,
  created_at timestamptz not null default now()
);
create unique index partners_name_idx on public.partners (lower(btrim(name)));
create unique index partners_single_default on public.partners (is_default) where is_default;
-- Database già in uso: i dati esistenti sono di Creact. Su un database nuovo
-- (es. prima di un ripristino) la tabella resta vuota: il primo collaboratore
-- creato dall'app diventa il predefinito.
insert into public.partners (name, is_default)
select 'Creact', true
where exists (select 1 from public.app_users where role <> 'admin')
   or exists (select 1 from public.clients);

alter table public.partners enable row level security;
revoke all on public.partners from anon, authenticated;
grant select on public.partners to authenticated;

create or replace function public.default_partner_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select id from public.partners where is_default limit 1
$$;
revoke all on function public.default_partner_id() from public, anon;
grant execute on function public.default_partner_id() to authenticated;

-- ---- utenti legati a un collaboratore ----
alter table public.app_users
  add column partner_id uuid references public.partners (id) on delete restrict;
update public.app_users set partner_id = public.default_partner_id() where role <> 'admin';

create or replace function public.tg_app_user_partner()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.role = 'admin' then
    new.partner_id := null;
  elsif new.partner_id is null then
    new.partner_id := public.default_partner_id();
  end if;
  return new;
end;
$$;
revoke all on function public.tg_app_user_partner() from public, anon, authenticated;
create trigger app_users_partner before insert or update on public.app_users
  for each row execute function public.tg_app_user_partner();
alter table public.app_users
  add constraint app_users_partner_chk check ((role = 'admin') = (partner_id is null));

-- Collaboratore dell'utente corrente (null per admin e non autorizzati).
create or replace function public.current_partner_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select au.partner_id
  from public.app_users au
  join auth.users u on lower(u.email) = au.email
  where u.id = auth.uid()
    and u.email_confirmed_at is not null
    and coalesce(u.raw_app_meta_data ->> 'provider', '') = 'google'
    and au.role <> 'admin'
  limit 1
$$;
revoke all on function public.current_partner_id() from public, anon;
grant execute on function public.current_partner_id() to authenticated;

create policy partners_select on public.partners for select to authenticated
  using ((select public.is_admin()) or id = (select public.current_partner_id()));

-- ---- colonna collaboratore sui record ----
alter table public.clients add column partner_id uuid references public.partners (id) on delete restrict;
alter table public.quotes add column partner_id uuid references public.partners (id) on delete restrict;
alter table public.contracts add column partner_id uuid references public.partners (id) on delete restrict;
update public.clients set partner_id = public.default_partner_id();
update public.quotes set partner_id = public.default_partner_id();
update public.contracts set partner_id = public.default_partner_id();
-- Se il campo non viene indicato vale il collaboratore predefinito (Creact);
-- null esplicito = "solo mio".
alter table public.clients alter column partner_id set default public.default_partner_id();
alter table public.quotes alter column partner_id set default public.default_partner_id();
alter table public.contracts alter column partner_id set default public.default_partner_id();
create index clients_partner_idx on public.clients (partner_id);
create index quotes_partner_idx on public.quotes (partner_id);
create index contracts_partner_idx on public.contracts (partner_id);
grant update (partner_id) on public.clients, public.quotes, public.contracts to authenticated;

-- ---- visibilità ----
create or replace function public.can_see_client(p_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_admin()
      or exists (select 1 from public.clients c
                  where c.id = p_id and c.partner_id = public.current_partner_id())
      or exists (select 1 from public.quotes q
                  where q.client_id = p_id and q.partner_id = public.current_partner_id())
      or exists (select 1 from public.contracts k
                  where k.client_id = p_id and k.partner_id = public.current_partner_id())
$$;

create or replace function public.can_see_quote(p_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_admin()
      or exists (select 1 from public.quotes q
                  where q.id = p_id and q.partner_id = public.current_partner_id())
$$;

create or replace function public.can_see_contract(p_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_admin()
      or exists (select 1 from public.contracts k
                  where k.id = p_id and k.partner_id = public.current_partner_id())
$$;

create or replace function public.can_see_entity(p_type text, p_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_admin() or case p_type
    when 'clients' then public.can_see_client(p_id)
    when 'quotes' then public.can_see_quote(p_id)
    when 'contracts' then public.can_see_contract(p_id)
    when 'monthly_items' then exists (
      select 1 from public.monthly_items m where m.id = p_id and public.can_see_contract(m.contract_id))
    else false
  end
$$;

revoke all on function public.can_see_client(uuid) from public, anon;
revoke all on function public.can_see_quote(uuid) from public, anon;
revoke all on function public.can_see_contract(uuid) from public, anon;
revoke all on function public.can_see_entity(text, uuid) from public, anon;
grant execute on function public.can_see_client(uuid) to authenticated;
grant execute on function public.can_see_quote(uuid) to authenticated;
grant execute on function public.can_see_contract(uuid) to authenticated;
grant execute on function public.can_see_entity(text, uuid) to authenticated;

-- ---- il collaboratore lo sceglie solo l'admin ----
create or replace function public.tg_partner_before()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if public.is_restoring() or public.is_admin() then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.partner_id := public.current_partner_id();
  else
    new.partner_id := old.partner_id;
  end if;
  -- un collaboratore collega preventivi e contratti solo a clienti che vede
  if tg_table_name in ('quotes', 'contracts') then
    if (tg_op = 'INSERT' or (to_jsonb(new) ->> 'client_id') is distinct from (to_jsonb(old) ->> 'client_id'))
       and not public.can_see_client((to_jsonb(new) ->> 'client_id')::uuid) then
      raise exception 'Cliente non trovato.' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.tg_partner_before() from public, anon, authenticated;
create trigger clients_partner before insert or update on public.clients
  for each row execute function public.tg_partner_before();
create trigger quotes_partner before insert or update on public.quotes
  for each row execute function public.tg_partner_before();
create trigger contracts_partner before insert or update on public.contracts
  for each row execute function public.tg_partner_before();

-- ---- policy ----
drop policy clients_select on public.clients;
drop policy clients_insert on public.clients;
drop policy clients_update on public.clients;
create policy clients_select on public.clients for select to authenticated
  using ((select public.is_admin()) or partner_id = (select public.current_partner_id())
         or ((select public.is_authorized()) and public.can_see_client(id)));
create policy clients_insert on public.clients for insert to authenticated
  with check ((select public.is_admin()) or partner_id = (select public.current_partner_id()));
create policy clients_update on public.clients for update to authenticated
  using ((select public.is_admin()) or partner_id = (select public.current_partner_id()))
  with check ((select public.is_admin()) or partner_id = (select public.current_partner_id()));

drop policy quotes_select on public.quotes;
drop policy quotes_insert on public.quotes;
drop policy quotes_update on public.quotes;
create policy quotes_select on public.quotes for select to authenticated
  using ((select public.is_admin()) or partner_id = (select public.current_partner_id()));
create policy quotes_insert on public.quotes for insert to authenticated
  with check ((select public.is_admin()) or partner_id = (select public.current_partner_id()));
create policy quotes_update on public.quotes for update to authenticated
  using ((select public.is_admin()) or partner_id = (select public.current_partner_id()))
  with check ((select public.is_admin()) or partner_id = (select public.current_partner_id()));

drop policy contracts_select on public.contracts;
drop policy contracts_insert on public.contracts;
drop policy contracts_update on public.contracts;
create policy contracts_select on public.contracts for select to authenticated
  using ((select public.is_admin()) or partner_id = (select public.current_partner_id()));
create policy contracts_insert on public.contracts for insert to authenticated
  with check (((select public.is_admin()) or partner_id = (select public.current_partner_id()))
              and quote_id is null);
create policy contracts_update on public.contracts for update to authenticated
  using ((select public.is_admin()) or partner_id = (select public.current_partner_id()))
  with check ((select public.is_admin()) or partner_id = (select public.current_partner_id()));

drop policy monthly_select on public.monthly_items;
drop policy monthly_insert on public.monthly_items;
drop policy monthly_update on public.monthly_items;
create policy monthly_select on public.monthly_items for select to authenticated
  using ((select public.is_authorized()) and public.can_see_contract(contract_id));
create policy monthly_insert on public.monthly_items for insert to authenticated
  with check ((select public.is_authorized()) and public.can_see_contract(contract_id));
create policy monthly_update on public.monthly_items for update to authenticated
  using ((select public.is_authorized()) and public.can_see_contract(contract_id))
  with check ((select public.is_authorized()) and public.can_see_contract(contract_id));

drop policy notes_select on public.notes;
drop policy notes_insert on public.notes;
drop policy notes_update on public.notes;
drop policy notes_delete on public.notes;
create policy notes_select on public.notes for select to authenticated
  using ((select public.is_authorized())
         and (public.can_see_quote(quote_id) or public.can_see_contract(contract_id)));
create policy notes_insert on public.notes for insert to authenticated
  with check ((select public.is_authorized()) and author_id = (select auth.uid())
              and (public.can_see_quote(quote_id) or public.can_see_contract(contract_id)));
create policy notes_update on public.notes for update to authenticated
  using ((select public.is_authorized()) and author_id = (select auth.uid())
         and (public.can_see_quote(quote_id) or public.can_see_contract(contract_id)))
  with check ((select public.is_authorized()) and author_id = (select auth.uid()));
create policy notes_delete on public.notes for delete to authenticated
  using ((select public.is_authorized()) and author_id = (select auth.uid())
         and (public.can_see_quote(quote_id) or public.can_see_contract(contract_id)));

drop policy attachments_select on public.attachments;
drop policy attachments_insert on public.attachments;
drop policy attachments_delete on public.attachments;
create policy attachments_select on public.attachments for select to authenticated
  using ((select public.is_authorized())
         and (public.can_see_quote(quote_id) or public.can_see_contract(contract_id)));
create policy attachments_insert on public.attachments for insert to authenticated
  with check ((select public.is_authorized()) and uploaded_by = (select auth.uid())
              and (public.can_see_quote(quote_id) or public.can_see_contract(contract_id)));
create policy attachments_delete on public.attachments for delete to authenticated
  using ((select public.is_authorized())
         and (public.can_see_quote(quote_id) or public.can_see_contract(contract_id))
         and (uploaded_by = (select auth.uid()) or (select public.is_admin())));

drop policy activity_select on public.activity_log;
create policy activity_select on public.activity_log for select to authenticated
  using ((select public.is_authorized()) and public.can_see_entity(entity_type, entity_id));

-- ---- storage: solo i file dei record visibili ----
create or replace function public.storage_parent_visible(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case (storage.foldername(p_name))[1]
    when 'quote' then exists (
      select 1 from public.quotes q
       where q.id::text = (storage.foldername(p_name))[2] and public.can_see_quote(q.id))
    when 'contract' then exists (
      select 1 from public.contracts k
       where k.id::text = (storage.foldername(p_name))[2] and public.can_see_contract(k.id))
    else false
  end
$$;
revoke all on function public.storage_parent_visible(text) from public, anon;
grant execute on function public.storage_parent_visible(text) to authenticated;

drop policy allegati_select on storage.objects;
drop policy allegati_insert on storage.objects;
drop policy allegati_delete on storage.objects;
create policy allegati_select on storage.objects for select to authenticated
  using (bucket_id = 'allegati' and (select public.is_authorized())
         and public.storage_parent_visible(name));
create policy allegati_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'allegati' and (select public.is_authorized())
              and public.storage_parent_visible(name));
create policy allegati_delete on storage.objects for delete to authenticated
  using (bucket_id = 'allegati' and (select public.is_authorized())
         and public.storage_parent_visible(name)
         and (owner_id = (select auth.uid())::text or (select public.is_admin())));

-- ---- membri: un collaboratore vede l'admin e i propri colleghi ----
drop function public.list_members();
create function public.list_members()
returns table (user_id uuid, display_name text, role text, partner_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select u.id, au.display_name, au.role::text, au.partner_id
  from public.app_users au
  join auth.users u on lower(u.email) = au.email
  where public.is_authorized()
    and u.email_confirmed_at is not null
    and coalesce(u.raw_app_meta_data ->> 'provider', '') = 'google'
    and (public.is_admin() or au.role = 'admin' or au.partner_id = public.current_partner_id())
$$;
revoke all on function public.list_members() from public, anon;
grant execute on function public.list_members() to authenticated;

-- ---- funzioni RPC esistenti: rispettano la visibilità ----
create or replace function public.convert_quote_to_contract(p_quote_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  q public.quotes%rowtype;
  qp public.quote_private%rowtype;
  v_existing text;
  v_contract_id uuid;
  v_item_id uuid;
  v_today date := (now() at time zone 'Europe/Rome')::date;
begin
  if not public.is_authorized() then
    raise exception 'Accesso non autorizzato.' using errcode = '42501';
  end if;

  select * into q from public.quotes where id = p_quote_id for update;
  if not found or not public.can_see_quote(p_quote_id) then
    raise exception 'Preventivo non trovato.' using errcode = 'P0002';
  end if;

  select code into v_existing from public.contracts where quote_id = p_quote_id;
  if v_existing is not null then
    raise exception 'Questo preventivo è già stato convertito nel contratto %.', v_existing
      using errcode = '23505';
  end if;

  if q.status <> 'accettato' then
    raise exception 'Solo un preventivo accettato può essere convertito.' using errcode = 'P0001';
  end if;

  select * into qp from public.quote_private where quote_id = p_quote_id;

  insert into public.contracts (client_id, quote_id, title, description, terms, accepted_on,
                                status, agreed_creact, final_creact, partner_id)
  values (q.client_id, q.id, q.title, q.description,
          nullif(concat_ws(E'\n\n', nullif(q.proposal, ''), nullif(q.monthly_terms, '')), ''),
          v_today, 'chiuso', q.amount_creact, null, q.partner_id)
  returning id into v_contract_id;

  update public.contract_private
     set agreed_mine = qp.amount_mine, final_mine = null
   where contract_id = v_contract_id;

  if q.proposed_monthly_creact is not null
     or qp.proposed_monthly_mine is not null
     or coalesce(btrim(q.monthly_terms), '') <> '' then
    insert into public.monthly_items (contract_id, description, start_date, renewal_day,
                                      amount_creact, status, notes)
    values (v_contract_id,
            left('Canone da ' || q.code || ' – ' || q.title, 500),
            v_today, extract(day from v_today)::smallint,
            q.proposed_monthly_creact, 'attivo',
            nullif(q.monthly_terms, ''))
    returning id into v_item_id;

    update public.monthly_private
       set monthly_mine = qp.proposed_monthly_mine
     where item_id = v_item_id;

    update public.contracts set status = 'attivo' where id = v_contract_id;
  end if;

  insert into public.activity_log (entity_type, entity_id, action, actor_id)
  values ('quotes', q.id, 'convertito', auth.uid());

  return v_contract_id;
end;
$$;
revoke all on function public.convert_quote_to_contract(uuid) from public, anon;
grant execute on function public.convert_quote_to_contract(uuid) to authenticated;

create or replace function public.duplicate_quote(p_quote_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  q public.quotes%rowtype;
  v_id uuid;
begin
  if not public.is_authorized() then
    raise exception 'Accesso non autorizzato.' using errcode = '42501';
  end if;
  select * into q from public.quotes where id = p_quote_id;
  if not found or not public.can_see_quote(p_quote_id) then
    raise exception 'Preventivo non trovato.' using errcode = 'P0002';
  end if;

  insert into public.quotes (client_id, title, description, proposal, status, amount_creact,
                             monthly_terms, proposed_monthly_creact, partner_id)
  values (q.client_id, left('Copia di ' || q.title, 200), q.description, q.proposal, 'bozza',
          q.amount_creact, q.monthly_terms, q.proposed_monthly_creact, q.partner_id)
  returning id into v_id;

  update public.quote_private dst
     set amount_mine = src.amount_mine,
         proposed_monthly_mine = src.proposed_monthly_mine
    from public.quote_private src
   where dst.quote_id = v_id and src.quote_id = p_quote_id;

  return v_id;
end;
$$;
revoke all on function public.duplicate_quote(uuid) from public, anon;
grant execute on function public.duplicate_quote(uuid) to authenticated;

-- ---- gestione collaboratori e utenti (solo admin) ----
create or replace function public.admin_save_partner(p_id uuid, p_name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare v_id uuid;
begin
  if not public.is_admin() then
    raise exception 'Accesso non autorizzato.' using errcode = '42501';
  end if;
  if p_id is null then
    insert into public.partners (name, is_default)
    values (btrim(p_name), not exists (select 1 from public.partners where is_default))
    returning id into v_id;
  else
    update public.partners set name = btrim(p_name) where id = p_id returning id into v_id;
    if v_id is null then
      raise exception 'Collaboratore non trovato.' using errcode = 'P0002';
    end if;
  end if;
  return v_id;
end;
$$;

create or replace function public.admin_delete_partner(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Accesso non autorizzato.' using errcode = '42501';
  end if;
  if exists (select 1 from public.partners where id = p_id and is_default) then
    raise exception 'Il collaboratore predefinito non si può eliminare.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.app_users where partner_id = p_id)
     or exists (select 1 from public.clients where partner_id = p_id)
     or exists (select 1 from public.quotes where partner_id = p_id)
     or exists (select 1 from public.contracts where partner_id = p_id) then
    raise exception 'Il collaboratore ha ancora utenti o record collegati.' using errcode = 'P0001';
  end if;
  delete from public.partners where id = p_id;
end;
$$;

create or replace function public.admin_list_users()
returns table (email text, display_name text, role text, partner_id uuid,
               created_at timestamptz, last_sign_in_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select au.email, au.display_name, au.role::text, au.partner_id, au.created_at,
         (select max(u.last_sign_in_at) from auth.users u where lower(u.email) = au.email)
  from public.app_users au
  where public.is_admin()
  order by au.role, au.display_name
$$;

-- Aggiunge o modifica un utente collaboratore. Non crea admin e non tocca
-- l'account admin (nessuno cambia il proprio ruolo).
create or replace function public.admin_save_user(p_email text, p_display_name text, p_partner_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare v_email text := lower(btrim(coalesce(p_email, '')));
begin
  if not public.is_admin() then
    raise exception 'Accesso non autorizzato.' using errcode = '42501';
  end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'Email non valida.' using errcode = '22023';
  end if;
  if exists (select 1 from public.app_users where email = v_email and role = 'admin') then
    raise exception 'L''account amministratore non si modifica da qui.' using errcode = '42501';
  end if;
  if p_partner_id is null or not exists (select 1 from public.partners where id = p_partner_id) then
    raise exception 'Scegli il collaboratore.' using errcode = '22023';
  end if;
  insert into public.app_users (email, role, display_name, partner_id)
  values (v_email, 'creact', btrim(p_display_name), p_partner_id)
  on conflict (email) do update
    set display_name = excluded.display_name, partner_id = excluded.partner_id;
end;
$$;

create or replace function public.admin_remove_user(p_email text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare v_email text := lower(btrim(coalesce(p_email, '')));
begin
  if not public.is_admin() then
    raise exception 'Accesso non autorizzato.' using errcode = '42501';
  end if;
  if exists (select 1 from public.app_users where email = v_email and role = 'admin') then
    raise exception 'L''account amministratore non si rimuove.' using errcode = '42501';
  end if;
  delete from public.app_users where email = v_email;
end;
$$;

revoke all on function public.admin_save_partner(uuid, text) from public, anon;
revoke all on function public.admin_delete_partner(uuid) from public, anon;
revoke all on function public.admin_list_users() from public, anon;
revoke all on function public.admin_save_user(text, text, uuid) from public, anon;
revoke all on function public.admin_remove_user(text) from public, anon;
grant execute on function public.admin_save_partner(uuid, text) to authenticated;
grant execute on function public.admin_delete_partner(uuid) to authenticated;
grant execute on function public.admin_list_users() to authenticated;
grant execute on function public.admin_save_user(text, text, uuid) to authenticated;
grant execute on function public.admin_remove_user(text) to authenticated;
