-- Apuestas from the bank (back/src/betting-auto.ts): deposits and withdrawals of the betting houses read from the bank
-- movements (page Gastos) are added by themselves. "sourceId" = "bank:<bank_transactions.id>" so each one goes in once.
-- Re-runnable. Rows stay protected by the betting_transactions policy (through its betting house).
alter table public.betting_transactions add column if not exists "sourceId" text;
create unique index if not exists betting_transactions_source on public.betting_transactions ("bettingHouseId", "sourceId")
  where "sourceId" is not null;

-- Movements from the bank the user deleted in Apuestas: never added again.
create table if not exists public.betting_ignored (
  "userId"   text not null default public.app_user() references public.users(id) on delete cascade,
  "sourceId" text not null,
  primary key ("userId", "sourceId")
);
alter table public.betting_ignored enable row level security;
drop policy if exists app_user_rows on public.betting_ignored;
create policy app_user_rows on public.betting_ignored for all to finanzas_app
  using ("userId" = public.app_user()) with check ("userId" = public.app_user());
grant select, insert, update, delete on public.betting_ignored to finanzas_app;
-- The same money seen in the bank and in an e-mail: the second one points to the movement it is (no double count).
alter table public.betting_ignored add column if not exists "pairedWith" text;
