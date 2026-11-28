-- 010 (optional): rank WO like the other special rarities (etched / special = 4), matching js/formats.js.
-- Every other rarity added on 2026-11-28 (SD, LSP, MSP, ORRR, SECV, 10thRRR, 10thSP, 10thSEC) already ranks the same
-- through 009's spelling rules. Run after 009. Safe to run again.
create or replace function public.rarity_rank(r text) returns int
language sql immutable set search_path = '' as $$
  select case
    when r in ('C', 'TD', 'SD', 'T', 'N', 'TC', '-') then 0
    when r in ('R', 'TR', 'CR') then 1
    when r in ('R+', 'RR', 'RR+', 'TDR', 'PR', 'PR+', 'SR', 'H', 'FR', 'Re', 'RE', 'TRR', 'EXR', 'PRR', 'BR') then 2
    when r in ('RRR', 'RRR+', 'GR', 'HR', 'TRRR', 'RRRR', 'EXRRR', 'SGR+', 'IR', 'GRR') then 3
    when r in ('SP', 'LSP', 'MSP', 'WO', 'ORR', 'ORRR', 'OR', 'OR+', 'VR', 'VR+', 'MSR', 'ZR', 'XR', 'FFR', 'DR', 'IMR', 'MR', 'ER', 'SPR', 'TSP', 'ZSP', 'WR', 'AR', 'CHR', 'BSR') then 4
    when r in ('SEC', 'SEC+', 'SECV', 'SCR', 'SVR', 'SGR', 'LR', 'LSR', 'DSR', 'GCR', 'SSR', 'SSP', 'SP+', 'UR', 'GSR', 'PSR', 'SIGN', 'SIR', 'FFR+', 'LGR', 'ORR+', 'XRR',
               '10thRRR', '10thSP', '10thSEC', '15thSP', '20thSP', '15thRRR', '15thSEC', '25thSP') then 5
    when upper(r) ~ '^[0-9]+TH|SEC|SIGN|GOLD|LSR|DSR|SCR' then 5
    when upper(r) ~ 'SP$|SP\+$|^OR|^VR' then 4
    when upper(r) ~ 'RRR' then 3
    when upper(r) ~ 'RR|R\+$' then 2
    when upper(r) ~ 'R$' then 1
    else 0 end
$$;
