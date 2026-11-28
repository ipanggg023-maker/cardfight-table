-- 011: CP (crafting points), like the duplicate-to-points system in card games such as Dear Days 2.
-- A player keeps at most max_copies (4) of a card. Copies over that become CP; CP crafts cards you are missing.
-- Rarer cards give more CP and cost more to craft. Everything is decided here (security definer + RLS), never in the browser.
-- The rarity of a card for CP = the rarity it was pulled at (packs), else its lowest rarity in an active Store box,
-- else its printed rarity (cards.data->>'rarity'). Ranks come from rarity_rank() (009): 0 plain … 5 gold / secret.
-- Run after 003, 007 and 009. Safe to run again.

alter table public.profiles add column if not exists cp integer not null default 0;
do $$ begin
  alter table public.profiles add constraint profiles_cp_check check (cp >= 0);
exception when duplicate_object then null; end $$;
-- players still may only update their own name and color (001's column grant); cp only changes through the functions below

alter table public.app_settings add column if not exists max_copies int not null default 4;
alter table public.app_settings add column if not exists cp_give jsonb not null default '[1, 5, 15, 40, 80, 150]';     -- CP per extra copy, by rank 0..5
alter table public.app_settings add column if not exists cp_cost jsonb not null default '[10, 50, 150, 400, 800, 1500]'; -- CP to craft one copy, by rank 0..5

create table if not exists public.cp_log (
  id bigint generated always as identity primary key,
  owner uuid not null references public.profiles(id) on delete cascade,
  action text not null check (action in ('pack', 'convert', 'craft')),
  card_id text not null,
  copies int not null default 1,
  cp int not null,                 -- + earned, − spent
  at timestamptz not null default now()
);
alter table public.cp_log enable row level security;
revoke all on public.cp_log from anon, authenticated;
grant select on public.cp_log to authenticated;
drop policy if exists "cp_log: own or admin" on public.cp_log;
create policy "cp_log: own or admin" on public.cp_log for select to authenticated using (owner = auth.uid() or public.is_admin());

-- the CP rank of a card (0..5)
create or replace function public.cp_rank(card text) returns int
language sql stable set search_path = '' as $$
  select coalesce(
    (select min(public.rarity_rank(bc.rarity)) from public.box_cards bc join public.boxes b on b.id = bc.box_id
      where bc.card_id = card and b.active and coalesce(b.kind, 'booster') = 'booster'),
    (select public.rarity_rank(c.data ->> 'rarity') from public.cards c where c.id = card),
    0)
$$;
create or replace function public.cp_value(list jsonb, rank int) returns int
language sql immutable set search_path = '' as $$
  select greatest(0, coalesce((list ->> least(greatest(rank, 0), jsonb_array_length(list) - 1))::int, 0))
$$;

-- open_pack: as 009, but a copy over max_copies becomes CP at once (the pack entry says {"cp": n})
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
        got := public.cp_value(s.cp_give, public.rarity_rank(pick_rarity));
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

-- every copy over max_copies in your collection becomes CP (after buying a deck, or for collections from before 011)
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
    got := (rc.count - s.max_copies) * public.cp_value(s.cp_give, public.cp_rank(rc.card_id));
    update public.collection set count = s.max_copies where owner = me.id and card_id = rc.card_id;
    insert into public.cp_log (owner, action, card_id, copies, cp) values (me.id, 'convert', rc.card_id, rc.count - s.max_copies, got);
    total := total + got; copies := copies + rc.count - s.max_copies;
  end loop;
  if total > 0 then update public.profiles set cp = cp + total where id = me.id; end if;
  return jsonb_build_object('copies', copies, 'cp_gained', total, 'cp', (select cp from public.profiles where id = me.id));
end $$;
revoke execute on function public.convert_extras() from public, anon;
grant execute on function public.convert_extras() to authenticated;

-- craft one copy of a card that is in an active Store booster box, paying CP by its rank
create or replace function public.craft_card(card text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me public.profiles; s public.app_settings; price int; have int;
begin
  select * into me from public.profiles where id = auth.uid() for update;
  if me.id is null then raise exception 'sign in first'; end if;
  if me.banned then raise exception 'this account is banned'; end if;
  select * into s from public.app_settings where id = 1;
  if not exists (select 1 from public.box_cards bc join public.boxes b on b.id = bc.box_id
                  where bc.card_id = card and b.active and coalesce(b.kind, 'booster') = 'booster') then
    raise exception 'only cards from booster packs in the Store can be crafted';
  end if;
  if exists (select 1 from public.cards c where c.id = card and c.deleted) then raise exception 'this card was deleted'; end if;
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

-- what a card is worth / costs, for the Store's card window (read only)
create or replace function public.cp_price(card text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('rank', public.cp_rank(card),
    'give', public.cp_value(s.cp_give, public.cp_rank(card)), 'cost', public.cp_value(s.cp_cost, public.cp_rank(card)),
    'craftable', exists (select 1 from public.box_cards bc join public.boxes b on b.id = bc.box_id
                          where bc.card_id = card and b.active and coalesce(b.kind, 'booster') = 'booster'),
    'max', s.max_copies)
  from public.app_settings s where s.id = 1
$$;
revoke execute on function public.cp_price(text) from public, anon;
grant execute on function public.cp_price(text) to authenticated;
