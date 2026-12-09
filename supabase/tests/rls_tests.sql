-- =====================================================================
-- Test di sicurezza e conversione lato database
-- Eseguiti da run-db-tests.sh su PostgreSQL locale con mock Supabase.
-- Ogni verifica fallita interrompe lo script con un errore esplicito.
-- =====================================================================
\set QUIET on
set client_min_messages = warning;

-- ---------- Identità di test ----------
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data) values
  ('00000000-0000-0000-0000-00000000000a', 'admin@example.com',    now(), '{"provider":"google"}'),
  ('00000000-0000-0000-0000-00000000000c', 'creact@example.com',   now(), '{"provider":"google"}'),
  ('00000000-0000-0000-0000-00000000000e', 'estraneo@example.com', now(), '{"provider":"google"}'),
  -- stessa email dell'admin ma via provider email: non deve valere come admin
  ('00000000-0000-0000-0000-0000000000ff', 'ADMIN@example.com',    now(), '{"provider":"email"}');

insert into public.partners (name, is_default) values ('Creact', true);
insert into public.app_users (email, role, display_name) values
  ('admin@example.com', 'admin', 'Amministratore'),
  ('creact@example.com', 'creact', 'Creact');

create schema tests;
create function tests.act_as(p_id uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated')::text, false);
$$;
grant usage on schema tests to authenticated;
grant execute on function tests.act_as(uuid) to authenticated;
create table tests.ids (k text primary key, v uuid);
grant all on tests.ids to authenticated;

create function tests.fail(msg text) returns void language plpgsql as $$
begin raise exception 'TEST FALLITO: %', msg; end; $$;
grant execute on function tests.fail(text) to authenticated;

-- Un secondo admin non è ammesso
do $$ begin
  begin
    insert into public.app_users values ('altro@example.com', 'admin', 'X');
    perform tests.fail('secondo admin inserito');
  exception when unique_violation then null; end;
end $$;

-- =====================================================================
-- 1. Amministratore: crea dati e importi personali
-- =====================================================================
select tests.act_as('00000000-0000-0000-0000-00000000000a') \gset
set role authenticated;

do $$
declare v_client uuid; v_quote uuid; v_code text;
begin
  if public.my_role() <> 'admin' then perform tests.fail('ruolo admin non riconosciuto'); end if;
  insert into public.admin_settings (key, value) values ('ledger_sheet', 'foglio-segreto');
  insert into public.clients (name) values ('Cliente Alfa') returning id into v_client;
  insert into public.quotes (client_id, title, amount_creact, monthly_terms, proposed_monthly_creact)
    values (v_client, 'Sito web', 1000, 'Hosting e manutenzione', 50)
    returning id, code into v_quote, v_code;
  if v_code !~ '^PRV-\d{4}-0001$' then perform tests.fail('codice preventivo inatteso ' || v_code); end if;
  update public.quote_private set amount_mine = 777.77, proposed_monthly_mine = 33 where quote_id = v_quote;
  if not found then perform tests.fail('admin non aggiorna importo personale'); end if;
  insert into tests.ids values ('client', v_client), ('quote', v_quote);
end $$;

-- Amount "non definito" distinto da zero
do $$
declare v_q uuid;
begin
  insert into public.quotes (client_id, title) values ((select v from tests.ids where k='client'), 'Senza importo')
    returning id into v_q;
  if (select amount_creact from public.quotes where id = v_q) is not null then
    perform tests.fail('importo mancante diventato valore');
  end if;
  insert into tests.ids values ('quote_null', v_q);
end $$;
reset role;

-- =====================================================================
-- 2. Creact: nessun accesso agli importi personali
-- =====================================================================
select tests.act_as('00000000-0000-0000-0000-00000000000c') \gset
set role authenticated;

do $$
declare n int; v_quote uuid := (select v from tests.ids where k='quote');
begin
  if public.my_role() <> 'creact' then perform tests.fail('ruolo creact non riconosciuto'); end if;

  -- impostazioni riservate dell'admin: invisibili e non modificabili
  select count(*) into n from public.admin_settings;
  if n <> 0 then perform tests.fail('creact legge admin_settings'); end if;
  update public.admin_settings set value = 'x';
  get diagnostics n = row_count;
  if n <> 0 then perform tests.fail('creact modifica admin_settings'); end if;
  begin
    insert into public.admin_settings (key, value) values ('altro', 'x');
    perform tests.fail('creact inserisce in admin_settings');
  exception when insufficient_privilege then null; end;
  if public.is_admin() then perform tests.fail('creact risulta admin'); end if;

  -- vede i dati condivisi
  select count(*) into n from public.quotes;
  if n <> 2 then perform tests.fail('creact non vede i preventivi condivisi'); end if;

  -- non vede gli importi personali (nessuna riga, nessun errore che li riveli)
  select count(*) into n from public.quote_private;
  if n <> 0 then perform tests.fail('creact legge quote_private'); end if;
  select count(*) into n from public.contract_private;
  if n <> 0 then perform tests.fail('creact legge contract_private'); end if;
  select count(*) into n from public.monthly_private;
  if n <> 0 then perform tests.fail('creact legge monthly_private'); end if;
  select count(*) into n from public.private_activity_log;
  if n <> 0 then perform tests.fail('creact legge la cronologia privata'); end if;

  -- non modifica gli importi personali
  update public.quote_private set amount_mine = 1 where quote_id = v_quote;
  get diagnostics n = row_count;
  if n <> 0 then perform tests.fail('creact modifica quote_private'); end if;

  begin
    insert into public.quote_private (quote_id, amount_mine) values (gen_random_uuid(), 5);
    perform tests.fail('creact inserisce in quote_private');
  exception when insufficient_privilege then null; end;

  -- non vede né modifica i ruoli
  begin
    perform 1 from public.app_users;
    perform tests.fail('creact legge app_users');
  exception when insufficient_privilege then null; end;
  begin
    update public.app_users set role = 'admin' where email = 'creact@example.com';
    perform tests.fail('creact modifica il proprio ruolo');
  exception when insufficient_privilege then null; end;
  begin
    insert into public.app_users values ('x@example.com', 'creact', 'X');
    perform tests.fail('creact aggiunge un account');
  exception when insufficient_privilege then null; end;

  -- non accede ai contatori né richiama funzioni interne
  begin
    perform public.next_code('PRV');
    perform tests.fail('creact chiama next_code');
  exception when insufficient_privilege then null; end;

  -- la cronologia condivisa non contiene importi personali
  select count(*) into n from public.activity_log
   where entity_type like '%private%' or 'amount_mine' = any(changed_fields);
  if n <> 0 then perform tests.fail('cronologia condivisa espone dati personali'); end if;

  -- eliminazione definitiva riservata all'admin
  delete from public.quotes where id = v_quote;
  get diagnostics n = row_count;
  if n <> 0 then perform tests.fail('creact elimina un preventivo'); end if;

  -- modifica i dati condivisi, compreso l'importo Creact
  update public.quotes set amount_creact = 1200 where id = v_quote;
  get diagnostics n = row_count;
  if n <> 1 then perform tests.fail('creact non modifica importo Creact'); end if;

  -- membri visibili
  select count(*) into n from public.list_members();
  if n <> 2 then perform tests.fail('list_members per creact'); end if;
end $$;

-- Conversione: rifiutata se non accettato, poi una sola volta
do $$
declare v_quote uuid := (select v from tests.ids where k='quote'); v_contract uuid; n int;
begin
  begin
    perform public.convert_quote_to_contract(v_quote);
    perform tests.fail('conversione di un preventivo non accettato');
  exception when sqlstate 'P0001' then null; end;

  update public.quotes set status = 'accettato' where id = v_quote;
  v_contract := public.convert_quote_to_contract(v_quote);
  insert into tests.ids values ('contract', v_contract);

  begin
    perform public.convert_quote_to_contract(v_quote);
    perform tests.fail('conversione duplicata');
  exception when unique_violation then null; end;

  select count(*) into n from public.contracts where quote_id = v_quote;
  if n <> 1 then perform tests.fail('contratti duplicati'); end if;

  -- inserimento diretto di un contratto collegato al preventivo: vietato
  begin
    insert into public.contracts (client_id, quote_id, title)
      values ((select v from tests.ids where k='client'), (select v from tests.ids where k='quote_null'), 'Bypass');
    perform tests.fail('contratto collegato creato senza conversione');
  exception when insufficient_privilege then null; end;

  -- il collegamento al preventivo non si può cambiare
  begin
    update public.contracts set quote_id = (select v from tests.ids where k='quote_null') where id = v_contract;
    perform tests.fail('quote_id modificato');
  exception when sqlstate 'P0001' then null; end;

  -- importi del contratto: concordato Creact = preventivato, finale vuoto
  -- con una parte mensile il contratto resta attivo
  perform 1 from public.contracts where id = v_contract and agreed_creact = 1200 and final_creact is null
    and status = 'attivo';
  if not found then perform tests.fail('importi Creact del contratto errati'); end if;

  -- voce mensile proposta creata come attiva
  perform 1 from public.monthly_items where contract_id = v_contract and status = 'attivo' and amount_creact = 50;
  if not found then perform tests.fail('voce mensile attiva mancante'); end if;

  -- creact non vede gli importi personali copiati
  select count(*) into n from public.contract_private;
  if n <> 0 then perform tests.fail('creact vede contract_private dopo conversione'); end if;

  -- creact non può segnare "saldato a me"
  update public.contract_private set paid_mine = true, paid_mine_on = current_date where contract_id = v_contract;
  get diagnostics n = row_count;
  if n <> 0 then perform tests.fail('creact modifica saldato'); end if;

  -- contratto manuale senza preventivo: ammesso
  insert into public.contracts (client_id, title) values ((select v from tests.ids where k='client'), 'Manuale');
  perform 1 from public.contracts where title = 'Manuale' and status = 'attivo';
  if not found then perform tests.fail('contratto manuale non attivo di default'); end if;

  -- preventivo una tantum (senza mensili): il contratto nasce chiuso, nessuna voce mensile
  declare v_q uuid; v_c uuid;
  begin
    insert into public.quotes (client_id, title, status, amount_creact)
      values ((select v from tests.ids where k='client'), 'Una tantum', 'accettato', 300) returning id into v_q;
    v_c := public.convert_quote_to_contract(v_q);
    perform 1 from public.contracts where id = v_c and status = 'chiuso' and agreed_creact = 300;
    if not found then perform tests.fail('contratto una tantum non chiuso'); end if;
    perform 1 from public.monthly_items where contract_id = v_c;
    if found then perform tests.fail('voce mensile creata per una tantum'); end if;
  end;
end $$;

-- Note: ognuno modifica solo le proprie
do $$
declare v_note uuid;
begin
  insert into public.notes (quote_id, body) values ((select v from tests.ids where k='quote'), 'Nota di Creact')
    returning id into v_note;
  insert into tests.ids values ('note_creact', v_note);
  update public.notes set body = 'Nota di Creact (corretta)' where id = v_note;
  perform 1 from public.notes where id = v_note and edited;
  if not found then perform tests.fail('indicatore modifica nota'); end if;
  -- l'autore è sempre l'utente corrente, anche se il client prova a falsificarlo
  insert into public.notes (quote_id, body, author_id)
    values ((select v from tests.ids where k='quote'), 'Finta', '00000000-0000-0000-0000-00000000000a')
    returning id into v_note;
  perform 1 from public.notes where id = v_note and author_id = '00000000-0000-0000-0000-00000000000c';
  if not found then perform tests.fail('nota con autore falsificato'); end if;
  delete from public.notes where id = v_note;
end $$;

-- Storage: carica solo su record esistenti
do $$
begin
  insert into storage.objects (bucket_id, name)
    values ('allegati', 'quote/' || (select v from tests.ids where k='quote') || '/creact.pdf');
  begin
    insert into storage.objects (bucket_id, name) values ('allegati', 'quote/' || gen_random_uuid() || '/x.pdf');
    perform tests.fail('upload su preventivo inesistente');
  exception when insufficient_privilege then null; end;
  begin
    insert into storage.objects (bucket_id, name) values ('allegati', 'altro/x.pdf');
    perform tests.fail('upload fuori dai percorsi ammessi');
  exception when insufficient_privilege then null; end;
end $$;

-- Duplicazione (anche da Creact): nuova bozza
do $$
declare v_dup uuid;
begin
  v_dup := public.duplicate_quote((select v from tests.ids where k='quote'));
  insert into tests.ids values ('dup', v_dup);
  perform 1 from public.quotes where id = v_dup and status = 'bozza' and amount_creact = 1200;
  if not found then perform tests.fail('duplicato errato'); end if;
  perform 1 from public.notes where quote_id = v_dup;
  if found then perform tests.fail('note duplicate'); end if;
end $$;
reset role;

-- =====================================================================
-- 3. Admin: verifica copie lato database e diritti su note/allegati
-- =====================================================================
select tests.act_as('00000000-0000-0000-0000-00000000000a') \gset
set role authenticated;
do $$
declare n int; v_contract uuid := (select v from tests.ids where k='contract');
begin
  perform 1 from public.contract_private where contract_id = v_contract and agreed_mine = 777.77 and final_mine is null
    and paid_mine = false and paid_mine_on is null;
  if not found then perform tests.fail('importo concordato personale non copiato'); end if;

  -- l'admin segna il saldo; una data senza "saldato" è rifiutata
  update public.contract_private set paid_mine = true, paid_mine_on = date '2026-12-09' where contract_id = v_contract;
  get diagnostics n = row_count;
  if n <> 1 then perform tests.fail('admin non riesce a segnare saldato'); end if;
  begin
    update public.contract_private set paid_mine = false where contract_id = v_contract;
    perform tests.fail('data saldo senza saldato accettata');
  exception when check_violation then null; end;
  update public.contract_private set paid_mine = false, paid_mine_on = null where contract_id = v_contract;

  perform 1 from public.monthly_private mp join public.monthly_items mi on mi.id = mp.item_id
   where mi.contract_id = v_contract and mp.monthly_mine = 33;
  if not found then perform tests.fail('importo mensile personale non copiato'); end if;

  -- il preventivo originale è intatto
  perform 1 from public.quote_private where quote_id = (select v from tests.ids where k='quote') and amount_mine = 777.77;
  if not found then perform tests.fail('importo preventivato personale alterato'); end if;

  perform 1 from public.quote_private where quote_id = (select v from tests.ids where k='dup') and amount_mine = 777.77;
  if not found then perform tests.fail('importo personale non copiato nel duplicato'); end if;

  -- l'admin non modifica la nota di Creact
  update public.notes set body = 'manomessa' where id = (select v from tests.ids where k='note_creact');
  get diagnostics n = row_count;
  if n <> 0 then perform tests.fail('admin modifica nota altrui'); end if;

  -- cronologia privata registrata (solo admin)
  select count(*) into n from public.private_activity_log;
  if n = 0 then perform tests.fail('cronologia privata vuota'); end if;

  -- controllo concorrenza: aggiornamento con versione obsoleta non ha effetto
  update public.clients set notes = 'v1' where id = (select v from tests.ids where k='client') and version = 1;
  update public.clients set notes = 'v-obsoleta' where id = (select v from tests.ids where k='client') and version = 1;
  get diagnostics n = row_count;
  if n <> 0 then perform tests.fail('sovrascrittura con versione obsoleta'); end if;

  -- l'admin può rimuovere l'allegato di Creact
  delete from storage.objects where name like 'quote/%/creact.pdf';
  get diagnostics n = row_count;
  if n <> 1 then perform tests.fail('admin non rimuove allegato'); end if;
  insert into storage.objects (bucket_id, name)
    values ('allegati', 'quote/' || (select v from tests.ids where k='quote') || '/admin.pdf');
end $$;
reset role;

-- Creact non rimuove l'allegato dell'admin
select tests.act_as('00000000-0000-0000-0000-00000000000c') \gset
set role authenticated;
do $$ declare n int; begin
  delete from storage.objects where name like 'quote/%/admin.pdf';
  get diagnostics n = row_count;
  if n <> 0 then perform tests.fail('creact rimuove allegato altrui'); end if;
end $$;
reset role;

-- =====================================================================
-- 4. Account Google estraneo: nessun accesso
-- =====================================================================
create function tests.assert_no_access() returns void language plpgsql as $$
declare n int; t text;
begin
  if public.my_role() is not null then perform tests.fail('estraneo ha un ruolo'); end if;
  foreach t in array array['clients','quotes','quote_private','contracts','contract_private',
                           'monthly_items','monthly_private','notes','attachments','activity_log',
                           'private_activity_log','admin_settings'] loop
    execute format('select count(*) from public.%I', t) into n;
    if n <> 0 then perform tests.fail('estraneo legge ' || t); end if;
  end loop;
  select count(*) into n from storage.objects;
  if n <> 0 then perform tests.fail('estraneo legge storage'); end if;
  select count(*) into n from public.list_members();
  if n <> 0 then perform tests.fail('estraneo legge i membri'); end if;

  begin
    insert into public.clients (name) values ('Intruso');
    perform tests.fail('estraneo inserisce clienti');
  exception when insufficient_privilege then null; end;

  update public.clients set name = 'Hack';
  get diagnostics n = row_count;
  if n <> 0 then perform tests.fail('estraneo modifica clienti'); end if;

  begin
    perform public.convert_quote_to_contract((select v from tests.ids where k='quote_null'));
    perform tests.fail('estraneo converte');
  exception when insufficient_privilege then null; end;
  begin
    perform public.duplicate_quote((select v from tests.ids where k='quote'));
    perform tests.fail('estraneo duplica');
  exception when insufficient_privilege then null; end;
  begin
    insert into storage.objects (bucket_id, name)
      values ('allegati', 'quote/' || (select v from tests.ids where k='quote') || '/intruso.pdf');
    perform tests.fail('estraneo carica allegati');
  exception when insufficient_privilege then null; end;
end $$;
grant execute on function tests.assert_no_access() to authenticated;

select tests.act_as('00000000-0000-0000-0000-00000000000e') \gset
set role authenticated;
select tests.assert_no_access() \gset
reset role;

-- Stessa email dell'admin ma provider diverso da Google
select tests.act_as('00000000-0000-0000-0000-0000000000ff') \gset
set role authenticated;
select tests.assert_no_access() \gset
reset role;

-- Ruolo anon: nessun privilegio
select set_config('request.jwt.claims', '', false) as reset_claims \gset
set role anon;
do $$ begin
  begin
    perform count(*) from public.clients;
    perform tests.fail('anon legge clienti');
  exception when insufficient_privilege then null; end;
end $$;
reset role;

-- =====================================================================
-- 5. Hook di registrazione
-- =====================================================================
set role supabase_auth_admin;
do $$ begin
  if public.hook_before_user_created('{"user":{"email":"Admin@Example.com"}}') <> '{}'::jsonb then
    perform tests.fail('hook rifiuta admin');
  end if;
  if public.hook_before_user_created('{"user":{"email":"estraneo@example.com"}}') -> 'error' is null then
    perform tests.fail('hook accetta estraneo');
  end if;
end $$;
reset role;

\echo 'Tutti i test database superati.'

-- ---------------------------------------------------------------------
-- Backup dall'app: solo admin o service_role
-- ---------------------------------------------------------------------
do $$
declare v jsonb; ok boolean;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', (select id from auth.users where email = 'creact@example.com'), 'role', 'authenticated')::text, false);
  begin
    set local role authenticated;
    perform public.admin_backup();
    ok := false;
  exception when insufficient_privilege then ok := true;
  end;
  reset role;
  if not ok then raise exception 'FAIL: Creact può scaricare il backup'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', (select id from auth.users where email = 'admin@example.com'), 'role', 'authenticated')::text, false);
  v := public.admin_backup();
  if not exists (select 1 from jsonb_array_elements(v -> 'tables') t where t ->> 'name' = 'quote_private') then
    raise exception 'FAIL: il backup non contiene gli importi riservati';
  end if;
  -- ordine di dipendenza: clients prima di quotes, quotes prima di contracts
  if (select min(i) from jsonb_array_elements(v -> 'tables') with ordinality e(t, i) where t ->> 'name' = 'clients')
     > (select min(i) from jsonb_array_elements(v -> 'tables') with ordinality e(t, i) where t ->> 'name' = 'quotes') then
    raise exception 'FAIL: ordine delle tabelle nel backup';
  end if;

  perform set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, false);
  v := public.admin_backup();
  if jsonb_array_length(v -> 'tables') < 10 then raise exception 'FAIL: backup service_role incompleto'; end if;
  perform set_config('request.jwt.claims', '', false);
  raise notice 'OK backup: solo admin e service_role';
