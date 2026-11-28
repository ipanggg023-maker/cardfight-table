-- 013: admins give / take CP, and CP prices per rarity.
-- app_settings.cp_rarity = {"RRR": {"give": 40, "cost": 400}, "SP": {...}, …}: a rarity listed there uses its own numbers;
-- any other rarity falls back to the rank lists cp_give / cp_cost (011). Admins edit it on the admin page (CP tab).
-- The rarity of a card for CP = the rarity it was pulled at (packs), else its lowest rarity in an active booster box,
-- else its printed rarity. Run after 011 and 012. Safe to run again.

alter table public.app_settings add column if not exists cp_rarity jsonb not null default '{}';

-- the rarity a card counts as for CP
create or replace function public.cp_rarity(card text) returns text
language sql stable set search_path = '' as $$
  select coalesce(
    (select bc.rarity from public.box_cards bc join public.boxes b on b.id = bc.box_id
      where bc.card_id = card and b.active and coalesce(b.kind, 'booster') = 'booster'
      order by public.rarity_rank(bc.rarity) limit 1),
    nullif((select c.data ->> 'rarity' from public.cards c where c.id = card), ''),
    'C')
$$;
-- CP for one extra copy / to craft one copy, of a given rarity
create or replace function public.cp_give_for(r text) returns int
language sql stable set search_path = '' as $$
  select greatest(0, coalesce((s.cp_rarity -> r ->> 'give')::int, public.cp_value(s.cp_give, public.rarity_rank(r))))
  from public.app_settings s where s.id = 1
$$;
create or replace function public.cp_cost_for(r text) returns int
language sql stable set search_path = '' as $$
  select greatest(0, coalesce((s.cp_rarity -> r ->> 'cost')::int, public.cp_value(s.cp_cost, public.rarity_rank(r))))
  from public.app_settings s where s.id = 1
$$;

-- admins: give (positive) or take (negative) CP
create or replace function public.admin_add_cp(target uuid, amount integer) returns integer
language plpgsql security definer set search_path = '' as $$
declare left_cp integer;
begin
  if not public.is_admin() then raise exception 'admins only'; end if;
  update public.profiles set cp = greatest(0, cp + amount) where id = target returning cp into left_cp;
  if left_cp is null then raise exception 'no such player'; end if;
  insert into public.admin_log (admin, action, target, detail) values (auth.uid(), 'add_cp', target, jsonb_build_object('amount', amount, 'now', left_cp));
  return left_cp;
end $$;
revoke execute on function public.admin_add_cp(uuid, integer) from public, anon;
grant execute on function public.admin_add_cp(uuid, integer) to authenticated;

-- open_pack (as 011): a copy over the limit becomes CP by the rarity it was pulled at
create or replace function public.open_pack(box bigint, packs int default 1) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  b public.boxes;
  me public.profiles;
  s public.app_settings;
  result jsonb := '[]';
  pack jsonb;
  p int; i int;
  allowed text[];
  total numeric; roll numeric; acc numeric;
  pick_rarity text; pick_card text; r text;
  have int; got int; gained int := 0;
