-- =====================================================================
-- Eliminazione completa (solo admin)
-- =====================================================================
-- Elimina un elemento insieme a ciò che dipende da lui, in una sola
-- transazione:
--   monthly  → la voce mensile (e i suoi importi riservati)
--   contract → voci mensili, note, allegati, importi riservati, contratto
--   quote    → note, allegati, importi, preventivo; se è stato convertito:
--              con p_with_contract elimina anche il contratto, altrimenti il
--              contratto resta e perde solo il collegamento al preventivo
--   client   → tutti i contratti e preventivi del cliente, poi il cliente
-- Restituisce i percorsi dei file da togliere dallo storage (lo fa l'app).

-- Il collegamento contratto → preventivo resta immodificabile, tranne lo
-- scollegamento fatto da questa funzione quando si elimina il preventivo.
create or replace function public.tg_contract_before()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if public.is_restoring() then
    return coalesce(new, old);
  end if;
  if tg_op = 'INSERT' then
    new.code := public.next_code('CTR');
  else
    new.code := old.code;
    if new.quote_id is distinct from old.quote_id
       and not (new.quote_id is null and coalesce(current_setting('app.detach_quote', true), '') = old.quote_id::text) then
      raise exception 'Il preventivo di origine non può essere modificato.' using errcode = 'P0001';
    end if;
  end if;
  return new;
end;
$$;

create or replace function public.admin_delete(p_kind text, p_id uuid, p_with_contract boolean default false)
returns text[]
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_paths text[] := '{}';
  v_contract uuid;
  v_quote uuid;
begin
  if not public.is_admin() then
    raise exception 'Solo l''amministratore può eliminare.' using errcode = '42501';
  end if;

  if p_kind = 'monthly' then
    delete from public.monthly_items where id = p_id;
    if not found then raise exception 'Voce mensile non trovata.' using errcode = 'P0002'; end if;

  elsif p_kind = 'contract' then
    select coalesce(array_agg(storage_path), '{}') into v_paths from public.attachments where contract_id = p_id;
    delete from public.monthly_items where contract_id = p_id;
    delete from public.contracts where id = p_id;
    if not found then raise exception 'Contratto non trovato.' using errcode = 'P0002'; end if;

  elsif p_kind = 'quote' then
    select id into v_contract from public.contracts where quote_id = p_id;
    if v_contract is not null then
      if p_with_contract then
        v_paths := v_paths || public.admin_delete('contract', v_contract);
      else
        perform set_config('app.detach_quote', p_id::text, true);
        update public.contracts set quote_id = null where id = v_contract;
        perform set_config('app.detach_quote', '', true);
      end if;
    end if;
    v_paths := v_paths || (select coalesce(array_agg(storage_path), '{}') from public.attachments where quote_id = p_id);
    delete from public.quotes where id = p_id;
    if not found then raise exception 'Preventivo non trovato.' using errcode = 'P0002'; end if;

  elsif p_kind = 'client' then
    for v_contract in select id from public.contracts where client_id = p_id loop
      v_paths := v_paths || public.admin_delete('contract', v_contract);
    end loop;
    for v_quote in select id from public.quotes where client_id = p_id loop
      v_paths := v_paths || public.admin_delete('quote', v_quote);
    end loop;
    delete from public.clients where id = p_id;
    if not found then raise exception 'Cliente non trovato.' using errcode = 'P0002'; end if;

  else
    raise exception 'Tipo non valido.' using errcode = '22023';
  end if;

  return v_paths;
end;
$$;
revoke all on function public.admin_delete(text, uuid, boolean) from public, anon;
grant execute on function public.admin_delete(text, uuid, boolean) to authenticated;