end $$;

-- ---------------------------------------------------------------------
-- Eliminazione completa: solo admin, con dipendenze
-- ---------------------------------------------------------------------
reset role;
select tests.act_as('00000000-0000-0000-0000-00000000000a') \gset
set role authenticated;
do $$
declare c uuid; q uuid; q2 uuid; k uuid; k2 uuid; m uuid; paths text[]; n int;
begin
  insert into public.clients (name) values ('Cliente da eliminare') returning id into c;
  insert into public.quotes (client_id, title, status, proposed_monthly_creact) values (c, 'P1', 'accettato', 10) returning id into q;
  k := public.convert_quote_to_contract(q);
  insert into public.notes (contract_id, body) values (k, 'nota');
  insert into public.attachments (contract_id, storage_path, file_name, mime_type, size_bytes)
    values (k, 'contract/' || k || '/f.pdf', 'f.pdf', 'application/pdf', 10);
  select count(*) into n from public.monthly_items where contract_id = k;
  if n <> 1 then perform tests.fail('voce mensile di prova non creata'); end if;

  -- preventivo convertito, senza contratto: il contratto resta scollegato
  perform public.admin_delete('quote', q, false);
  select quote_id into q2 from public.contracts where id = k;
  if q2 is not null then perform tests.fail('contratto non scollegato dal preventivo eliminato'); end if;
  -- lo scollegamento resta vietato per tutti gli altri aggiornamenti
  begin
    update public.contracts set quote_id = gen_random_uuid() where id = k;
    perform tests.fail('collegamento al preventivo modificabile');
  exception when others then null; end;

  -- contratto con voce mensile, nota e allegato: tutto eliminato, percorsi restituiti
  paths := public.admin_delete('contract', k);
  if paths <> array['contract/' || k || '/f.pdf'] then perform tests.fail('percorsi allegati non restituiti'); end if;
  select count(*) into n from public.monthly_items where contract_id = k;
  if n <> 0 then perform tests.fail('voci mensili non eliminate'); end if;
  select count(*) into n from public.notes where contract_id = k;
  if n <> 0 then perform tests.fail('note non eliminate'); end if;

  -- preventivo convertito con il suo contratto
  insert into public.quotes (client_id, title, status) values (c, 'P2', 'accettato') returning id into q;
  k2 := public.convert_quote_to_contract(q);
  perform public.admin_delete('quote', q, true);
  select count(*) into n from public.contracts where id = k2;
  if n <> 0 then perform tests.fail('contratto collegato non eliminato'); end if;

  -- cliente con preventivo, contratto e voce mensile
  insert into public.quotes (client_id, title, status, proposed_monthly_creact) values (c, 'P3', 'accettato', 5) returning id into q;
  perform public.convert_quote_to_contract(q);
  perform public.admin_delete('client', c);
  select count(*) into n from public.clients where id = c;
  if n <> 0 then perform tests.fail('cliente non eliminato'); end if;
