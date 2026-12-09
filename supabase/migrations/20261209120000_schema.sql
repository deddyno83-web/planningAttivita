-- =====================================================================
-- Gestionale collaborazione Creact — schema, sicurezza e funzioni
-- =====================================================================
-- Principi:
--  * Tutti i dati condivisi sono leggibili/scrivibili SOLO dagli account
--    elencati in public.app_users (admin e creact). Qualsiasi altro account
--    Google autenticato non vede né modifica nulla (RLS).
--  * Gli importi personali dell'amministratore stanno in tabelle separate
--    (*_private) accessibili solo all'admin: il browser di Creact non li
--    scarica mai, nemmeno chiamando direttamente l'API.
--  * I ruoli si gestiscono solo da SQL Editor (nessuna policy di scrittura).
--  * Ogni record condiviso ha una colonna "version" per rilevare modifiche
--    concorrenti (optimistic locking).
-- =====================================================================

-- ---------------------------------------------------------------------
-- Tipi enumerati
-- ---------------------------------------------------------------------
create type public.app_role as enum ('admin', 'creact');
create type public.quote_status as enum ('bozza', 'inviato', 'accettato', 'rifiutato', 'archiviato');
create type public.contract_status as enum ('da_avviare', 'in_corso', 'sospeso', 'completato', 'annullato');
create type public.monthly_status as enum ('pianificato', 'attivo', 'sospeso', 'cessato');

-- ---------------------------------------------------------------------
-- Account autorizzati
-- ---------------------------------------------------------------------
create table public.app_users (
  email        text primary key check (email = lower(btrim(email)) and email like '%@%'),
  role         public.app_role not null,
  display_name text not null check (btrim(display_name) <> ''),
  created_at   timestamptz not null default now()
);
-- Un solo amministratore.
create unique index app_users_single_admin on public.app_users (role) where role = 'admin';

alter table public.app_users enable row level security;
-- Nessuna policy per anon/authenticated: la tabella è invisibile dall'API.
revoke all on public.app_users from anon, authenticated;

-- Ruolo dell'utente corrente. Si basa su auth.users (non sui claim del token
-- modificabili dall'utente) e richiede:
--   - email confermata;
--   - provider principale Google.
create or replace function public.current_app_role()
returns public.app_role
language sql
stable
security definer
set search_path = ''
as $$
  select au.role
  from public.app_users au
  join auth.users u on lower(u.email) = au.email
  where u.id = auth.uid()
    and u.email_confirmed_at is not null
    and coalesce(u.raw_app_meta_data ->> 'provider', '') = 'google'
  limit 1
$$;

create or replace function public.is_authorized()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.current_app_role() is not null
$$;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(public.current_app_role() = 'admin', false)
$$;

revoke all on function public.current_app_role() from public, anon;
revoke all on function public.is_authorized() from public, anon;
revoke all on function public.is_admin() from public, anon;
grant execute on function public.current_app_role() to authenticated;
grant execute on function public.is_authorized() to authenticated;
grant execute on function public.is_admin() to authenticated;

-- Ruolo dell'utente corrente per l'interfaccia (null = non autorizzato).
create or replace function public.my_role()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select public.current_app_role()::text
$$;
revoke all on function public.my_role() from public, anon;
grant execute on function public.my_role() to authenticated;

-- Elenco dei membri (per mostrare gli autori). Solo per utenti autorizzati.
create or replace function public.list_members()
returns table (user_id uuid, display_name text, role text)
language sql
stable
security definer
set search_path = ''
as $$
  select u.id, au.display_name, au.role::text
  from public.app_users au
  join auth.users u on lower(u.email) = au.email
  where public.is_authorized()
    and u.email_confirmed_at is not null
    and coalesce(u.raw_app_meta_data ->> 'provider', '') = 'google'
$$;
revoke all on function public.list_members() from public, anon;
grant execute on function public.list_members() to authenticated;

