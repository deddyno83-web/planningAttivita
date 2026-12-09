-- =====================================================================
-- Storage privato per gli allegati
-- =====================================================================
-- Bucket NON pubblico: i file si scaricano solo con URL firmati a scadenza
-- breve generati per utenti autorizzati. Limite 10 MB e tipi ammessi.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'allegati',
  'allegati',
  false,
  10485760,
  array[
    'application/pdf',
    'image/jpeg', 'image/png', 'image/webp', 'image/gif',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-powerpoint',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'application/vnd.oasis.opendocument.text',
    'application/vnd.oasis.opendocument.spreadsheet',
    'text/plain'
  ]
)
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Percorsi ammessi: quote/<uuid preventivo>/<file> oppure contract/<uuid contratto>/<file>
create or replace function public.storage_parent_exists(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case (storage.foldername(p_name))[1]
    when 'quote' then exists (
      select 1 from public.quotes where id::text = (storage.foldername(p_name))[2])
    when 'contract' then exists (
      select 1 from public.contracts where id::text = (storage.foldername(p_name))[2])
    else false
  end
$$;
revoke all on function public.storage_parent_exists(text) from public, anon;
grant execute on function public.storage_parent_exists(text) to authenticated;

create policy allegati_select on storage.objects for select to authenticated
  using (bucket_id = 'allegati' and (select public.is_authorized()));

create policy allegati_insert on storage.objects for insert to authenticated
  with check (
    bucket_id = 'allegati'
    and (select public.is_authorized())
    and public.storage_parent_exists(name)
  );

-- Nessuna policy di UPDATE: i file non si sovrascrivono.

create policy allegati_delete on storage.objects for delete to authenticated
  using (
    bucket_id = 'allegati'
    and (select public.is_authorized())
    and (owner_id = (select auth.uid())::text or (select public.is_admin()))
  );
