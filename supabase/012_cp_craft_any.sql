-- 012: craft any card that is in an active Store product (booster pack or deck), not only booster packs.
-- (011 allowed booster cards only; a Store with decks only had nothing to craft.) Run after 011. Safe to run again.

create or replace function public.cp_craftable(card text) returns boolean
language sql stable set search_path = '' as $$
  select exists (select 1 from public.box_cards bc join public.boxes b on b.id = bc.box_id where bc.card_id = card and b.active)
     and not exists (select 1 from public.cards c where c.id = card and c.deleted)
$$;

create or replace function public.craft_card(card text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me public.profiles; s public.app_settings; price int; have int;
begin
  select * into me from public.profiles where id = auth.uid() for update;
  if me.id is null then raise exception 'sign in first'; end if;
  if me.banned then raise exception 'this account is banned'; end if;
  select * into s from public.app_settings where id = 1;
  if not public.cp_craftable(card) then raise exception 'only cards sold in the Store can be crafted'; end if;
  select count into have from public.collection where owner = me.id and card_id = card;
  if coalesce(have, 0) >= s.max_copies then raise exception 'you already have % copies', s.max_copies; end if;
  price := public.cp_value(s.cp_cost, public.cp_rank(card));
  if me.cp < price then raise exception 'not enough CP (% needed)', price; end if;
  update public.profiles set cp = cp - price where id = me.id;
  insert into public.collection (owner, card_id, count) values (me.id, card, 1)
    on conflict (owner, card_id) do update set count = public.collection.count + 1;
  insert into public.cp_log (owner, action, card_id, copies, cp) values (me.id, 'craft', card, 1, -price);
  return jsonb_build_object('cp', me.cp - price, 'count', coalesce(have, 0) + 1, 'spent', price);
end $$;
revoke execute on function public.craft_card(text) from public, anon;
grant execute on function public.craft_card(text) to authenticated;

create or replace function public.cp_price(card text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('rank', public.cp_rank(card),
    'give', public.cp_value(s.cp_give, public.cp_rank(card)), 'cost', public.cp_value(s.cp_cost, public.cp_rank(card)),
    'craftable', public.cp_craftable(card), 'max', s.max_copies)
  from public.app_settings s where s.id = 1
$$;
revoke execute on function public.cp_price(text) from public, anon;
grant execute on function public.cp_price(text) to authenticated;