end $$;
reset role;

-- Creact non può usare l'eliminazione completa
select tests.act_as('00000000-0000-0000-0000-00000000000c') \gset
set role authenticated;
do $$
declare c uuid;
begin
  select id into c from public.clients limit 1;
  begin
    perform public.admin_delete('client', c);
    perform tests.fail('creact usa admin_delete');
  exception when insufficient_privilege then null; end;
end $$;
reset role;

-- ---------------------------------------------------------------------
-- Rate mensili saldate: solo admin
-- ---------------------------------------------------------------------
select tests.act_as('00000000-0000-0000-0000-00000000000a') \gset
set role authenticated;
do $$
declare m uuid; n int;
begin
  select id into m from public.monthly_items limit 1;
  if m is null then perform tests.fail('nessuna voce mensile per il test delle rate'); end if;
  insert into public.monthly_payments (item_id, due_date, paid_on, amount_mine) values (m, '2026-01-15', '2026-01-20', 30);
  select count(*) into n from public.monthly_payments;
  if n <> 1 then perform tests.fail('admin non registra la rata saldata'); end if;
end $$;
reset role;
select tests.act_as('00000000-0000-0000-0000-00000000000c') \gset
set role authenticated;
do $$
declare m uuid; n int;
begin
  select count(*) into n from public.monthly_payments;
  if n <> 0 then perform tests.fail('creact legge le rate saldate'); end if;
  select id into m from public.monthly_items limit 1;
  begin
    insert into public.monthly_payments (item_id, due_date, paid_on) values (m, '2026-02-15', '2026-02-20');
    perform tests.fail('creact registra una rata');
  exception when insufficient_privilege then null; end;
  update public.monthly_payments set paid_on = '2026-03-01';
  get diagnostics n = row_count;
  if n <> 0 then perform tests.fail('creact modifica una rata'); end if;
  delete from public.monthly_payments;
  get diagnostics n = row_count;
  if n <> 0 then perform tests.fail('creact elimina una rata'); end if;
