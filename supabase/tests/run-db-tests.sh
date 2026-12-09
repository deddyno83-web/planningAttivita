#!/usr/bin/env bash
# Avvia un PostgreSQL temporaneo, applica mock Supabase + migrazioni ed esegue
# i test di sicurezza e conteggio lato database.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/.." && pwd)"
PGBIN="${PGBIN:-$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)}"
TMP="$(mktemp -d)"
PORT="${PGPORT_TEST:-55432}"
cleanup() { "$PGBIN/pg_ctl" -D "$TMP/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$TMP"; }
trap cleanup EXIT

RUNAS=""
if [ "$(id -u)" = "0" ]; then
  chown -R postgres "$TMP" 2>/dev/null || true
  RUNAS="runuser -u postgres --"
fi
$RUNAS "$PGBIN/initdb" -D "$TMP/data" -U postgres -A trust >/dev/null
$RUNAS "$PGBIN/pg_ctl" -D "$TMP/data" -o "-p $PORT -k $TMP -c listen_addresses=''" -l "$TMP/log" start >/dev/null

PSQL=(psql -h "$TMP" -p "$PORT" -U postgres -d postgres -v ON_ERROR_STOP=1 -q -X)
"${PSQL[@]}" -f "$HERE/mock_supabase.sql"
for f in "$ROOT"/migrations/*.sql; do
  "${PSQL[@]}" -f "$f"
done
"${PSQL[@]}" -f "$HERE/rls_tests.sql"

# ---- Backup e ripristino (procedura del README) ----
"$PGBIN/pg_dump" -h "$TMP" -p "$PORT" -U postgres -d postgres --schema=public --data-only -Fc -f "$TMP/backup.dump"
"$PGBIN/createdb" -h "$TMP" -p "$PORT" -U postgres restored
PSQL2=(psql -h "$TMP" -p "$PORT" -U postgres -d restored -v ON_ERROR_STOP=1 -q -X)
"${PSQL2[@]}" -f "$HERE/mock_supabase_db.sql"
for f in "$ROOT"/migrations/*.sql; do "${PSQL2[@]}" -f "$f"; done
# stessa procedura del README: script SQL generato da pg_restore, preceduto da "set app.restore = on"
{ echo "set app.restore = on;"; "$PGBIN/pg_restore" --data-only --no-owner -f - "$TMP/backup.dump"; } | "${PSQL2[@]}" --single-transaction
q() { psql -h "$TMP" -p "$PORT" -U postgres -d "$1" -tA -X -c "$2"; }
CHECK="select string_agg(t || '=' || n, ',' order by t) from (
  select 'clients' t, count(*) n from public.clients union all
  select 'quotes', count(*) from public.quotes union all
  select 'quote_private', count(*) from public.quote_private union all
  select 'contracts', count(*) from public.contracts union all
  select 'contract_private', count(*) from public.contract_private union all
  select 'monthly_private', count(*) from public.monthly_private union all
  select 'monthly_payments', count(*) from public.monthly_payments union all
  select 'notes', count(*) from public.notes union all
  select 'activity', count(*) from public.activity_log union all
  select 'codes', count(*) from public.quotes where code like 'PRV-%') x;
  select md5(string_agg(code || coalesce(amount_mine::text,'') || q.version || p.version, ',' order by code))
    from public.quotes q join public.quote_private p on p.quote_id = q.id;"
A="$(q postgres "$CHECK")"; B="$(q restored "$CHECK")"
if [ "$A" != "$B" ]; then echo "Ripristino NON coerente:"; echo "$A"; echo "$B"; exit 1; fi
echo "Backup/ripristino: dati identici"

# ---- Backup scaricato dall'app (admin_backup + ripristino.sql) ----
"$PGBIN/createdb" -h "$TMP" -p "$PORT" -U postgres fromapp
PSQL3=(psql -h "$TMP" -p "$PORT" -U postgres -d fromapp -v ON_ERROR_STOP=1 -q -X)
"${PSQL3[@]}" -f "$HERE/mock_supabase_db.sql"
for f in "$ROOT"/migrations/*.sql; do "${PSQL3[@]}" -f "$f"; done
q postgres "select set_config('request.jwt.claims', '{\"role\":\"service_role\"}', false); select public.admin_backup();" | tail -1 > "$TMP/backup.json"
node --experimental-strip-types --no-warnings "$HERE/gen-restore.mjs" < "$TMP/backup.json" > "$TMP/ripristino.sql"
"${PSQL3[@]}" -f "$TMP/ripristino.sql"
C="$(q fromapp "$CHECK")"
if [ "$A" != "$C" ]; then echo "Ripristino dal backup dell'app NON coerente:"; echo "$A"; echo "$C"; exit 1; fi
# i contatori ripartono dopo l'ultimo id
q fromapp "insert into public.activity_log (entity_type, entity_id, action) values ('t', gen_random_uuid(), 'x')" >/dev/null
echo "Backup dall'app/ripristino: dati identici"
echo "Test database: OK"