-- ---------------------------------------------------------------------
-- Contatori per i codici leggibili (PRV-2026-0001, CTR-2026-0001)
-- ---------------------------------------------------------------------
create table public.code_counters (
  prefix text not null,
  year   int  not null,
  last   int  not null default 0,
  primary key (prefix, year)
);
alter table public.code_counters enable row level security;
revoke all on public.code_counters from anon, authenticated;

create or replace function public.next_code(p_prefix text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_year int := extract(year from (now() at time zone 'Europe/Rome'))::int;
  v_n int;
begin
  insert into public.code_counters as c (prefix, year, last)
  values (p_prefix, v_year, 1)
  on conflict (prefix, year) do update set last = c.last + 1
  returning last into v_n;
  return p_prefix || '-' || v_year || '-' || lpad(v_n::text, 4, '0');
end;
$$;
revoke all on function public.next_code(text) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- Modalità ripristino (backup): i trigger non riscrivono codici, autori,
-- versioni e cronologia. Attivabile solo da una connessione diretta al
-- database senza utente applicativo (es. pg_restore con
-- PGOPTIONS='-c app.restore=on'); le richieste API hanno sempre auth.uid().
-- ---------------------------------------------------------------------
create or replace function public.is_restoring()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(current_setting('app.restore', true), '') = 'on' and auth.uid() is null
$$;

-- ---------------------------------------------------------------------
-- Trigger comuni
-- ---------------------------------------------------------------------
-- Imposta autore/data creazione, aggiorna autore/data ultima modifica e
-- incrementa la versione. Impedisce di alterare i campi di sistema.
create or replace function public.tg_audit_columns()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if public.is_restoring() then
    return coalesce(new, old);
  end if;
  if tg_op = 'INSERT' then
    new.created_at := now();
    new.created_by := auth.uid();
    new.updated_at := now();
    new.updated_by := auth.uid();
    new.version := 1;
  else
    new.created_at := old.created_at;
    new.created_by := old.created_by;
    new.updated_at := now();
    new.updated_by := auth.uid();
    new.version := old.version + 1;
  end if;
  return new;
end;
$$;

-- Cronologia operativa (solo tabelle condivise: nessun importo personale).
create table public.activity_log (
  id             bigint generated always as identity primary key,
  entity_type    text not null,
  entity_id      uuid not null,
  action         text not null,
  changed_fields text[] not null default '{}',
  actor_id       uuid,
  created_at     timestamptz not null default now()
);
create index activity_log_entity_idx on public.activity_log (entity_type, entity_id, created_at desc);
alter table public.activity_log enable row level security;
revoke all on public.activity_log from anon, authenticated;
grant select on public.activity_log to authenticated;
create policy activity_select on public.activity_log
  for select to authenticated using ((select public.is_authorized()));

create or replace function public.tg_activity_log()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_fields text[] := '{}';
  v_key text;
  v_new jsonb;
  v_old jsonb;
begin
  if public.is_restoring() then
    return coalesce(new, old);
  end if;
  if tg_op = 'INSERT' then
    insert into public.activity_log (entity_type, entity_id, action, actor_id)
    values (tg_table_name, new.id, 'creato', auth.uid());
    return new;
  elsif tg_op = 'DELETE' then
    insert into public.activity_log (entity_type, entity_id, action, actor_id)
    values (tg_table_name, old.id, 'eliminato', auth.uid());
    return old;
  else
    v_new := to_jsonb(new);
    v_old := to_jsonb(old);
    for v_key in select jsonb_object_keys(v_new) loop
      if v_key not in ('version', 'updated_at', 'updated_by', 'created_at', 'created_by')
         and (v_new -> v_key) is distinct from (v_old -> v_key) then
        v_fields := v_fields || v_key;
      end if;
    end loop;
    if array_length(v_fields, 1) is not null then
      insert into public.activity_log (entity_type, entity_id, action, changed_fields, actor_id)
      values (tg_table_name, new.id, 'modificato', v_fields, auth.uid());
    end if;
    return new;
  end if;
end;
$$;
revoke all on function public.tg_activity_log() from public, anon, authenticated;

-- Cronologia degli importi personali: visibile solo all'admin.
create table public.private_activity_log (
  id          bigint generated always as identity primary key,
  entity_type text not null,
  entity_id   uuid not null,
  old_values  jsonb,
  new_values  jsonb,
  actor_id    uuid,
  created_at  timestamptz not null default now()
);
alter table public.private_activity_log enable row level security;
revoke all on public.private_activity_log from anon, authenticated;
grant select on public.private_activity_log to authenticated;
create policy private_activity_select on public.private_activity_log
  for select to authenticated using ((select public.is_admin()));

create or replace function public.tg_private_activity_log()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old jsonb := to_jsonb(old) - 'version' - 'updated_at' - 'updated_by';
  v_new jsonb := to_jsonb(new) - 'version' - 'updated_at' - 'updated_by';
begin
  if public.is_restoring() then
    return coalesce(new, old);
  end if;
  if v_old is distinct from v_new then
    insert into public.private_activity_log (entity_type, entity_id, old_values, new_values, actor_id)
    values (tg_table_name, (v_new ->> tg_argv[0])::uuid, v_old, v_new, auth.uid());
  end if;
  return new;
end;
$$;
revoke all on function public.tg_private_activity_log() from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- Clienti
-- ---------------------------------------------------------------------
create table public.clients (
  id           uuid primary key default gen_random_uuid(),
  name         text not null check (btrim(name) <> '' and length(name) <= 200),
  contact_name text check (length(contact_name) <= 200),
  email        text check (length(email) <= 200),
  phone        text check (length(phone) <= 50),
  notes        text check (length(notes) <= 5000),
  version      int not null default 1,
  created_at   timestamptz not null default now(),
  created_by   uuid,
  updated_at   timestamptz not null default now(),
  updated_by   uuid
);

-- ---------------------------------------------------------------------
-- Preventivi (dati condivisi) + importi personali separati
-- ---------------------------------------------------------------------
create table public.quotes (
  id                      uuid primary key default gen_random_uuid(),
  code                    text not null unique,
  client_id               uuid not null references public.clients (id) on delete restrict,
  title                   text not null check (btrim(title) <> '' and length(title) <= 200),
  description             text check (length(description) <= 10000),
  proposal                text check (length(proposal) <= 10000),
  status                  public.quote_status not null default 'bozza',
  amount_creact           numeric(12, 2) check (amount_creact >= 0),
  monthly_terms           text check (length(monthly_terms) <= 5000),
  proposed_monthly_creact numeric(12, 2) check (proposed_monthly_creact >= 0),
  version                 int not null default 1,
  created_at              timestamptz not null default now(),
  created_by              uuid,
  updated_at              timestamptz not null default now(),
  updated_by              uuid
);
create index quotes_client_idx on public.quotes (client_id);

create table public.quote_private (
  quote_id              uuid primary key references public.quotes (id) on delete cascade,
  amount_mine           numeric(12, 2) check (amount_mine >= 0),
  proposed_monthly_mine numeric(12, 2) check (proposed_monthly_mine >= 0),
  version               int not null default 1,
  updated_at            timestamptz not null default now(),
  updated_by            uuid
);

-- ---------------------------------------------------------------------
-- Contratti / sviluppi + importi personali separati
-- ---------------------------------------------------------------------
create table public.contracts (
  id            uuid primary key default gen_random_uuid(),
  code          text not null unique,
  client_id     uuid not null references public.clients (id) on delete restrict,
  -- unique: un preventivo può generare al massimo un contratto.
  quote_id      uuid unique references public.quotes (id) on delete restrict,
  title         text not null check (btrim(title) <> '' and length(title) <= 200),
  description   text check (length(description) <= 10000),
  terms         text check (length(terms) <= 10000),
  accepted_on   date,
  start_date    date,
  end_date      date,
  status        public.contract_status not null default 'da_avviare',
  agreed_creact numeric(12, 2) check (agreed_creact >= 0),
  final_creact  numeric(12, 2) check (final_creact >= 0),
  version       int not null default 1,
  created_at    timestamptz not null default now(),
  created_by    uuid,
  updated_at    timestamptz not null default now(),
  updated_by    uuid,
  constraint contracts_dates_chk check (end_date is null or start_date is null or end_date >= start_date)
);
create index contracts_client_idx on public.contracts (client_id);

create table public.contract_private (
  contract_id uuid primary key references public.contracts (id) on delete cascade,
  agreed_mine numeric(12, 2) check (agreed_mine >= 0),
  final_mine  numeric(12, 2) check (final_mine >= 0),
  version     int not null default 1,
  updated_at  timestamptz not null default now(),
  updated_by  uuid
);

-- ---------------------------------------------------------------------
-- Voci mensili + importi personali separati
-- ---------------------------------------------------------------------
create table public.monthly_items (
  id            uuid primary key default gen_random_uuid(),
  contract_id   uuid not null references public.contracts (id) on delete restrict,
  description   text not null check (btrim(description) <> '' and length(description) <= 500),
  start_date    date not null,
  renewal_day   smallint not null check (renewal_day between 1 and 31),
  end_date      date,
  amount_creact numeric(12, 2) check (amount_creact >= 0),
  status        public.monthly_status not null default 'pianificato',
  notes         text check (length(notes) <= 5000),
  version       int not null default 1,
  created_at    timestamptz not null default now(),
  created_by    uuid,
  updated_at    timestamptz not null default now(),
  updated_by    uuid,
  constraint monthly_dates_chk check (end_date is null or end_date >= start_date)
);
create index monthly_contract_idx on public.monthly_items (contract_id);

create table public.monthly_private (
  item_id      uuid primary key references public.monthly_items (id) on delete cascade,
  monthly_mine numeric(12, 2) check (monthly_mine >= 0),
  version      int not null default 1,
  updated_at   timestamptz not null default now(),
  updated_by   uuid
);

-- ---------------------------------------------------------------------
-- Note e allegati (collegati a preventivo O contratto)
-- ---------------------------------------------------------------------
create table public.notes (
  id          uuid primary key default gen_random_uuid(),
  quote_id    uuid references public.quotes (id) on delete cascade,
  contract_id uuid references public.contracts (id) on delete cascade,
  author_id   uuid not null default auth.uid(),
  body        text not null check (btrim(body) <> '' and length(body) <= 10000),
  edited      boolean not null default false,
  version     int not null default 1,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint notes_one_parent check (num_nonnulls(quote_id, contract_id) = 1)
);
create index notes_quote_idx on public.notes (quote_id);
create index notes_contract_idx on public.notes (contract_id);

create table public.attachments (
  id           uuid primary key default gen_random_uuid(),
  quote_id     uuid references public.quotes (id) on delete cascade,
  contract_id  uuid references public.contracts (id) on delete cascade,
  storage_path text not null unique,
  file_name    text not null check (length(file_name) <= 255),
  mime_type    text not null,
  size_bytes   bigint not null check (size_bytes > 0 and size_bytes <= 10485760),
  uploaded_by  uuid not null default auth.uid(),
  created_at   timestamptz not null default now(),
  constraint attachments_one_parent check (num_nonnulls(quote_id, contract_id) = 1),
  -- il percorso deve corrispondere al record padre
  constraint attachments_path_chk check (
    (quote_id is not null and storage_path like 'quote/' || quote_id::text || '/%')
    or (contract_id is not null and storage_path like 'contract/' || contract_id::text || '/%')
  )
);
create index attachments_quote_idx on public.attachments (quote_id);
create index attachments_contract_idx on public.attachments (contract_id);

-- ---------------------------------------------------------------------
-- Trigger specifici
-- ---------------------------------------------------------------------
create or replace function public.tg_quote_before()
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
    new.code := public.next_code('PRV');
  else
    new.code := old.code;
  end if;
  return new;
end;
$$;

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
    -- il collegamento al preventivo di origine non si modifica
    if new.quote_id is distinct from old.quote_id then
      raise exception 'Il preventivo di origine non può essere modificato.' using errcode = 'P0001';
    end if;
  end if;
  return new;
end;
$$;

-- Crea la riga privata vuota insieme al record condiviso (così l'admin può
-- sempre aggiornarla, chiunque abbia creato il record).
create or replace function public.tg_create_private_row()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if public.is_restoring() then
    return coalesce(new, old);
  end if;
  if tg_table_name = 'quotes' then
    insert into public.quote_private (quote_id, updated_by) values (new.id, auth.uid()) on conflict do nothing;
  elsif tg_table_name = 'contracts' then
    insert into public.contract_private (contract_id, updated_by) values (new.id, auth.uid()) on conflict do nothing;
  elsif tg_table_name = 'monthly_items' then
    insert into public.monthly_private (item_id, updated_by) values (new.id, auth.uid()) on conflict do nothing;
  end if;
  return new;
end;
$$;

create or replace function public.tg_private_columns()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if public.is_restoring() then
    return coalesce(new, old);
  end if;
  if tg_op = 'UPDATE' then
    new.version := old.version + 1;
  else
    new.version := 1;
  end if;
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end;
$$;

create or replace function public.tg_note_before()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if public.is_restoring() then
    return coalesce(new, old);
  end if;
  if tg_op = 'INSERT' then
    new.author_id := auth.uid();
    new.edited := false;
    new.version := 1;
    new.created_at := now();
    new.updated_at := now();
  else
    new.author_id := old.author_id;
    new.quote_id := old.quote_id;
    new.contract_id := old.contract_id;
    new.created_at := old.created_at;
    new.version := old.version + 1;
    if new.body is distinct from old.body then
      new.edited := true;
      new.updated_at := now();
    else
      new.edited := old.edited;
      new.updated_at := old.updated_at;
    end if;
  end if;
  return new;
end;
$$;

create or replace function public.tg_attachment_before()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if public.is_restoring() then
    return coalesce(new, old);
  end if;
  new.uploaded_by := auth.uid();
  new.created_at := now();
  return new;
end;
$$;

-- Collegamenti trigger
create trigger clients_audit before insert or update on public.clients
  for each row execute function public.tg_audit_columns();
create trigger clients_log after insert or update or delete on public.clients
  for each row execute function public.tg_activity_log();

create trigger quotes_code before insert or update on public.quotes
  for each row execute function public.tg_quote_before();
create trigger quotes_audit before insert or update on public.quotes
  for each row execute function public.tg_audit_columns();
create trigger quotes_private_row after insert on public.quotes
  for each row execute function public.tg_create_private_row();
create trigger quotes_log after insert or update or delete on public.quotes
  for each row execute function public.tg_activity_log();

create trigger contracts_code before insert or update on public.contracts
  for each row execute function public.tg_contract_before();
create trigger contracts_audit before insert or update on public.contracts
  for each row execute function public.tg_audit_columns();
create trigger contracts_private_row after insert on public.contracts
  for each row execute function public.tg_create_private_row();
create trigger contracts_log after insert or update or delete on public.contracts
  for each row execute function public.tg_activity_log();

create trigger monthly_audit before insert or update on public.monthly_items
  for each row execute function public.tg_audit_columns();
create trigger monthly_private_row after insert on public.monthly_items
  for each row execute function public.tg_create_private_row();
create trigger monthly_log after insert or update or delete on public.monthly_items
  for each row execute function public.tg_activity_log();

create trigger quote_private_cols before insert or update on public.quote_private
  for each row execute function public.tg_private_columns();
create trigger contract_private_cols before insert or update on public.contract_private
  for each row execute function public.tg_private_columns();
create trigger monthly_private_cols before insert or update on public.monthly_private
  for each row execute function public.tg_private_columns();

create trigger quote_private_log after update on public.quote_private
  for each row execute function public.tg_private_activity_log('quote_id');
create trigger contract_private_log after update on public.contract_private
  for each row execute function public.tg_private_activity_log('contract_id');
create trigger monthly_private_log after update on public.monthly_private
  for each row execute function public.tg_private_activity_log('item_id');

create trigger notes_before before insert or update on public.notes
  for each row execute function public.tg_note_before();
create trigger attachments_before before insert on public.attachments
  for each row execute function public.tg_attachment_before();

-- ---------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------
alter table public.clients enable row level security;
alter table public.quotes enable row level security;
alter table public.quote_private enable row level security;
alter table public.contracts enable row level security;
alter table public.contract_private enable row level security;
alter table public.monthly_items enable row level security;
alter table public.monthly_private enable row level security;
alter table public.notes enable row level security;
alter table public.attachments enable row level security;

-- Nessun accesso per anon; authenticated solo ciò che serve.
revoke all on public.clients, public.quotes, public.quote_private, public.contracts,
  public.contract_private, public.monthly_items, public.monthly_private,
  public.notes, public.attachments from anon, authenticated;

grant select, insert, update, delete on public.clients, public.quotes, public.contracts,
  public.monthly_items to authenticated;
grant select on public.quote_private, public.contract_private, public.monthly_private to authenticated;
-- aggiornabili solo le colonne degli importi (non le chiavi)
grant update (amount_mine, proposed_monthly_mine) on public.quote_private to authenticated;
grant update (agreed_mine, final_mine) on public.contract_private to authenticated;
grant update (monthly_mine) on public.monthly_private to authenticated;
grant select, insert, delete on public.notes to authenticated;
grant update (body) on public.notes to authenticated;
grant select, insert, delete on public.attachments to authenticated;

-- Clienti, preventivi, voci mensili: lettura/scrittura per admin e Creact,
-- eliminazione definitiva solo admin.
create policy clients_select on public.clients for select to authenticated
  using ((select public.is_authorized()));
create policy clients_insert on public.clients for insert to authenticated
  with check ((select public.is_authorized()));
create policy clients_update on public.clients for update to authenticated
  using ((select public.is_authorized())) with check ((select public.is_authorized()));
create policy clients_delete on public.clients for delete to authenticated
  using ((select public.is_admin()));

create policy quotes_select on public.quotes for select to authenticated
  using ((select public.is_authorized()));
create policy quotes_insert on public.quotes for insert to authenticated
  with check ((select public.is_authorized()));
create policy quotes_update on public.quotes for update to authenticated
  using ((select public.is_authorized())) with check ((select public.is_authorized()));
create policy quotes_delete on public.quotes for delete to authenticated
  using ((select public.is_admin()));

-- I contratti collegati a un preventivo nascono solo dalla funzione di
-- conversione (che gestisce anche gli importi riservati).
create policy contracts_select on public.contracts for select to authenticated
  using ((select public.is_authorized()));
create policy contracts_insert on public.contracts for insert to authenticated
  with check ((select public.is_authorized()) and quote_id is null);
create policy contracts_update on public.contracts for update to authenticated
  using ((select public.is_authorized())) with check ((select public.is_authorized()));
create policy contracts_delete on public.contracts for delete to authenticated
  using ((select public.is_admin()));

create policy monthly_select on public.monthly_items for select to authenticated
  using ((select public.is_authorized()));
create policy monthly_insert on public.monthly_items for insert to authenticated
  with check ((select public.is_authorized()));
create policy monthly_update on public.monthly_items for update to authenticated
  using ((select public.is_authorized())) with check ((select public.is_authorized()));
create policy monthly_delete on public.monthly_items for delete to authenticated
  using ((select public.is_admin()));

-- Importi personali: SOLO admin. Le righe sono create dai trigger.
create policy quote_private_admin_select on public.quote_private for select to authenticated
  using ((select public.is_admin()));
create policy quote_private_admin_update on public.quote_private for update to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));
create policy contract_private_admin_select on public.contract_private for select to authenticated
  using ((select public.is_admin()));