end $$;
reset role;
-- l'estraneo non vede nulla
select tests.act_as('00000000-0000-0000-0000-00000000000e') \gset
set role authenticated;
do $$ declare n int; begin
  select count(*) into n from public.monthly_payments;
  if n <> 0 then perform tests.fail('estraneo legge le rate'); end if;
end $$;
reset role;

-- =====================================================================
-- Collaboratori: ognuno vede solo i propri record, "solo mio" solo admin
-- =====================================================================
insert into public.partners (id, name) values ('00000000-0000-0000-0000-0000000000b0', 'Beta');
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data) values
  ('00000000-0000-0000-0000-00000000000b', 'beta@example.com', now(), '{"provider":"google"}');
insert into public.app_users (email, role, display_name, partner_id) values
  ('beta@example.com', 'creact', 'Beta', '00000000-0000-0000-0000-0000000000b0');

select tests.act_as('00000000-0000-0000-0000-00000000000a') \gset
set role authenticated;
do $$
declare c_mine uuid; q_mine uuid; c_beta uuid; q_beta uuid; k_beta uuid; q_def uuid;
begin
  insert into public.clients (name, partner_id) values ('Solo mio', null) returning id into c_mine;
  insert into public.quotes (client_id, title, status, partner_id) values (c_mine, 'Privato', 'accettato', null)
    returning id into q_mine;
  insert into public.notes (quote_id, body) values (q_mine, 'nota privata');
  insert into public.clients (name, partner_id) values ('Cliente Beta', '00000000-0000-0000-0000-0000000000b0')
    returning id into c_beta;
  insert into public.quotes (client_id, title, partner_id) values (c_beta, 'Lavoro Beta', '00000000-0000-0000-0000-0000000000b0')
    returning id into q_beta;
  insert into public.contracts (client_id, title, partner_id) values (c_beta, 'Contratto Beta', '00000000-0000-0000-0000-0000000000b0')
    returning id into k_beta;
  insert into public.monthly_items (contract_id, description, start_date, renewal_day) values (k_beta, 'Canone Beta', '2026-01-01', 1);
  insert into public.notes (contract_id, body) values (k_beta, 'nota beta');
  -- senza indicarlo il collaboratore è quello predefinito
  insert into public.quotes (client_id, title) values ((select v from tests.ids where k='client'), 'Predefinito') returning id into q_def;
  if (select partner_id from public.quotes where id = q_def) is distinct from public.default_partner_id() then
    perform tests.fail('collaboratore predefinito non applicato');
  end if;
  insert into tests.ids values ('c_mine', c_mine), ('q_mine', q_mine), ('c_beta', c_beta), ('q_beta', q_beta), ('k_beta', k_beta);
  -- gestione utenti
  perform public.admin_save_user('Nuovo@Example.com', 'Nuovo', '00000000-0000-0000-0000-0000000000b0');
  if not exists (select 1 from public.admin_list_users() where email = 'nuovo@example.com' and role = 'creact') then
    perform tests.fail('admin non aggiunge utente');
  end if;
  perform public.admin_remove_user('nuovo@example.com');
  begin
    perform public.admin_save_user('admin@example.com', 'X', '00000000-0000-0000-0000-0000000000b0');
    perform tests.fail('admin cambia il proprio ruolo');
  exception when insufficient_privilege then null; end;
  begin
    perform public.admin_remove_user('admin@example.com');
    perform tests.fail('admin rimosso');
  exception when insufficient_privilege then null; end;
  if public.admin_save_partner(null, 'Gamma') is null then perform tests.fail('collaboratore non creato'); end if;
  insert into public.attachments (quote_id, storage_path, file_name, mime_type, size_bytes)
    values ((select v from tests.ids where k='quote'), 'quote/' || (select v from tests.ids where k='quote') || '/doc.pdf', 'doc.pdf', 'application/pdf', 10);
