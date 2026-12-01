-- HomeDecoBali concept-artikelen (1 december 2026): een concept met hetzelfde artikelnummer als een gewoon artikel
-- (in Shopify bijv. DE26010056 bij twee verschillende producten) gaf beide een achtervoegsel "-<variant_id>". Daardoor
-- ging het bestaande eigen artikel (HDB-ACC-0000010197) uit en kreeg het gewone artikel een nieuw eigen nummer, zodat een
-- geprint etiket niet meer zou scannen. Nu houdt het gewone artikel zijn nummer; alleen het concept krijgt het achtervoegsel.
create or replace function public.sync_catalog_articles_hdb(p_supplier text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare v_sup uuid; v_code text; v_new int; v_upd int; v_off int; v_first bigint;
begin
  select id, code into v_sup, v_code from suppliers where lower(trim(name)) = lower(trim(p_supplier));
  if v_sup is null then raise exception 'Leverancier % staat niet onder Beheer.', p_supplier; end if;
  if v_code is null then raise exception 'Leverancier % heeft nog geen afkorting. Vul die in onder Beheer.', p_supplier; end if;

  drop table if exists pg_temp.hdb_src;
  create temp table hdb_src on commit drop as
    select case
        when i.is_draft and exists (select 1 from supplier_hdb_items o where o.supplier_name = i.supplier_name
          and not o.is_draft and lower(o.supplier_sku) = lower(i.supplier_sku)) then i.supplier_sku || '-' || i.variant_id
        when count(*) over (partition by lower(i.supplier_sku), i.is_draft) > 1 then i.supplier_sku || '-' || i.variant_id
        else i.supplier_sku end as supplier_sku,
      i.ean, i.name, i.product_type as series, coalesce(i.price, 0) as price, i.currency, i.image_url,
      (i.active and not i.is_preorder) as active,
      case when i.active and not i.is_preorder then greatest(coalesce(i.inventory_quantity, 0), 0) else 0 end as supplier_stock,
      case when i.is_preorder then i.preorder_eta else '' end as preorder_eta,
      concat_ws(' ', i.product_type, i.title ->> 'en', (select string_agg(c -> 'title' ->> 'en', ' ') from jsonb_array_elements(i.collections) c)) as categories
    from supplier_hdb_items i where i.supplier_name = p_supplier;

  with u as (
    update catalog_articles a set ean = s.ean, name = s.name, series = s.series, price = s.price, currency = s.currency,
      image_url = s.image_url, source = 'hdb', active = s.active, supplier_stock = s.supplier_stock,
      supplier_stock_at = now(), preorder_eta = s.preorder_eta
    from hdb_src s
    where a.supplier_id = v_sup and lower(a.supplier_sku) = lower(s.supplier_sku)
      and (a.ean, a.name, a.series, a.price, a.currency, a.image_url, a.source, a.active, a.supplier_stock, a.preorder_eta)
        is distinct from (s.ean, s.name, s.series, s.price, s.currency, s.image_url, 'hdb', s.active, s.supplier_stock, s.preorder_eta)
    returning 1
  ) select count(*) into v_upd from u;

  drop table if exists pg_temp.hdb_new;
  create temp table hdb_new on commit drop as
    select s.*, coalesce(
        (select c.code from article_categories c where c.pattern is not null and s.categories ~* c.pattern order by c.priority limit 1),
        (select c.code from article_categories c where c.pattern is not null and s.name ~* c.pattern order by c.priority limit 1),
        'OVR') as category_code
    from hdb_src s
    where not exists (select 1 from catalog_articles a where a.supplier_id = v_sup and lower(a.supplier_sku) = lower(s.supplier_sku));

  select count(*) into v_new from hdb_new;
  if v_new > 0 then
    v_first := reserve_article_numbers(v_new);
    insert into catalog_articles (article_number, supplier_id, supplier_sku, ean, name, category_code, series, price, currency,
      image_url, source, active, supplier_stock, supplier_stock_at, preorder_eta)
    select v_code || '-' || n.category_code || '-' || lpad((v_first + n.rn - 1)::text, 10, '0'), v_sup, n.supplier_sku, n.ean, n.name,
      n.category_code, n.series, n.price, n.currency, n.image_url, 'hdb', n.active, n.supplier_stock, now(), n.preorder_eta
    from (select *, row_number() over (order by supplier_sku) as rn from hdb_new) n;
  end if;

  with o as (
    update catalog_articles a set active = false, supplier_stock = 0, supplier_stock_at = now()
    where a.supplier_id = v_sup and a.source = 'hdb' and a.active
      and not exists (select 1 from hdb_src s where lower(s.supplier_sku) = lower(a.supplier_sku))
    returning 1
  ) select count(*) into v_off from o;

  return jsonb_build_object('new', v_new, 'changed', v_upd, 'deactivated', v_off);
end $function$;

-- Meteen bijwerken (alleen waar de leverancier en de sync bestaan, dus niet in de testdatabase).
do $$
begin
  if to_regprocedure('public.sync_catalog_articles(text)') is not null
     and exists (select 1 from supplier_hdb_items where supplier_name = 'HomeDecoBali') then
    perform sync_catalog_articles('HomeDecoBali');
  end if;
end $$;
