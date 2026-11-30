-- SpotOn-style POS schema. All objects are prefixed pos_ so they never collide
-- with other apps sharing this Supabase project.

create table if not exists public.pos_categories (
  id text primary key,
  name text not null,
  color text not null default '#607d8b',
  sort int not null default 0,
  active boolean not null default true
);

create table if not exists public.pos_items (
  id text primary key,
  category_id text not null references public.pos_categories(id) on delete cascade,
  name text not null,
  price numeric(10,2) not null default 0,
  happy_hour_price numeric(10,2),
  open_price boolean not null default false,
  sort int not null default 0,
  active boolean not null default true
);

create table if not exists public.pos_modifier_groups (
  id text primary key,
  name text not null,
  min_select int not null default 0,
  max_select int not null default 1,
  sort int not null default 0
);

create table if not exists public.pos_modifiers (
  id text primary key,
  group_id text not null references public.pos_modifier_groups(id) on delete cascade,
  name text not null,
  price numeric(10,2) not null default 0,
  sort int not null default 0
);

create table if not exists public.pos_item_modifier_groups (
  item_id text not null references public.pos_items(id) on delete cascade,
  group_id text not null references public.pos_modifier_groups(id) on delete cascade,
  sort int not null default 0,
  primary key (item_id, group_id)
);

create table if not exists public.pos_orders (
  id uuid primary key,
  ticket text,
  created_at timestamptz not null default now(),
  order_type text not null default 'dine_in',
  status text not null default 'open',
  tender text,
  price_level text not null default 'standard',
  subtotal numeric(10,2) not null default 0,
  discount numeric(10,2) not null default 0,
  tax numeric(10,2) not null default 0,
  total numeric(10,2) not null default 0,
  tip numeric(10,2) not null default 0,
  square_checkout_id text,
  notes text,
  staff text
);

create table if not exists public.pos_order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.pos_orders(id) on delete cascade,
  item_id text,
  name text not null,
  qty int not null default 1,
  unit_price numeric(10,2) not null default 0,
  modifiers jsonb not null default '[]'::jsonb,
  notes text,
  line_total numeric(10,2) not null default 0
);

-- Private settings (manager PIN). No anon policies => unreadable from the browser.
create table if not exists public.pos_settings (
  key text primary key,
  value text not null
);
insert into public.pos_settings(key, value)
  values ('manager_pin_hash', encode(extensions.digest('1234', 'sha256'), 'hex'))
  on conflict (key) do nothing;

alter table public.pos_categories enable row level security;
alter table public.pos_items enable row level security;
alter table public.pos_modifier_groups enable row level security;
alter table public.pos_modifiers enable row level security;
alter table public.pos_item_modifier_groups enable row level security;
alter table public.pos_orders enable row level security;
alter table public.pos_order_items enable row level security;
alter table public.pos_settings enable row level security;

-- Menu: public read (staff prototype)
create policy pos_categories_read on public.pos_categories for select to anon, authenticated using (true);
create policy pos_items_read on public.pos_items for select to anon, authenticated using (true);
create policy pos_modifier_groups_read on public.pos_modifier_groups for select to anon, authenticated using (true);
create policy pos_modifiers_read on public.pos_modifiers for select to anon, authenticated using (true);
create policy pos_item_modifier_groups_read on public.pos_item_modifier_groups for select to anon, authenticated using (true);

-- Orders: insert only from the browser (no read/update/delete)
create policy pos_orders_insert on public.pos_orders for insert to anon, authenticated with check (true);
create policy pos_order_items_insert on public.pos_order_items for insert to anon, authenticated with check (true);

revoke all on public.pos_settings from anon, authenticated;
grant select on public.pos_categories, public.pos_items, public.pos_modifier_groups,
  public.pos_modifiers, public.pos_item_modifier_groups to anon, authenticated;
grant insert on public.pos_orders, public.pos_order_items to anon, authenticated;

-- Manager PIN check
create or replace function public.pos_check_manager_pin(p_pin text)
returns boolean language sql security definer set search_path = public, extensions as $$
  select exists (select 1 from public.pos_settings
    where key = 'manager_pin_hash' and value = encode(extensions.digest(coalesce(p_pin,''), 'sha256'), 'hex'));