end $$;
reset role;

-- Creact non vede "solo mio" né i record di Beta
select tests.act_as('00000000-0000-0000-0000-00000000000c') \gset
set role authenticated;
do $$
declare n int; nv uuid;
begin
  if exists (select 1 from public.clients where id in ((select v from tests.ids where k='c_mine'), (select v from tests.ids where k='c_beta')))
    then perform tests.fail('creact vede clienti altrui'); end if;
  if exists (select 1 from public.quotes where partner_id is distinct from public.default_partner_id())
    then perform tests.fail('creact vede preventivi altrui'); end if;
  if exists (select 1 from public.contracts where partner_id is distinct from public.default_partner_id())
    then perform tests.fail('creact vede contratti altrui'); end if;
  if exists (select 1 from public.monthly_items where description = 'Canone Beta') then perform tests.fail('creact vede mensili altrui'); end if;
  if exists (select 1 from public.notes where body in ('nota privata', 'nota beta')) then perform tests.fail('creact vede note altrui'); end if;
  if exists (select 1 from public.activity_log where entity_id = (select v from tests.ids where k='q_mine'))
    then perform tests.fail('creact vede cronologia altrui'); end if;
  if exists (select 1 from public.partners where name <> 'Creact') then perform tests.fail('creact vede altri collaboratori'); end if;
  if exists (select 1 from public.list_members() where display_name = 'Beta') then perform tests.fail('creact vede utenti di Beta'); end if;
  if exists (select 1 from public.admin_list_users()) then perform tests.fail('creact legge elenco utenti'); end if;
  if public.storage_parent_visible('quote/' || (select v from tests.ids where k='q_mine') || '/x.pdf')
    then perform tests.fail('creact vede allegati privati'); end if;
  -- non usa né collega record altrui
  begin
    perform public.convert_quote_to_contract((select v from tests.ids where k='q_mine'));
    perform tests.fail('creact converte preventivo privato');
  exception when no_data_found then null; end;
  begin
    perform public.duplicate_quote((select v from tests.ids where k='q_mine'));
    perform tests.fail('creact duplica preventivo privato');
  exception when no_data_found then null; end;
  begin
    insert into public.quotes (client_id, title) values ((select v from tests.ids where k='c_mine'), 'furbo');
    perform tests.fail('creact usa cliente privato');
  exception when insufficient_privilege then null; end;
  begin
    insert into public.monthly_items (contract_id, description, start_date, renewal_day)
      values ((select v from tests.ids where k='k_beta'), 'furbo', '2026-01-01', 1);
    perform tests.fail('creact aggiunge mensile a contratto altrui');
  exception when insufficient_privilege then null; end;
  begin
    insert into public.notes (quote_id, body) values ((select v from tests.ids where k='q_mine'), 'furbo');
    perform tests.fail('creact aggiunge nota a preventivo privato');
  exception when insufficient_privilege then null; end;
  update public.quotes set title = 'x' where id = (select v from tests.ids where k='q_mine');
  get diagnostics n = row_count;
  if n <> 0 then perform tests.fail('creact modifica preventivo privato'); end if;
  -- il collaboratore non si sceglie e non si cambia
  insert into public.clients (name, partner_id) values ('Nuovo di Creact', null) returning id into nv;
  if (select partner_id from public.clients where id = nv) is distinct from public.default_partner_id() then
    perform tests.fail('creact crea record fuori dal proprio collaboratore');
  end if;
  update public.clients set partner_id = null where id = nv;
  if (select partner_id from public.clients where id = nv) is null then perform tests.fail('creact rende privato un record'); end if;
  begin
    perform public.admin_save_user('x@example.com', 'X', public.default_partner_id());
    perform tests.fail('creact aggiunge utenti');
  exception when insufficient_privilege then null; end;
  begin
    perform public.admin_save_partner(null, 'Furbo');
    perform tests.fail('creact crea collaboratori');
  exception when insufficient_privilege then null; end;
