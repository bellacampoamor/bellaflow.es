-- Contante kassabonnen van HDB naar DEWI (opdracht Rick 1 december 2026).
-- Na elke afgeronde contante verkoop en elke credit of retour op een contante bon gaat de bon (JSON) naar DEWI,
-- die er een pdf van maakt en die naar de administratie mailt. Pinbonnen niet: die lopen via Shopify.
-- Eén rij per bon (uniek op factuur): dezelfde bon gaat nooit twee keer. De edge function hdb-dewi verstuurt;
-- de sleutel staat als secret DEWI_KASSABON_KEY in Supabase, niet in de code.
create table if not exists dewi_receipts (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null unique references invoices(id) on delete cascade,
  invoice_number text not null default '',
  type text not null check (type in ('factura', 'credit')),
  -- De JSON die DEWI krijgt (number, type, date, credit_for, total, customer, lines), gemaakt door Bella Flow.
  payload jsonb not null,
  -- wachtrij: nog te versturen; bezig: wordt verstuurd; verstuurd: DEWI heeft hem ontvangen; mislukt: zie error; demo: browserversie.
  status text not null default 'wachtrij' check (status in ('wachtrij', 'bezig', 'verstuurd', 'mislukt', 'demo')),
  error text not null default '',
  attempts integer not null default 0,
  claimed_at timestamptz,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create index if not exists dewi_receipts_status_idx on dewi_receipts (status, created_at);

alter table dewi_receipts enable row level security;
drop policy if exists team_read on dewi_receipts;
drop policy if exists team_insert on dewi_receipts;
drop policy if exists team_update on dewi_receipts;
create policy team_read on dewi_receipts for select to authenticated using ((select public.is_team_member()));
create policy team_insert on dewi_receipts for insert to authenticated with check ((select public.is_team_member()));
-- Bijwerken door de app alleen zolang hij nog niet verstuurd is (een verstuurde bon kan niet terug in de wachtrij).
create policy team_update on dewi_receipts for update to authenticated
  using ((select public.is_team_member()) and status in ('wachtrij', 'mislukt', 'demo'))
  with check ((select public.is_team_member()) and status in ('wachtrij', 'mislukt', 'demo'));
grant select, insert, update on dewi_receipts to authenticated;

-- Pakt de rijen die verstuurd moeten worden en zet ze op bezig, in één keer: twee gelijktijdige aanroepen krijgen
-- nooit dezelfde bon. p_pending: ook alles wat nog wacht of mislukt is. Alleen voor de edge function (service_role).
create or replace function claim_dewi_receipts(p_ids uuid[], p_pending boolean)
returns setof dewi_receipts
language sql
security definer
set search_path to 'public'
as $$
  update dewi_receipts d
     set status = 'bezig', claimed_at = now(), attempts = d.attempts + 1, error = ''
   where d.id in (
     select x.id from dewi_receipts x
      where x.status in ('wachtrij', 'mislukt')
        and (x.id = any(coalesce(p_ids, '{}')) or p_pending)
      order by x.created_at
      limit 25
      for update skip locked)
  returning d.*;
$$;
revoke all on function claim_dewi_receipts(uuid[], boolean) from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on function claim_dewi_receipts(uuid[], boolean) from anon; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then revoke all on function claim_dewi_receipts(uuid[], boolean) from authenticated; end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then grant execute on function claim_dewi_receipts(uuid[], boolean) to service_role; end if;
end $$;

-- Een credit of retour schrijft zijn rij voor DEWI in dezelfde transactie als de creditfactuur.
create or replace function public.commit_batch(p_batch jsonb)
 returns void
 language plpgsql
 set search_path to 'public'
as $function$
declare
  step jsonb;
  r jsonb;
  t text;
  cols text;
  allowed text[] := array['invoices', 'invoice_lines', 'payments', 'stock_movements', 'order_events', 'hdb_shopify_orders', 'dewi_receipts'];
begin
  for step in select * from jsonb_array_elements(coalesce(p_batch, '[]'::jsonb)) loop
    t := step->>'table';
    if not (t = any(allowed)) then raise exception 'Tabel % hoort niet in een batch.', t; end if;
    for r in select * from jsonb_array_elements(coalesce(step->'rows', '[]'::jsonb)) loop
      select string_agg(quote_ident(c.column_name), ', ' order by c.ordinal_position) into cols
        from information_schema.columns c
       where c.table_schema = 'public' and c.table_name = t and r ? c.column_name;
      if cols is null then raise exception 'Lege rij voor %.', t; end if;
      execute format('insert into public.%I (%s) select %s from jsonb_populate_record(null::public.%I, $1)', t, cols, cols, t) using r;
    end loop;
  end loop;
end;
$function$;
