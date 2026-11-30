-- Item photos: add pos_items.image and carry it through the admin menu save.
alter table public.pos_items add column if not exists image text;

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
  insert into public.pos_items(id, category_id, name, price, happy_hour_price, open_price, sort, active, image)
    select x.id, x.category_id, x.name, coalesce(x.price,0), x.happy_hour_price, coalesce(x.open_price,false), coalesce(x.sort,0), coalesce(x.active,true), nullif(x.image,'')
    from jsonb_to_recordset(p_menu->'items') as x(id text, category_id text, name text, price numeric, happy_hour_price numeric, open_price boolean, sort int, active boolean, image text);
  insert into public.pos_item_modifier_groups(item_id, group_id, sort)
    select x.item_id, x.group_id, coalesce(x.sort,0)
    from jsonb_to_recordset(p_menu->'item_modifier_groups') as x(item_id text, group_id text, sort int);
  return 'ok';
end $function$;

-- Seed photos for the Syren Harbour menu (only fills empty images)
update public.pos_items p set image = v.img
from (values
  ('beef-empanadas','assets/items/beef-empanadas.webp'),
  ('chicken-empanadas','assets/items/chicken-empanadas.webp'),
  ('jerk-chicken-egg-rolls','assets/items/jerk-chicken-egg-rolls.webp'),
  ('popcorn-chicken','assets/items/popcorn-chicken.webp'),
  ('popcorn-shrimp','assets/items/popcorn-shrimp.webp'),
  ('tenders','assets/items/tenders.webp'),
  ('wings-6pc','assets/items/wings-6pc.webp'),
  ('wings-12pc','assets/items/wings-12pc.webp'),
  ('cheese-sticks','assets/items/cheese-sticks.webp'),
  ('clam-chowder-cup','assets/items/clam-chowder-cup.webp'),
  ('clam-chowder-bowl','assets/items/clam-chowder-bowl.webp'),
  ('scallion-crouton-salad','assets/items/scallion-crouton-salad.webp'),
  ('fried-chicken-sandwich','assets/items/fried-chicken-sandwich.webp'),
  ('grilled-chicken-club','assets/items/grilled-chicken-club.webp'),
  ('steak-burger','assets/items/steak-burger.webp'),
  ('grilled-chicken-cesar-wrap','assets/items/grilled-chicken-cesar-wrap.webp'),
  ('jerk-chicken-cesar-wrap','assets/items/jerk-chicken-cesar-wrap.webp'),
  ('shrimp-cesar-wrap','assets/items/shrimp-cesar-wrap.webp'),
  ('chicken-milanesa','assets/items/chicken-milanesa.webp'),
  ('jerk-chicken-dinner','assets/items/jerk-chicken-dinner.webp'),
  ('mojo-criollo-shrimp','assets/items/mojo-criollo-shrimp.webp'),
  ('porchetta-pernil','assets/items/porchetta-pernil.webp'),
  ('shrimp-milanesa','assets/items/shrimp-milanesa.webp'),
  ('brussels-sprouts','assets/items/brussels-sprouts.webp'),
  ('french-fries','assets/items/french-fries.webp'),
  ('green-beans','assets/items/green-beans.webp'),
  ('rice-n-peas','assets/items/rice-n-peas.webp'),
  ('steamed-cabbage','assets/items/steamed-cabbage.webp'),
  ('sweet-plantain','assets/items/sweet-plantain.webp'),
  ('yellow-rice','assets/items/yellow-rice.webp'),
  ('yucca-fries','assets/items/yucca-fries.webp'),
  ('kids-chicken-tenders','assets/items/kids-chicken-tenders.webp'),
  ('carrot-cake','assets/items/carrot-cake.webp'),
  ('coffee','assets/items/coffee.webp'),
  ('well-vodka','assets/items/well-vodka.webp'),
  ('well-gin','assets/items/well-gin.webp'),
  ('well-rum','assets/items/well-rum.webp'),
  ('well-tequila','assets/items/well-tequila.webp'),
  ('well-whiskey','assets/items/well-whiskey.webp'),
  ('well-scotch','assets/items/well-scotch.webp'),
  ('peach-schnapps','assets/items/peach-schnapps.webp'),
  ('hennessy','assets/items/hennessy.webp'),
  ('baileys','assets/items/baileys.webp'),
  ('pineapple-upside-down','assets/items/pineapple-upside-down.webp'),
  ('btl-cabernet','assets/items/btl-cabernet.webp')
) as v(id, img)
where p.id = v.id and (p.image is null or p.image = '');