end $$;
reset role;

-- Beta vede solo i suoi record
select tests.act_as('00000000-0000-0000-0000-00000000000b') \gset
set role authenticated;
do $$
begin
  if exists (select 1 from public.quotes where partner_id is distinct from '00000000-0000-0000-0000-0000000000b0')
    then perform tests.fail('beta vede preventivi altrui'); end if;
  if not exists (select 1 from public.quotes where id = (select v from tests.ids where k='q_beta')) then perform tests.fail('beta non vede il suo preventivo'); end if;
  if not exists (select 1 from public.monthly_items where description = 'Canone Beta') then perform tests.fail('beta non vede la sua voce'); end if;
  if not exists (select 1 from public.notes where body = 'nota beta') then perform tests.fail('beta non vede la sua nota'); end if;
  if (select count(*) from public.clients) <> 1 then perform tests.fail('beta vede clienti altrui'); end if;
  if exists (select 1 from public.quote_private) or exists (select 1 from public.contract_private)
     or exists (select 1 from public.monthly_private) then perform tests.fail('beta legge importi personali'); end if;
  -- niente di Creact: contratti, voci mensili, note, allegati, cronologia, collaboratori, utenti
  if exists (select 1 from public.contracts where partner_id is distinct from '00000000-0000-0000-0000-0000000000b0')
    then perform tests.fail('beta vede contratti di Creact'); end if;
  if exists (select 1 from public.monthly_items m where m.description <> 'Canone Beta') then perform tests.fail('beta vede mensili di Creact'); end if;
  if exists (select 1 from public.notes where body <> 'nota beta') then perform tests.fail('beta vede note di Creact'); end if;
  if exists (select 1 from public.attachments) then perform tests.fail('beta vede allegati di Creact'); end if;
  if exists (select 1 from public.activity_log a where not (a.entity_id in (
       (select v from tests.ids where k='c_beta'), (select v from tests.ids where k='q_beta'), (select v from tests.ids where k='k_beta'))
       or a.entity_type = 'monthly_items'))
    then perform tests.fail('beta vede cronologia di Creact'); end if;
  if exists (select 1 from public.partners where name <> 'Beta') then perform tests.fail('beta vede il nome di Creact'); end if;
  if exists (select 1 from public.list_members() where role <> 'admin' and display_name <> 'Beta') then perform tests.fail('beta vede utenti di Creact'); end if;
  if public.storage_parent_visible('quote/' || (select v from tests.ids where k='quote') || '/x.pdf')
    then perform tests.fail('beta vede file di Creact'); end if;
  if exists (select 1 from public.admin_list_users()) then perform tests.fail('beta legge elenco utenti'); end if;
  begin
    perform public.convert_quote_to_contract((select v from tests.ids where k='quote'));
    perform tests.fail('beta converte preventivo di Creact');
  exception when no_data_found then null; end;
  begin
    insert into public.quotes (client_id, title) values ((select v from tests.ids where k='client'), 'furbo');
    perform tests.fail('beta usa cliente di Creact');
  exception when insufficient_privilege then null; end;
  -- ciò che crea Beta resta di Beta
  insert into public.clients (name) values ('Cliente nuovo Beta');
  if (select partner_id from public.clients where name = 'Cliente nuovo Beta') <> '00000000-0000-0000-0000-0000000000b0'
    then perform tests.fail('record di beta finito sotto Creact'); end if;
