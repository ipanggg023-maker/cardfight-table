-- 009: Store boxes may use every real Vanguard rarity, not only C / R / RR / RRR / SP / SEC.
-- The "last card is at least" guarantee ranks rarities by their finish, the same order as js/formats.js
-- (FOIL_GROUPS / rarityRank): no foil 0 < R 1 < holo 2 < full holo 3 < etched / special 4 < gold / secret 5.
-- Run after 003 (and 007). Safe to run again.

alter table public.box_cards drop constraint if exists box_cards_rarity_check;
alter table public.box_cards add constraint box_cards_rarity_check check (rarity ~ '^[A-Za-z0-9+_-]{1,12}$');

create or replace function public.rarity_rank(r text) returns int
language sql immutable set search_path = '' as $$
  select case
    when r in ('C', 'TD', 'T', 'N', 'TC', '-') then 0
    when r in ('R', 'TR', 'CR') then 1
    when r in ('R+', 'RR', 'RR+', 'TDR', 'PR', 'PR+', 'SR', 'H', 'FR', 'Re', 'RE', 'TRR', 'EXR', 'PRR', 'BR') then 2
    when r in ('RRR', 'RRR+', 'GR', 'HR', 'TRRR', 'RRRR', 'EXRRR', 'SGR+', 'IR', 'GRR') then 3
    when r in ('SP', 'ORR', 'OR', 'OR+', 'VR', 'VR+', 'MSR', 'ZR', 'XR', 'FFR', 'DR', 'IMR', 'MR', 'ER', 'SPR', 'TSP', 'ZSP', 'WR', 'AR', 'CHR', 'BSR') then 4
    when r in ('SEC', 'SEC+', 'SCR', 'SVR', 'SGR', 'LR', 'LSR', 'DSR', 'GCR', 'SSR', 'SSP', 'SP+', 'UR', 'GSR', 'PSR', 'SIGN', 'SIR', 'FFR+', 'LGR', 'ORR+', 'XRR',
               '15thSP', '20thSP', '15thRRR', '15thSEC', '25thSP') then 5
    -- not listed: by spelling (anniversary / secret / signed → gold, …SP → special, RRR → full, RR / R+ → holo, …R → R)
    when upper(r) ~ '^[0-9]+TH|SEC|SIGN|GOLD|LSR|DSR|SCR' then 5
    when upper(r) ~ 'SP$|SP\+$|^OR|^VR' then 4
    when upper(r) ~ 'RRR' then 3
    when upper(r) ~ 'RR|R\+$' then 2
    when upper(r) ~ 'R$' then 1
    else 0 end
$$;

-- open_pack: the same as 003, but the guarantee uses rarity_rank() instead of the fixed six
create or replace function public.open_pack(box bigint, packs int default 1) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  b public.boxes;
  me public.profiles;
  result jsonb := '[]';
  pack jsonb;
  p int; i int;
  allowed text[];
  total numeric; roll numeric; acc numeric;
  pick_rarity text; pick_card text; r text;
begin
  if packs < 1 or packs > 10 then raise exception 'open 1 to 10 packs at a time'; end if;
  select * into me from public.profiles where id = auth.uid() for update;
  if me.id is null then raise exception 'sign in first'; end if;
  if me.banned then raise exception 'this account is banned'; end if;
  select * into b from public.boxes where id = box;
  if b.id is null or (not b.active and me.role <> 'admin') then raise exception 'this box is not in the Store'; end if;
  if b.kind = 'deck' then raise exception 'this is a deck: buy it instead of opening packs'; end if;
  if not exists (select 1 from public.box_cards where box_id = box) then raise exception 'this box has no cards yet'; end if;
  if me.coins < b.price * packs then raise exception 'not enough coins'; end if;
  update public.profiles set coins = coins - b.price * packs where id = me.id;

  for p in 1 .. packs loop
    pack := '[]';
    for i in 1 .. b.cards_per_pack loop
      -- rarities this slot can give: ones with cards in the box (the last slot respects the guarantee)
      select array_agg(distinct bc.rarity) into allowed from public.box_cards bc
       where bc.box_id = box
         and (i < b.cards_per_pack or b.guarantee is null or b.guarantee = ''
              or public.rarity_rank(bc.rarity) >= public.rarity_rank(b.guarantee));
      if allowed is null then -- no card meets the guarantee: any rarity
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
      insert into public.collection (owner, card_id, count) values (me.id, pick_card, 1)
        on conflict (owner, card_id) do update set count = public.collection.count + 1;
      pack := pack || jsonb_build_object('card', pick_card, 'rarity', pick_rarity);
    end loop;
    insert into public.pack_log (owner, box_id, cost, cards) values (me.id, box, b.price, pack);
    result := result || jsonb_build_array(pack);
  end loop;
  return jsonb_build_object('packs', result, 'coins', (select coins from public.profiles where id = me.id));
end $$;

revoke execute on function public.open_pack(bigint, int) from public, anon;
grant execute on function public.open_pack(bigint, int) to authenticated;