create policy contract_private_admin_update on public.contract_private for update to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));
create policy monthly_private_admin_select on public.monthly_private for select to authenticated
  using ((select public.is_admin()));
create policy monthly_private_admin_update on public.monthly_private for update to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

-- Note: tutti gli autorizzati leggono e aggiungono; ognuno modifica e
-- cancella solo le proprie.
create policy notes_select on public.notes for select to authenticated
  using ((select public.is_authorized()));
create policy notes_insert on public.notes for insert to authenticated
  with check ((select public.is_authorized()) and author_id = (select auth.uid()));
create policy notes_update on public.notes for update to authenticated
  using ((select public.is_authorized()) and author_id = (select auth.uid()))
  with check ((select public.is_authorized()) and author_id = (select auth.uid()));
create policy notes_delete on public.notes for delete to authenticated
  using ((select public.is_authorized()) and author_id = (select auth.uid()));

-- Allegati: tutti gli autorizzati leggono e caricano; rimuove chi ha caricato
-- il file oppure l'admin.
create policy attachments_select on public.attachments for select to authenticated
  using ((select public.is_authorized()));
create policy attachments_insert on public.attachments for insert to authenticated
  with check ((select public.is_authorized()) and uploaded_by = (select auth.uid()));
create policy attachments_delete on public.attachments for delete to authenticated
  using ((select public.is_authorized())
         and (uploaded_by = (select auth.uid()) or (select public.is_admin())));

