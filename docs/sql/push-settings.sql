-- 每日推送的用户配置
-- 每个用户一行；provider 目前为 serverchan。
-- 只允许已登录用户读写自己的行；anon 无权限（不 grant）。

create table if not exists public.push_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  provider text not null default 'serverchan',
  token text not null,
  enabled boolean not null default true,
  push_time text not null default '22:00',
  last_sent_date text,
  last_request_id bigint,
  last_push_status text,
  last_push_error text,
  last_pushed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.push_settings
  add column if not exists push_time text not null default '22:00',
  add column if not exists last_sent_date text,
  add column if not exists last_request_id bigint,
  add column if not exists last_push_status text,
  add column if not exists last_push_error text,
  add column if not exists last_pushed_at timestamptz;

alter table public.push_settings enable row level security;

drop policy if exists "push_select" on public.push_settings;
drop policy if exists "push_insert" on public.push_settings;
drop policy if exists "push_update" on public.push_settings;
drop policy if exists "push_delete" on public.push_settings;

create policy "push_select" on public.push_settings
  for select using (auth.uid() = user_id);

create policy "push_insert" on public.push_settings
  for insert with check (auth.uid() = user_id);

create policy "push_update" on public.push_settings
  for update using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "push_delete" on public.push_settings
  for delete using (auth.uid() = user_id);

grant select, insert, update, delete
  on table public.push_settings
  to authenticated;
