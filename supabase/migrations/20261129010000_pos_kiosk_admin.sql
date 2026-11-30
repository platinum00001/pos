-- Order source (pos / kiosk) and a PIN-guarded order list for the Backend screen.
alter table public.pos_orders add column if not exists source text not null default 'pos';
alter table public.pos_orders add column if not exists customer_name text;

create or replace function public.pos_admin_list_orders(p_pin text, p_limit int default 200)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r jsonb;
begin
  if not public.pos_check_manager_pin(p_pin) then raise exception 'Invalid manager PIN'; end if;
  select coalesce(jsonb_agg(o order by o.created_at desc), '[]'::jsonb) into r from (
    select po.*, (select coalesce(jsonb_agg(to_jsonb(oi) - 'order_id'), '[]'::jsonb)
                  from public.pos_order_items oi where oi.order_id = po.id) as items
    from public.pos_orders po order by po.created_at desc limit least(greatest(p_limit,1),1000)
  ) o;
  return r;
end $$;
revoke all on function public.pos_admin_list_orders(text, int) from public;
grant execute on function public.pos_admin_list_orders(text, int) to anon, authenticated;
