-- 1) 创建 todos 表
create table if not exists public.todos (
  id text primary key,                           -- 由前端生成（如 uuid 或 时间戳+随机串）
  user_id uuid not null default auth.uid(),      -- 绑定创建者
  title text not null,
  completed boolean not null default false,
  image_url text[],                              -- 图片附件预览地址数组（最多2个）
  created_at timestamp with time zone not null default now()
);

-- 如果表已存在，添加 image_url 字段（如果不存在）
do $$
begin
  if not exists (
    select 1 from information_schema.columns 
    where table_schema = 'public' 
    and table_name = 'todos' 
    and column_name = 'image_url'
  ) then
    alter table public.todos add column image_url text[];
  end if;
end $$;

-- 2) 开启行级安全
alter table public.todos enable row level security;

-- 3) 索引（推荐）
create index if not exists todos_user_id_created_at_idx
  on public.todos (user_id, created_at desc);

-- 4) RLS 策略：仅允许“已登录且本人”访问

-- 仅本人可读
create policy "Read own todos"
on public.todos
for select
to authenticated
using (auth.uid() = user_id);

-- 仅本人可插入（需已登录，且 user_id 为当前用户）
create policy "Insert own todos"
on public.todos
for insert
to authenticated
with check (auth.uid() = user_id);

-- 仅本人可更新
create policy "Update own todos"
on public.todos
for update
to authenticated
using (auth.uid() = user_id);

-- 仅本人可删除
create policy "Delete own todos"
on public.todos
for delete
to authenticated
using (auth.uid() = user_id);