$$;

-- Replace whole menu (Menu Admin "Save to Supabase"), guarded by manager PIN
create or replace function public.pos_admin_save_menu(p_pin text, p_menu jsonb)
returns text language plpgsql security definer set search_path = public, extensions as $$
begin
  if not public.pos_check_manager_pin(p_pin) then
    raise exception 'Invalid manager PIN';
  end if;
  delete from public.pos_item_modifier_groups where true;
  delete from public.pos_modifiers where true;
  delete from public.pos_items where true;
  delete from public.pos_modifier_groups where true;
  delete from public.pos_categories where true;

  insert into public.pos_categories(id, name, color, sort, active)
    select x.id, x.name, coalesce(x.color,'#607d8b'), coalesce(x.sort,0), coalesce(x.active,true)
    from jsonb_to_recordset(p_menu->'categories') as x(id text, name text, color text, sort int, active boolean);
  insert into public.pos_modifier_groups(id, name, min_select, max_select, sort)
    select x.id, x.name, coalesce(x.min_select,0), coalesce(x.max_select,1), coalesce(x.sort,0)
    from jsonb_to_recordset(p_menu->'modifier_groups') as x(id text, name text, min_select int, max_select int, sort int);
  insert into public.pos_modifiers(id, group_id, name, price, sort)
    select x.id, x.group_id, x.name, coalesce(x.price,0), coalesce(x.sort,0)
    from jsonb_to_recordset(p_menu->'modifiers') as x(id text, group_id text, name text, price numeric, sort int);
  insert into public.pos_items(id, category_id, name, price, happy_hour_price, open_price, sort, active)
    select x.id, x.category_id, x.name, coalesce(x.price,0), x.happy_hour_price, coalesce(x.open_price,false), coalesce(x.sort,0), coalesce(x.active,true)
    from jsonb_to_recordset(p_menu->'items') as x(id text, category_id text, name text, price numeric, happy_hour_price numeric, open_price boolean, sort int, active boolean);
  insert into public.pos_item_modifier_groups(item_id, group_id, sort)
    select x.item_id, x.group_id, coalesce(x.sort,0)
    from jsonb_to_recordset(p_menu->'item_modifier_groups') as x(item_id text, group_id text, sort int);
  return 'ok';
end $$;

-- Update payment status of an order (browser has no UPDATE rights on pos_orders)
create or replace function public.pos_update_order_status(p_id uuid, p_status text, p_tender text, p_tip numeric default 0, p_square_checkout_id text default null)
returns text language plpgsql security definer set search_path = public as $$
begin
  if p_status not in ('open','held','sent','pending_payment','paid','void') then
    raise exception 'bad status';
  end if;
  update public.pos_orders set status = p_status, tender = coalesce(p_tender, tender),
    tip = coalesce(p_tip, tip), square_checkout_id = coalesce(p_square_checkout_id, square_checkout_id)
    where id = p_id;
  return 'ok';
end $$;

-- Change manager PIN (requires current PIN)
create or replace function public.pos_change_manager_pin(p_old text, p_new text)
returns text language plpgsql security definer set search_path = public, extensions as $$
begin
  if not public.pos_check_manager_pin(p_old) then raise exception 'Invalid manager PIN'; end if;
  if length(coalesce(p_new,'')) < 4 then raise exception 'PIN must be at least 4 digits'; end if;
  update public.pos_settings set value = encode(extensions.digest(p_new, 'sha256'), 'hex') where key = 'manager_pin_hash';
  return 'ok';
end $$;

revoke all on function public.pos_admin_save_menu(text, jsonb) from public;
revoke all on function public.pos_update_order_status(uuid, text, text, numeric, text) from public;
revoke all on function public.pos_change_manager_pin(text, text) from public;
revoke all on function public.pos_check_manager_pin(text) from public;
grant execute on function public.pos_admin_save_menu(text, jsonb) to anon, authenticated;
grant execute on function public.pos_update_order_status(uuid, text, text, numeric, text) to anon, authenticated;
grant execute on function public.pos_change_manager_pin(text, text) to anon, authenticated;
grant execute on function public.pos_check_manager_pin(text) to anon, authenticated;
