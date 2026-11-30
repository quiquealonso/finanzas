-- Categories of Gastos defined by each user (back/src/banking.ts → CATEGORIES are the app's own ones).
-- Re-runnable.
create table if not exists public.spend_categories (
  code        text        not null,
  "userId"    text        not null default public.app_user() references public.users(id) on delete cascade,
  name        text        not null,
  kind        text        not null check (kind in ('expense', 'income', 'internal')),
  color       text        not null default '#94a3b8',
  "createdAt" timestamptz not null default now(),
  primary key ("userId", code)
);
create unique index if not exists spend_categories_user_name on public.spend_categories ("userId", lower(name));

alter table public.spend_categories enable row level security;
drop policy if exists app_user_rows on public.spend_categories;
create policy app_user_rows on public.spend_categories for all to finanzas_app
  using ("userId" = public.app_user()) with check ("userId" = public.app_user());
grant select, insert, update, delete on public.spend_categories to finanzas_app;
revoke all on public.spend_categories from anon, authenticated;
