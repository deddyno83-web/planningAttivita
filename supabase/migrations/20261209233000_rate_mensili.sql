-- =====================================================================
-- Rate mensili saldate (solo admin)
-- =====================================================================
-- Le scadenze di una voce mensile si calcolano dalle sue regole di rinnovo
-- (non serve generarle). Qui si registra solo quali scadenze Creact mi ha
-- saldato: una riga per (voce, data di scadenza), con la data del saldo e la
-- mia quota di quel momento. Le scadenze passate senza riga restano "da saldare".
create table public.monthly_payments (
  item_id     uuid not null references public.monthly_items (id) on delete cascade,
  due_date    date not null,
  paid_on     date not null,
  amount_mine numeric(12, 2) check (amount_mine >= 0),
  created_at  timestamptz not null default now(),
  created_by  uuid default auth.uid(),
  primary key (item_id, due_date)
);

alter table public.monthly_payments enable row level security;
revoke all on public.monthly_payments from anon, authenticated;
grant select, insert, delete on public.monthly_payments to authenticated;
grant update (paid_on, amount_mine) on public.monthly_payments to authenticated;

create policy monthly_payments_admin_select on public.monthly_payments for select to authenticated
  using ((select public.is_admin()));
create policy monthly_payments_admin_insert on public.monthly_payments for insert to authenticated
  with check ((select public.is_admin()));
create policy monthly_payments_admin_update on public.monthly_payments for update to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));
create policy monthly_payments_admin_delete on public.monthly_payments for delete to authenticated
  using ((select public.is_admin()));
