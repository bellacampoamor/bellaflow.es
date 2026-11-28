-- Artikelnummer van HomeDecoBali op de kassabon (besluit Rick 28 november 2026): naast het eigen artikelnummer
-- (HDB-VER-...) ook het nummer van HDB zelf, twee letters en cijfers, bijv. LI26010081 of DE24010052.
-- Het catalogusartikel heeft het in supplier_sku; bij een uitvoering is dat "<sku>-<variant_id>", dan telt het deel
-- voor het streepje. Het komt als hdb_sku op het product, zodat de bon en de rapportage het direct hebben.
-- Herhaalbaar.

alter table products add column if not exists hdb_sku text;

create or replace function hdb_sku_of(p_article_number text) returns text
language sql stable set search_path = public as $$
  select nullif(split_part(ca.supplier_sku, '-', 1), '')
  from catalog_articles ca join suppliers s on s.id = ca.supplier_id
  where ca.article_number = p_article_number and (s.name = 'HomeDecoBali' or ca.source = 'hdb')
  limit 1
$$;

create or replace function trg_product_hdb_sku() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.hdb_sku is null then
    new.hdb_sku := hdb_sku_of(coalesce(new.catalog_article_number, new.sku));
  end if;
  return new;
end $$;

drop trigger if exists products_hdb_sku on products;
create trigger products_hdb_sku before insert or update on products
  for each row execute function trg_product_hdb_sku();

revoke execute on function hdb_sku_of(text) from public;
revoke execute on function trg_product_hdb_sku() from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke execute on function hdb_sku_of(text) from anon';
    execute 'revoke execute on function trg_product_hdb_sku() from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke execute on function hdb_sku_of(text) from authenticated';
    execute 'revoke execute on function trg_product_hdb_sku() from authenticated';
  end if;
end $$;

-- Bestaande producten bijwerken.
update products p set hdb_sku = hdb_sku_of(coalesce(p.catalog_article_number, p.sku))
where p.hdb_sku is null and hdb_sku_of(coalesce(p.catalog_article_number, p.sku)) is not null;