-- ---------------------------------------------------------------------
-- Funzioni applicative (RPC)
-- ---------------------------------------------------------------------

-- Converte un preventivo ACCETTATO in contratto/sviluppo.
--  * un solo contratto per preventivo (vincolo unique + lock della riga);
--  * importi concordati precompilati con i preventivati; finali vuoti;
--  * gli importi del preventivo non vengono toccati;
--  * le condizioni mensili proposte diventano una voce "pianificata", che non
--    entra nei totali attivi finché qualcuno non la imposta "attiva";
--  * l'importo personale viene copiato lato database: chi converte (anche
--    Creact) non lo vede mai. Restituisce solo l'id del nuovo contratto.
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
          v_today, 'da_avviare', q.amount_creact, null)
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
            q.proposed_monthly_creact, 'pianificato',
            nullif(q.monthly_terms, ''))
    returning id into v_item_id;

    update public.monthly_private
       set monthly_mine = qp.proposed_monthly_mine
     where item_id = v_item_id;
  end if;

  insert into public.activity_log (entity_type, entity_id, action, actor_id)
  values ('quotes', q.id, 'convertito', auth.uid());

  return v_contract_id;
end;
$$;
revoke all on function public.convert_quote_to_contract(uuid) from public, anon;
grant execute on function public.convert_quote_to_contract(uuid) to authenticated;

-- Duplica un preventivo come nuova bozza (senza note, allegati e cronologia).
-- Anche l'importo personale viene copiato lato database.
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
  if not found then
    raise exception 'Preventivo non trovato.' using errcode = 'P0002';
  end if;

  insert into public.quotes (client_id, title, description, proposal, status, amount_creact,
                             monthly_terms, proposed_monthly_creact)
  values (q.client_id, left('Copia di ' || q.title, 200), q.description, q.proposal, 'bozza',
          q.amount_creact, q.monthly_terms, q.proposed_monthly_creact)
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

-- Le funzioni trigger non sono richiamabili direttamente via API.
revoke all on function public.tg_audit_columns() from public, anon, authenticated;
revoke all on function public.is_restoring() from public, anon;
grant execute on function public.is_restoring() to authenticated;
revoke all on function public.tg_quote_before() from public, anon, authenticated;
revoke all on function public.tg_contract_before() from public, anon, authenticated;
revoke all on function public.tg_create_private_row() from public, anon, authenticated;
revoke all on function public.tg_private_columns() from public, anon, authenticated;
revoke all on function public.tg_note_before() from public, anon, authenticated;
revoke all on function public.tg_attachment_before() from public, anon, authenticated;