end $$;
reset role;
-- e Creact non vede ciò che Beta ha creato
select tests.act_as('00000000-0000-0000-0000-00000000000c') \gset
set role authenticated;
do $$ begin
  if exists (select 1 from public.clients where name in ('Cliente nuovo Beta', 'Cliente Beta')) then perform tests.fail('creact vede clienti di beta'); end if;
  if exists (select 1 from public.monthly_items where description = 'Canone Beta') then perform tests.fail('creact vede mensili di beta'); end if;
end $$;
reset role;

-- =====================================================================
-- Più collaboratori sullo stesso record ("tutto in comune")
-- =====================================================================
select tests.act_as('00000000-0000-0000-0000-00000000000a') \gset
set role authenticated;
do $$ begin
  perform public.admin_set_extra_partners('contract', (select v from tests.ids where k='k_beta'), array[public.default_partner_id()]);
  if (select count(*) from public.contract_partners) <> 1 then perform tests.fail('collaboratore aggiuntivo non salvato'); end if;
end $$;
reset role;
select tests.act_as('00000000-0000-0000-0000-00000000000c') \gset
set role authenticated;
do $$ declare n int; begin
  if not exists (select 1 from public.contracts where id = (select v from tests.ids where k='k_beta')) then perform tests.fail('creact non vede contratto condiviso'); end if;
  if not exists (select 1 from public.monthly_items where description = 'Canone Beta') then perform tests.fail('creact non vede mensile condiviso'); end if;
  if not exists (select 1 from public.notes where body = 'nota beta') then perform tests.fail('creact non vede nota condivisa'); end if;
  if not exists (select 1 from public.clients where id = (select v from tests.ids where k='c_beta')) then perform tests.fail('creact non vede cliente del contratto condiviso'); end if;
  if exists (select 1 from public.quotes where id = (select v from tests.ids where k='q_beta')) then perform tests.fail('creact vede preventivo non condiviso'); end if;
  if exists (select 1 from public.contract_partners) then perform tests.fail('creact legge i collegamenti'); end if;
  update public.contracts set title = 'Contratto Beta condiviso', partner_id = null where id = (select v from tests.ids where k='k_beta');
  get diagnostics n = row_count;
  if n <> 1 then perform tests.fail('creact non modifica contratto condiviso'); end if;
  if (select partner_id from public.contracts where id = (select v from tests.ids where k='k_beta')) is distinct from '00000000-0000-0000-0000-0000000000b0'
    then perform tests.fail('creact cambia il collaboratore principale'); end if;
  begin
    perform public.admin_set_extra_partners('contract', (select v from tests.ids where k='k_beta'), '{}');
    perform tests.fail('creact cambia i collaboratori');
  exception when insufficient_privilege then null; end;
