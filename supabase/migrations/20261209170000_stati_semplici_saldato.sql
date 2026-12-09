-- Semplificazione stati (richiesta di Edoardo, 9 dic 2026)
--
-- Contratti: solo "attivo" o "chiuso".
--   * attivo: lavoro in corso oppure con una parte mensile che continua;
--   * chiuso: una tantum concluso (si segna il concordato).
--   Conversione dei dati esistenti: completato/annullato -> chiuso, il resto -> attivo.
-- Voci mensili: solo "attivo" o "terminato".
--   Conversione: pianificato/attivo -> attivo, sospeso/cessato -> terminato.
-- Nuovi campi riservati all'admin su contract_private:
--   paid_mine (saldato a me da Creact) e paid_mine_on (data del saldo).

-- ---- contratti ----
create type public.contract_status_v2 as enum ('attivo', 'chiuso');
alter table public.contracts alter column status drop default;
alter table public.contracts
  alter column status type public.contract_status_v2
  using (case when status::text in ('completato', 'annullato') then 'chiuso' else 'attivo' end)::public.contract_status_v2;
drop type public.contract_status;
alter type public.contract_status_v2 rename to contract_status;
alter table public.contracts alter column status set default 'attivo';

-- ---- voci mensili ----
create type public.monthly_status_v2 as enum ('attivo', 'terminato');
alter table public.monthly_items alter column status drop default;
alter table public.monthly_items
  alter column status type public.monthly_status_v2
  using (case when status::text in ('sospeso', 'cessato') then 'terminato' else 'attivo' end)::public.monthly_status_v2;
drop type public.monthly_status;
alter type public.monthly_status_v2 rename to monthly_status;
alter table public.monthly_items alter column status set default 'attivo';

-- ---- saldato a me (solo admin: contract_private è già visibile/modificabile solo dall'admin) ----
alter table public.contract_private
  add column paid_mine boolean not null default false,
  add column paid_mine_on date,
  add constraint contract_private_paid_chk check (paid_mine or paid_mine_on is null);
grant update (paid_mine, paid_mine_on) on public.contract_private to authenticated;

-- ---- conversione preventivo -> contratto con i nuovi stati ----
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
  if not found then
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
                                status, agreed_creact, final_creact)
  values (q.client_id, q.id, q.title, q.description,
          nullif(concat_ws(E'\n\n', nullif(q.proposal, ''), nullif(q.monthly_terms, '')), ''),
          v_today, 'chiuso', q.amount_creact, null)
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

    -- con una parte mensile il contratto resta attivo
    update public.contracts set status = 'attivo' where id = v_contract_id;
  end if;

  insert into public.activity_log (entity_type, entity_id, action, actor_id)
  values ('quotes', q.id, 'convertito', auth.uid());

  return v_contract_id;
end;
$$;
revoke all on function public.convert_quote_to_contract(uuid) from public, anon;
grant execute on function public.convert_quote_to_contract(uuid) to authenticated;
