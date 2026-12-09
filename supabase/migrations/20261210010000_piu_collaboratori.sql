-- =====================================================================
-- Più collaboratori sullo stesso record (richiesta di Edoardo, 9 dic 2026)
-- =====================================================================
-- partner_id resta il collaboratore principale; le tabelle *_partners
-- aggiungono altri collaboratori. Scelta "tutto in comune": ogni
-- collaboratore incluso vede l'intero record (importi collaboratore, note,
-- allegati, voci mensili). Gli importi personali restano solo dell'admin.
-- Le tabelle si leggono e si scrivono solo come admin (RPC).

create table public.client_partners (
  client_id  uuid not null references public.clients (id) on delete cascade,
  partner_id uuid not null references public.partners (id) on delete restrict,
  primary key (client_id, partner_id)
);
create table public.quote_partners (
  quote_id   uuid not null references public.quotes (id) on delete cascade,
  partner_id uuid not null references public.partners (id) on delete restrict,
  primary key (quote_id, partner_id)
);
create table public.contract_partners (
  contract_id uuid not null references public.contracts (id) on delete cascade,
  partner_id  uuid not null references public.partners (id) on delete restrict,
  primary key (contract_id, partner_id)
);
create index client_partners_partner_idx on public.client_partners (partner_id);
create index quote_partners_partner_idx on public.quote_partners (partner_id);
create index contract_partners_partner_idx on public.contract_partners (partner_id);

alter table public.client_partners enable row level security;
alter table public.quote_partners enable row level security;
alter table public.contract_partners enable row level security;
revoke all on public.client_partners, public.quote_partners, public.contract_partners from anon, authenticated;
grant select on public.client_partners, public.quote_partners, public.contract_partners to authenticated;
create policy client_partners_admin on public.client_partners for select to authenticated
  using ((select public.is_admin()));
create policy quote_partners_admin on public.quote_partners for select to authenticated
  using ((select public.is_admin()));
create policy contract_partners_admin on public.contract_partners for select to authenticated
  using ((select public.is_admin()));

-- ---- visibilità estesa ai collaboratori aggiuntivi ----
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
      or exists (select 1 from public.quote_partners x
                  where x.quote_id = p_id and x.partner_id = public.current_partner_id())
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
      or exists (select 1 from public.contract_partners x
                  where x.contract_id = p_id and x.partner_id = public.current_partner_id())
$$;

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
      or exists (select 1 from public.client_partners x
                  where x.client_id = p_id and x.partner_id = public.current_partner_id())
      or exists (select 1 from public.quotes q
                  where q.client_id = p_id and public.can_see_quote(q.id))
      or exists (select 1 from public.contracts k
                  where k.client_id = p_id and public.can_see_contract(k.id))
$$;

