-- 在 Supabase 專案的 SQL Editor 貼上並執行整段

create table if not exists subjects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  questions jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists quiz_history (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  subject_id uuid not null,
  subject_name text not null,
  date timestamptz not null default now(),
  total int not null,
  correct int not null,
  wrong_ids jsonb not null default '[]'::jsonb,
  asked_ids jsonb not null default '[]'::jsonb
);

alter table subjects enable row level security;
alter table quiz_history enable row level security;

create policy "select own subjects" on subjects
  for select using (auth.uid() = user_id);
create policy "insert own subjects" on subjects
  for insert with check (auth.uid() = user_id);
create policy "update own subjects" on subjects
  for update using (auth.uid() = user_id);
create policy "delete own subjects" on subjects
  for delete using (auth.uid() = user_id);

create policy "select own history" on quiz_history
  for select using (auth.uid() = user_id);
create policy "insert own history" on quiz_history
  for insert with check (auth.uid() = user_id);
