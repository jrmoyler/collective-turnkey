-- One installation per operator. Run in Supabase SQL editor before deploying.
begin;
create table if not exists public.turnkey_state (
  id smallint primary key check (id = 1),
  version bigint not null default 0 check (version >= 0),
  data jsonb not null check (jsonb_typeof(data) = 'object'),
  updated_at timestamptz not null default now()
);
create table if not exists public.turnkey_images (
  id uuid primary key,
  data_url text not null check (length(data_url) <= 3000000),
  created_at timestamptz not null default now()
);
alter table public.turnkey_state enable row level security;
alter table public.turnkey_images enable row level security;
revoke all on public.turnkey_state, public.turnkey_images from public, anon, authenticated;
grant select, update on public.turnkey_state to service_role;
grant select, insert on public.turnkey_images to service_role;
insert into public.turnkey_state (id, data)
values (1, '{"properties":[],"turns":[],"invoices":[],"vendors":[]}'::jsonb)
on conflict (id) do nothing;
commit;
