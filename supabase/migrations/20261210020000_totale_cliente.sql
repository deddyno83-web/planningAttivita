-- Totale chiesto al cliente (richiesta di Edoardo, 9 dic 2026).
-- Ripartizione: totale cliente = quota collaboratore/i (*_creact) + quota mia
-- (privata, *_mine). Decisione di Edoardo: il totale è IN COMUNE con i
-- collaboratori del record (sta nelle tabelle condivise); dal totale meno la
-- quota collaboratore si può quindi ricavare la quota mia, ed è accettato.
alter table public.quotes
  add column amount_client numeric(12, 2) check (amount_client >= 0),
  add column proposed_monthly_client numeric(12, 2) check (proposed_monthly_client >= 0);
alter table public.contracts
  add column agreed_client numeric(12, 2) check (agreed_client >= 0),
  add column final_client numeric(12, 2) check (final_client >= 0);
alter table public.monthly_items
  add column monthly_client numeric(12, 2) check (monthly_client >= 0);

-- La conversione porta i totali cliente nel contratto e nel canone.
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
                                status, agreed_creact, final_creact, partner_id, agreed_client)
  values (q.client_id, q.id, q.title, q.description,
          nullif(concat_ws(E'\n\n', nullif(q.proposal, ''), nullif(q.monthly_terms, '')), ''),
          v_today, 'chiuso', q.amount_creact, null, q.partner_id, q.amount_client)
  returning id into v_contract_id;

  update public.contract_private
     set agreed_mine = qp.amount_mine, final_mine = null
   where contract_id = v_contract_id;

  if q.proposed_monthly_creact is not null
     or qp.proposed_monthly_mine is not null
     or q.proposed_monthly_client is not null
     or coalesce(btrim(q.monthly_terms), '') <> '' then
    insert into public.monthly_items (contract_id, description, start_date, renewal_day,
                                      amount_creact, status, notes, monthly_client)
    values (v_contract_id,
            left('Canone da ' || q.code || ' – ' || q.title, 500),
            v_today, extract(day from v_today)::smallint,
            q.proposed_monthly_creact, 'attivo',
            nullif(q.monthly_terms, ''), q.proposed_monthly_client)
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

-- La duplicazione copia anche i totali cliente.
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
                             monthly_terms, proposed_monthly_creact, partner_id,
                             amount_client, proposed_monthly_client)
  values (q.client_id, left('Copia di ' || q.title, 200), q.description, q.proposal, 'bozza',
          q.amount_creact, q.monthly_terms, q.proposed_monthly_creact, q.partner_id,
          q.amount_client, q.proposed_monthly_client)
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
