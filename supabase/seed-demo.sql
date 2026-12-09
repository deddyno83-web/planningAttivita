-- =====================================================================
-- DATI DIMOSTRATIVI — FACOLTATIVI, SOLO PER UN PROGETTO DI PROVA
-- =====================================================================
-- NON eseguire nel progetto di produzione. Tutti i record sono marcati
-- "[DEMO]". Lo script si rifiuta di partire se trova dati non demo.
do $$
begin
  if exists (select 1 from public.clients where name not like '[DEMO]%') then
    raise exception 'Trovati dati reali: seed demo annullato.';
  end if;
end $$;

with c as (
  insert into public.clients (name, contact_name, email)
  values ('[DEMO] Cliente Esempio S.r.l.', 'Referente Esempio', 'demo@example.com')
  returning id
)
insert into public.quotes (client_id, title, description, status, amount_creact, monthly_terms, proposed_monthly_creact)
select id, '[DEMO] Sito vetrina', 'Preventivo di prova', 'inviato', 1500, 'Hosting e manutenzione', 40 from c;