-- Modifica dei record anche per i collaboratori aggiuntivi
create or replace function public.can_edit_client(p_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_admin()
      or exists (select 1 from public.clients c
                  where c.id = p_id and c.partner_id = public.current_partner_id())
      or exists (select 1 from public.client_partners x
                  where x.client_id = p_id and x.partner_id = public.current_partner_id())
$$;
revoke all on function public.can_edit_client(uuid) from public, anon;
grant execute on function public.can_edit_client(uuid) to authenticated;

drop policy clients_update on public.clients;
create policy clients_update on public.clients for update to authenticated
  using ((select public.is_admin()) or partner_id = (select public.current_partner_id()) or public.can_edit_client(id))
  with check ((select public.is_authorized()));

drop policy quotes_select on public.quotes;
drop policy quotes_update on public.quotes;
create policy quotes_select on public.quotes for select to authenticated
  using ((select public.is_admin()) or partner_id = (select public.current_partner_id()) or public.can_see_quote(id));
create policy quotes_update on public.quotes for update to authenticated
  using ((select public.is_admin()) or partner_id = (select public.current_partner_id()) or public.can_see_quote(id))
  with check ((select public.is_authorized()));

drop policy contracts_select on public.contracts;
drop policy contracts_update on public.contracts;
create policy contracts_select on public.contracts for select to authenticated
  using ((select public.is_admin()) or partner_id = (select public.current_partner_id()) or public.can_see_contract(id));
create policy contracts_update on public.contracts for update to authenticated
  using ((select public.is_admin()) or partner_id = (select public.current_partner_id()) or public.can_see_contract(id))
  with check ((select public.is_authorized()));

-- ---- l'admin imposta i collaboratori aggiuntivi ----
create or replace function public.admin_set_extra_partners(p_kind text, p_id uuid, p_partner_ids uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare v_main uuid;
begin
  if not public.is_admin() then
    raise exception 'Accesso non autorizzato.' using errcode = '42501';
  end if;
  if p_kind = 'client' then
    select partner_id into v_main from public.clients where id = p_id;
    delete from public.client_partners where client_id = p_id;
    insert into public.client_partners (client_id, partner_id)
      select distinct p_id, x from unnest(coalesce(p_partner_ids, '{}')) x where x is distinct from v_main;
  elsif p_kind = 'quote' then
    select partner_id into v_main from public.quotes where id = p_id;
    delete from public.quote_partners where quote_id = p_id;
    insert into public.quote_partners (quote_id, partner_id)
      select distinct p_id, x from unnest(coalesce(p_partner_ids, '{}')) x where x is distinct from v_main;
  elsif p_kind = 'contract' then
    select partner_id into v_main from public.contracts where id = p_id;
    delete from public.contract_partners where contract_id = p_id;
    insert into public.contract_partners (contract_id, partner_id)
      select distinct p_id, x from unnest(coalesce(p_partner_ids, '{}')) x where x is distinct from v_main;
  else
    raise exception 'Tipo non valido.' using errcode = '22023';
  end if;
end;
$$;
revoke all on function public.admin_set_extra_partners(text, uuid, uuid[]) from public, anon;
grant execute on function public.admin_set_extra_partners(text, uuid, uuid[]) to authenticated;

-- Conversione e duplicazione portano con sé i collaboratori aggiuntivi
create or replace function public.tg_copy_extra_partners()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if public.is_restoring() then
    return new;
  end if;
  if tg_table_name = 'contracts' and new.quote_id is not null then
    insert into public.contract_partners (contract_id, partner_id)
      select new.id, partner_id from public.quote_partners where quote_id = new.quote_id
      on conflict do nothing;
  end if;
  return new;
end;
$$;
revoke all on function public.tg_copy_extra_partners() from public, anon, authenticated;
create trigger contracts_copy_partners after insert on public.contracts
  for each row execute function public.tg_copy_extra_partners();

-- Eliminazione di un collaboratore: anche i collegamenti aggiuntivi lo bloccano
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
     or exists (select 1 from public.contracts where partner_id = p_id)
     or exists (select 1 from public.client_partners where partner_id = p_id)
     or exists (select 1 from public.quote_partners where partner_id = p_id)
     or exists (select 1 from public.contract_partners where partner_id = p_id) then
    raise exception 'Il collaboratore ha ancora utenti o record collegati.' using errcode = 'P0001';
  end if;
  delete from public.partners where id = p_id;
end;
$$;

-- Un contratto nato dalla conversione mantiene il collaboratore principale
-- del preventivo anche se a convertire è un collaboratore aggiuntivo.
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
    if not (tg_table_name = 'contracts'
            and (to_jsonb(new) ->> 'quote_id') is not null
            and public.can_see_quote((to_jsonb(new) ->> 'quote_id')::uuid)) then
      new.partner_id := public.current_partner_id();
    end if;
  else
    new.partner_id := old.partner_id;
  end if;
  if tg_table_name in ('quotes', 'contracts') then
    if (tg_op = 'INSERT' or (to_jsonb(new) ->> 'client_id') is distinct from (to_jsonb(old) ->> 'client_id'))
       and not public.can_see_client((to_jsonb(new) ->> 'client_id')::uuid) then
      raise exception 'Cliente non trovato.' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;
