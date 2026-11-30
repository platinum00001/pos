-- Merch + Window tabs: extra category membership (also_in) and optional extra photos (images).
-- Window references existing items so prices are not duplicated.
alter table public.pos_items add column if not exists also_in jsonb not null default '[]'::jsonb;
alter table public.pos_items add column if not exists images jsonb not null default '[]'::jsonb;

create or replace function public.pos_admin_save_menu(p_pin text, p_menu jsonb)
 returns text
 language plpgsql
 security definer
 set search_path to 'public', 'extensions'
as $function$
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
  insert into public.pos_items(id, category_id, name, price, happy_hour_price, open_price, sort, active, image, also_in, images)
    select x.id, x.category_id, x.name, coalesce(x.price,0), x.happy_hour_price, coalesce(x.open_price,false), coalesce(x.sort,0), coalesce(x.active,true), nullif(x.image,''), coalesce(x.also_in, '[]'::jsonb), coalesce(x.images, '[]'::jsonb)
    from jsonb_to_recordset(p_menu->'items') as x(id text, category_id text, name text, price numeric, happy_hour_price numeric, open_price boolean, sort int, active boolean, image text, also_in jsonb, images jsonb);
  insert into public.pos_item_modifier_groups(item_id, group_id, sort)
    select x.item_id, x.group_id, coalesce(x.sort,0)
    from jsonb_to_recordset(p_menu->'item_modifier_groups') as x(item_id text, group_id text, sort int);
  return 'ok';
end $function$;
