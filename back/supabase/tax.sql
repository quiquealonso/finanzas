-- Fiscalidad (back/src/tax.ts): what the app cannot know and the user types for each tax year. Re-runnable.
-- Amounts in euros. Everything else (sales, fund switches, crowdfunding interest, bank interest) comes from the data.
create table if not exists public.tax_inputs (
  "userId"          text        not null default public.app_user() references public.users(id) on delete cascade,
  year              int         not null,
  -- Dividends and other capital income not in the app (gross, before withholding).
  "dividendsEur"    numeric     not null default 0,
  "otherIncomeEur"  numeric     not null default 0,
  -- Withholdings already taken (banks' and brokers' tax certificates): they are paid in advance.
  "withheldEur"     numeric     not null default 0,
  -- Negative balances from tax returns made before the app (still within 4 years), as of the start of this year.
  "priorGpLossEur"  numeric     not null default 0,
  "priorRcmLossEur" numeric     not null default 0,
  "updatedAt"       timestamptz not null default now(),
  primary key ("userId", year)
);
alter table public.tax_inputs enable row level security;
drop policy if exists app_user_rows on public.tax_inputs;
create policy app_user_rows on public.tax_inputs for all to finanzas_app
  using ("userId" = public.app_user()) with check ("userId" = public.app_user());
grant select, insert, update, delete on public.tax_inputs to finanzas_app;