end $$;
reset role;
select tests.act_as('00000000-0000-0000-0000-00000000000a') \gset
set role authenticated;
do $$ begin
  perform public.admin_set_extra_partners('contract', (select v from tests.ids where k='k_beta'), '{}');
end $$;
reset role;
select tests.act_as('00000000-0000-0000-0000-00000000000c') \gset
set role authenticated;
do $$ begin
  if exists (select 1 from public.contracts where id = (select v from tests.ids where k='k_beta')) then perform tests.fail('creact vede ancora contratto non più condiviso'); end if;
end $$;
reset role;

-- =====================================================================
-- Totale chiesto al cliente: in comune, copiato nella conversione
-- =====================================================================
select tests.act_as('00000000-0000-0000-0000-00000000000a') \gset
set role authenticated;
do $$
declare v_q uuid; v_k uuid;
begin
  insert into public.quotes (client_id, title, status, amount_creact, amount_client, proposed_monthly_creact, proposed_monthly_client)
    values ((select v from tests.ids where k='client'), 'Con totale', 'accettato', 600, 1000, 30, 50) returning id into v_q;
  v_k := public.convert_quote_to_contract(v_q);
  if (select agreed_client from public.contracts where id = v_k) is distinct from 1000 then
    perform tests.fail('totale cliente non copiato nel contratto');
  end if;
  if (select monthly_client from public.monthly_items where contract_id = v_k) is distinct from 50 then
    perform tests.fail('totale mensile cliente non copiato');
  end if;
  insert into tests.ids values ('q_tot', v_q);
end $$;
reset role;
select tests.act_as('00000000-0000-0000-0000-00000000000c') \gset
set role authenticated;
do $$ begin
  if (select amount_client from public.quotes where id = (select v from tests.ids where k='q_tot')) is distinct from 1000 then
    perform tests.fail('creact non vede il totale cliente');
  end if;
end $$;
reset role;