begin
  if packs < 1 or packs > 10 then raise exception 'open 1 to 10 packs at a time'; end if;
  select * into me from public.profiles where id = auth.uid() for update;
  if me.id is null then raise exception 'sign in first'; end if;
  if me.banned then raise exception 'this account is banned'; end if;
  select * into s from public.app_settings where id = 1;
  select * into b from public.boxes where id = box;
  if b.id is null or (not b.active and me.role <> 'admin') then raise exception 'this box is not in the Store'; end if;
  if b.kind = 'deck' then raise exception 'this is a deck: buy it instead of opening packs'; end if;
  if not exists (select 1 from public.box_cards where box_id = box) then raise exception 'this box has no cards yet'; end if;
  if me.coins < b.price * packs then raise exception 'not enough coins'; end if;
  update public.profiles set coins = coins - b.price * packs where id = me.id;

  for p in 1 .. packs loop
    pack := '[]';
    for i in 1 .. b.cards_per_pack loop
      select array_agg(distinct bc.rarity) into allowed from public.box_cards bc
       where bc.box_id = box
         and (i < b.cards_per_pack or b.guarantee is null or b.guarantee = ''
              or public.rarity_rank(bc.rarity) >= public.rarity_rank(b.guarantee));
      if allowed is null then
        select array_agg(distinct bc.rarity) into allowed from public.box_cards bc where bc.box_id = box;
      end if;
      total := 0;
      foreach r in array allowed loop total := total + greatest(coalesce((b.rates ->> r)::numeric, 0), 0); end loop;
      pick_rarity := null;
      if total > 0 then
        roll := random() * total; acc := 0;
        foreach r in array allowed loop
          acc := acc + greatest(coalesce((b.rates ->> r)::numeric, 0), 0);
          if pick_rarity is null and roll < acc then pick_rarity := r; end if;
        end loop;
      end if;
      if pick_rarity is null then pick_rarity := allowed[1 + floor(random() * array_length(allowed, 1))::int]; end if;
      select bc.card_id into pick_card from public.box_cards bc
       where bc.box_id = box and bc.rarity = pick_rarity order by random() limit 1;
      select count into have from public.collection where owner = me.id and card_id = pick_card;
      if coalesce(have, 0) >= s.max_copies then
        got := public.cp_give_for(pick_rarity);
        gained := gained + got;
        insert into public.cp_log (owner, action, card_id, copies, cp) values (me.id, 'pack', pick_card, 1, got);
        pack := pack || jsonb_build_object('card', pick_card, 'rarity', pick_rarity, 'cp', got);
      else
        insert into public.collection (owner, card_id, count) values (me.id, pick_card, 1)
          on conflict (owner, card_id) do update set count = public.collection.count + 1;
        pack := pack || jsonb_build_object('card', pick_card, 'rarity', pick_rarity);
      end if;
    end loop;
    insert into public.pack_log (owner, box_id, cost, cards) values (me.id, box, b.price, pack);
    result := result || jsonb_build_array(pack);
  end loop;
  if gained > 0 then update public.profiles set cp = cp + gained where id = me.id; end if;
  return jsonb_build_object('packs', result, 'coins', (select coins from public.profiles where id = me.id),
                            'cp', (select cp from public.profiles where id = me.id), 'cp_gained', gained);
end $$;
revoke execute on function public.open_pack(bigint, int) from public, anon;
grant execute on function public.open_pack(bigint, int) to authenticated;

-- convert_extras (as 011), by rarity
create or replace function public.convert_extras() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me public.profiles; s public.app_settings; rc record; got int; total int := 0; copies int := 0;
begin
  select * into me from public.profiles where id = auth.uid() for update;
  if me.id is null then raise exception 'sign in first'; end if;
  if me.banned then raise exception 'this account is banned'; end if;
  select * into s from public.app_settings where id = 1;
  for rc in select card_id, count from public.collection where owner = me.id and count > s.max_copies for update loop
    got := (rc.count - s.max_copies) * public.cp_give_for(public.cp_rarity(rc.card_id));
    update public.collection set count = s.max_copies where owner = me.id and card_id = rc.card_id;
    insert into public.cp_log (owner, action, card_id, copies, cp) values (me.id, 'convert', rc.card_id, rc.count - s.max_copies, got);
    total := total + got; copies := copies + rc.count - s.max_copies;
  end loop;
  if total > 0 then update public.profiles set cp = cp + total where id = me.id; end if;
  return jsonb_build_object('copies', copies, 'cp_gained', total, 'cp', (select cp from public.profiles where id = me.id));
end $$;
revoke execute on function public.convert_extras() from public, anon;
grant execute on function public.convert_extras() to authenticated;

-- craft_card (as 012), by rarity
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
  price := public.cp_cost_for(public.cp_rarity(card));
  if me.cp < price then raise exception 'not enough CP (% needed)', price; end if;
  update public.profiles set cp = cp - price where id = me.id;
  insert into public.collection (owner, card_id, count) values (me.id, card, 1)
    on conflict (owner, card_id) do update set count = public.collection.count + 1;
  insert into public.cp_log (owner, action, card_id, copies, cp) values (me.id, 'craft', card, 1, -price);
  return jsonb_build_object('cp', me.cp - price, 'count', coalesce(have, 0) + 1, 'spent', price);
end $$;
revoke execute on function public.craft_card(text) from public, anon;
grant execute on function public.craft_card(text) to authenticated;

-- cp_price (as 012), by rarity; also says which rarity it counted
create or replace function public.cp_price(card text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('rarity', public.cp_rarity(card), 'rank', public.rarity_rank(public.cp_rarity(card)),
    'give', public.cp_give_for(public.cp_rarity(card)), 'cost', public.cp_cost_for(public.cp_rarity(card)),
    'craftable', public.cp_craftable(card), 'max', s.max_copies)
  from public.app_settings s where s.id = 1
$$;
revoke execute on function public.cp_price(text) from public, anon;
grant execute on function public.cp_price(text) to authenticated;
