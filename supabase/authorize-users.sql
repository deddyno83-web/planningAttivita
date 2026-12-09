-- =====================================================================
-- Autorizzazione dei due account Google
-- =====================================================================
-- Esegui questo script UNA volta dal SQL Editor di Supabase (che usa un
-- ruolo privilegiato), dopo aver sostituito i segnaposto con le email
-- Google reali, in minuscolo. Non salvare la versione compilata nel
-- repository.
--
-- L'app non consente a nessuno di modificare questa tabella: per cambiare
-- un account o un ruolo si usa sempre il SQL Editor.

insert into public.app_users (email, role, display_name) values
  ('EMAIL_AMMINISTRATORE@gmail.com', 'admin',  'Amministratore'),
  ('EMAIL_CREACT@gmail.com',         'creact', 'Creact')
on conflict (email) do update
  set role = excluded.role, display_name = excluded.display_name;

-- Verifica
select email, role, display_name from public.app_users order by role;

-- Per revocare un accesso:
--   delete from public.app_users where email = 'email@da-rimuovere.it';
