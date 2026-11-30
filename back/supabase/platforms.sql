-- Platforms without an API read from their e-mails (back/src/neverless.ts): each e-mail or bank payment once, and what
-- the user did with it. Same idea as wecity.sql, for any platform. Re-runnable; row level security like users.sql.
create table if not exists public.platform_items (
  "userId"    text        not null default public.app_user() references public.users(id) on delete cascade,
  platform    text        not null,              -- neverless
  "sourceId"  text        not null,              -- mail:<gmail id> | bank:<bank_transactions.id>
  kind        text        not null,              -- deposit | transfer
  day         date        not null,
  data        jsonb       not null default '{}'::jsonb,
  status      text        not null default 'new', -- new | applied | ignored
  "groupId"   text,
  "updatedAt" timestamptz not null default now(),
  primary key ("userId", "sourceId")
);
alter table public.platform_items enable row level security;
drop policy if exists app_user_rows on public.platform_items;
create policy app_user_rows on public.platform_items for all to finanzas_app
  using ("userId" = public.app_user()) with check ("userId" = public.app_user());
grant select, insert, update, delete on public.platform_items to finanzas_app;
