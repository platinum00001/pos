-- Update status + totals of an existing order (used when items are added after "Send",
-- and when a payment completes). Browser has no direct UPDATE rights on pos_orders.
create or replace function public.pos_finalize_order(
  p_id uuid, p_status text, p_tender text default null, p_tip numeric default null,
  p_square_checkout_id text default null, p_subtotal numeric default null,
  p_discount numeric default null, p_tax numeric default null, p_total numeric default null)
returns text language plpgsql security definer set search_path = public as $$
begin
  if p_status not in ('open','held','sent','pending_payment','paid','void') then
    raise exception 'bad status';
  end if;
  update public.pos_orders set
    status = p_status,
    tender = coalesce(p_tender, tender),
    tip = coalesce(p_tip, tip),
    square_checkout_id = coalesce(p_square_checkout_id, square_checkout_id),
    subtotal = coalesce(p_subtotal, subtotal),
    discount = coalesce(p_discount, discount),
    tax = coalesce(p_tax, tax),
    total = coalesce(p_total, total)
  where id = p_id;
  return 'ok';
end $$;
revoke all on function public.pos_finalize_order(uuid, text, text, numeric, text, numeric, numeric, numeric, numeric) from public;
grant execute on function public.pos_finalize_order(uuid, text, text, numeric, text, numeric, numeric, numeric, numeric) to anon, authenticated;
