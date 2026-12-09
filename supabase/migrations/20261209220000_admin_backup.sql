-- =====================================================================
-- Backup dall'app (solo admin)
-- =====================================================================
-- Restituisce TUTTE le tabelle dello schema public (comprese app_users,
-- contatori dei codici, impostazioni e cronologie) in ordine di dipendenza:
-- ogni tabella compare dopo quelle che referenzia, così il ripristino può
-- inserirle nell'ordine dato. Le tabelle aggiunte in futuro sono incluse da sole.
-- Chiamabile dall'admin o con la chiave service_role (backup notturno).
create or replace function public.admin_backup()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_done text[] := '{}';
  v_left text[];
  v_pick text;
  v_rows jsonb;
  v_out jsonb := '[]'::jsonb;
begin
  -- admin dall'app, oppure il backup notturno (chiave service_role, solo nei segreti di GitHub)
  if not (public.is_admin()
          or coalesce(current_setting('request.jwt.claims', true)::jsonb ->> 'role', '') = 'service_role') then
    raise exception 'Solo l''amministratore può scaricare il backup.' using errcode = '42501';
  end if;

  select coalesce(array_agg(c.relname::text order by c.relname), '{}') into v_left
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind = 'r';

  while cardinality(v_left) > 0 loop
    -- prima tabella (in ordine alfabetico) le cui dipendenze sono già incluse
    select t into v_pick
      from unnest(v_left) as t
     where not exists (
       select 1
         from pg_constraint k
         join pg_class src on src.oid = k.conrelid
         join pg_namespace sn on sn.oid = src.relnamespace and sn.nspname = 'public'
         join pg_class dst on dst.oid = k.confrelid
         join pg_namespace dn on dn.oid = dst.relnamespace
        where k.contype = 'f'
          and src.relname = t
          and dn.nspname = 'public'
          and dst.relname <> t
          and not (dst.relname = any (v_done)))
     order by t
     limit 1;
    if v_pick is null then
      v_pick := v_left[1]; -- dipendenze circolari (non previste): ordine alfabetico
    end if;
    execute format('select coalesce(jsonb_agg(to_jsonb(x)), ''[]''::jsonb) from public.%I x', v_pick) into v_rows;
    v_out := v_out || jsonb_build_array(jsonb_build_object('name', v_pick, 'rows', v_rows));
    v_done := v_done || v_pick;
    v_left := array_remove(v_left, v_pick);
  end loop;

  return jsonb_build_object('format', 1, 'created_at', now(), 'tables', v_out);
end;
$$;
revoke all on function public.admin_backup() from public, anon;
grant execute on function public.admin_backup() to authenticated, service_role;
