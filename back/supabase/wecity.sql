-- WeCity (back/src/wecity.ts): what was read from its e-mails and the bank, and what the user did with each one.
-- Re-runnable. One user's rows are never seen by another (row level security, like users.sql).

-- Each e-mail read (top-up, repayment, new project) or bank payment to the wallet, once.
-- sourceId: "mail:<gmail id>" or "bank:<bank_transactions.id>". status: new | applied | ignored.
create table if not exists public.wecity_items (
  "userId"    text        not null default public.app_user() references public.users(id) on delete cascade,
  "sourceId"  text        not null,
  kind        text        not null,              -- topup | amortization | offer
  day         date        not null,
  subject     text,
  data        jsonb       not null default '{}'::jsonb,
  status      text        not null default 'new',
  "groupId"   text,                              -- operations made when applied
  "updatedAt" timestamptz not null default now(),
  primary key ("userId", "sourceId")
);
create index if not exists wecity_items_user_kind on public.wecity_items ("userId", kind, day);

-- Per user: from which day the news count (older ones were noted by hand) and the last e-mail read.
create table if not exists public.wecity_state (
  "userId"     text        primary key default public.app_user() references public.users(id) on delete cascade,
  since        date,
  "lastScanAt" timestamptz
);

do $$
declare t text;
begin
  foreach t in array array['wecity_items', 'wecity_state'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists app_user_rows on public.%I', t);
    execute format('create policy app_user_rows on public.%I for all to finanzas_app using ("userId" = public.app_user()) with check ("userId" = public.app_user())', t);
    execute format('grant select, insert, update, delete on public.%I to finanzas_app', t);
  end loop;
end $$;
