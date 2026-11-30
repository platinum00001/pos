-- Square card payments (Web Payments SDK -> Edge Function square-payment).
-- Written only by the Edge Function (service role); the browser still has no UPDATE rights on pos_orders.
alter table public.pos_orders add column if not exists square_payment_id text;
alter table public.pos_orders add column if not exists square_order_id text;
alter table public.pos_orders add column if not exists payment_status text;
alter table public.pos_orders add column if not exists card_brand text;
alter table public.pos_orders add column if not exists card_last4 text;
alter table public.pos_orders add column if not exists square_customer_id text;
alter table public.pos_orders add column if not exists receipt_url text;
alter table public.pos_orders add column if not exists paid_at timestamptz;
create index if not exists pos_orders_square_payment_id_idx on public.pos_orders(square_payment_id);
