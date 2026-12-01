// Foto per variant voor de HomeDecoBali-catalogus (melding Rick 16 november 2026).
// De Partner Catalog API geeft per variant geen foto, waardoor alle varianten van een product (bijv. Deco sticks 2026,
// 12 models) dezelfde eerste productfoto kregen. Deze functie leest de foto van elke variant uit de Shopify van
// HomeDecoBali en zet die via apply_hdb_variant_images vast in supplier_hdb_items en catalog_articles.
//
// Aangeroepen door n8n (BellaFlow: HomeDecoBali catalogus sync) na elke sync, met dezelfde Supabase-sleutel als de
// sync zelf. De functie schrijft met de sleutel van de aanroeper: apply_hdb_variant_images mag alleen service_role.
// Shopify-toegang: dezelfde secrets als hdb-shopify (SHOPIFY_HDB_SHOP + token of client id/secret), recht read_products.
//
// Concept-artikelen (opdracht Rick 1 december 2026): de Partner Catalog API levert alleen actieve producten. Daarom leest
// deze functie daarna ook de producten die in Shopify op Concept (draft) staan en geeft ze via apply_hdb_draft_products
// door, zodat ze in catalog_articles en de kassa komen. Spaanse titels via translations (recht read_translations); zonder
// dat recht blijft de Spaanse naam leeg en gaat de rest gewoon door.
import { createClient } from 'npm:@supabase/supabase-js@2'

/** Zelfde versie als SHOPIFY_API_VERSION in _shared/shopifyDraft.ts. */
const SHOPIFY_API_VERSION = '2026-07'

const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

const VARIANT_MEDIA = `query ($after: String) {
  productVariants(first: 100, after: $after) {
    pageInfo { hasNextPage endCursor }
    nodes { id media(first: 1) { nodes { preview { image { url } } } } }
  }
}`

const DRAFT_PRODUCTS = `query ($after: String) {
  products(first: 25, after: $after, query: "status:draft") {
    pageInfo { hasNextPage endCursor }
    nodes {
      id handle title productType tags updatedAt description
      collections(first: 10) { nodes { title } }
      media(first: 10) { nodes { preview { image { url } } } }
      variants(first: 100) {
        nodes {
          id sku title barcode price compareAtPrice inventoryQuantity inventoryPolicy
          selectedOptions { name value }
          media(first: 1) { nodes { preview { image { url } } } }
        }
      }
    }
  }
}`

const DRAFT_TRANSLATIONS = `query ($ids: [ID!]!) {
  nodes(ids: $ids) { ... on Product { id translations(locale: "es") { key value } } }
}`

type Gql = <T>(query: string, variables: Record<string, unknown>) => Promise<T>

type DraftNode = {
  id: string; handle: string; title: string; productType: string; tags: string[]; updatedAt: string; description: string
  collections: { nodes: { title: string }[] }
  media: { nodes: { preview: { image: { url: string } | null } | null }[] }
  variants: { nodes: {
    id: string; sku: string | null; title: string; barcode: string | null; price: string; compareAtPrice: string | null
    inventoryQuantity: number | null; inventoryPolicy: string; selectedOptions: { name: string; value: string }[]
    media: { nodes: { preview: { image: { url: string } | null } | null }[] }
  }[] }
}

const numId = (gid: string) => gid.split('/').pop()!

/** Concept-producten uit Shopify, in de vorm van de Partner Catalog API (zie apply_hdb_draft_products). */
async function draftProducts(gql: Gql): Promise<unknown[]> {
  const nodes: DraftNode[] = []
  let after: string | null = null
  for (let i = 0; i < 100; i++) {
    const d: { products: { pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: DraftNode[] } } = await gql(DRAFT_PRODUCTS, { after })
    nodes.push(...d.products.nodes)
    if (!d.products.pageInfo.hasNextPage) break
    after = d.products.pageInfo.endCursor
  }
  // Spaanse titel en omschrijving; ontbreekt het recht, dan zonder.
  const es = new Map<string, { title?: string; description?: string }>()
  for (let i = 0; i < nodes.length; i += 50) {
    try {
      const d: { nodes: ({ id: string; translations: { key: string; value: string }[] } | null)[] } =
        await gql(DRAFT_TRANSLATIONS, { ids: nodes.slice(i, i + 50).map((n) => n.id) })
      for (const n of d.nodes) if (n) es.set(n.id, {
        title: n.translations.find((t) => t.key === 'title')?.value,
        description: n.translations.find((t) => t.key === 'body_html')?.value?.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(),
      })
    } catch (e) {
      console.warn('Spaanse vertalingen niet gelezen:', e instanceof Error ? e.message : e)
      break
    }
  }
  return nodes.map((p) => ({
    id: numId(p.id),
    handle: p.handle,
    title: { en: p.title, ...(es.get(p.id)?.title ? { es: es.get(p.id)!.title } : {}) },
    description_text: { en: p.description, ...(es.get(p.id)?.description ? { es: es.get(p.id)!.description } : {}) },
    product_type: p.productType,
    tags: p.tags,
    collections: p.collections.nodes.map((c) => ({ title: { en: c.title } })),
    images: p.media.nodes.map((m, i) => ({ url: m.preview?.image?.url ?? '', position: i + 1 })).filter((m) => m.url),
    updated_at: p.updatedAt,
    currency: 'EUR',
    variants: p.variants.nodes.map((v) => ({
      id: numId(v.id), sku: v.sku ?? '', title: v.title, barcode: v.barcode ?? '',
      price: v.price, compare_at_price: v.compareAtPrice, inventory_quantity: v.inventoryQuantity ?? 0,
      inventory_policy: v.inventoryPolicy.toLowerCase(),
      options: Object.fromEntries(v.selectedOptions.map((o) => [o.name, o.value])),
      image_url: v.media.nodes[0]?.preview?.image?.url ?? '',
    })),
  }))
}

async function shopifyToken(shop: string): Promise<string> {
  const token = Deno.env.get('SHOPIFY_HDB_TOKEN')
  if (token) return token
  const id = Deno.env.get('SHOPIFY_HDB_CLIENT_ID'), secret = Deno.env.get('SHOPIFY_HDB_CLIENT_SECRET')
  if (!id || !secret) throw new Error('De Shopify-koppeling van HDB is nog niet ingesteld.')
  const res = await fetch(`https://${shop}/admin/oauth/access_token`, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'client_credentials', client_id: id, client_secret: secret }),
  })
  if (!res.ok) throw new Error(`Shopify gaf geen toegang (${res.status}): ${(await res.text()).slice(0, 300)}`)
  return (await res.json()).access_token as string
}

type Page = { productVariants: { pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: { id: string; media: { nodes: { preview: { image: { url: string } | null } | null }[] } }[] } }

Deno.serve(async (req) => {
  const auth = req.headers.get('Authorization') ?? ''
  const key = req.headers.get('apikey') ?? auth.replace(/^Bearer\s+/i, '')
  if (!key) return reply(401, { error: 'Geen sleutel.' })
  const db = createClient(Deno.env.get('SUPABASE_URL')!, key, {
    global: { headers: auth ? { Authorization: auth } : {} }, auth: { persistSession: false, autoRefreshToken: false },
  })
  // Rechtencheck vooraf (lege lijst verandert niets): alleen de sync-sleutel mag dit.
  const check = await db.rpc('apply_hdb_variant_images', { p_images: [] })
  if (check.error) return reply(403, { error: `Geen toegang: ${check.error.message}` })

  try {
    const shop = Deno.env.get('SHOPIFY_HDB_SHOP')
    if (!shop) throw new Error('SHOPIFY_HDB_SHOP ontbreekt.')
    const token = await shopifyToken(shop)
    const gql: Gql = async <T>(query: string, variables: Record<string, unknown>) => {
      const res = await fetch(`https://${shop}/admin/api/${SHOPIFY_API_VERSION}/graphql.json`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Shopify-Access-Token': token },
        body: JSON.stringify({ query, variables }),
      })
      const text = await res.text()
      if (!res.ok) throw new Error(`Shopify ${res.status}: ${text.slice(0, 300)}`)
      const body = JSON.parse(text) as { data?: T; errors?: { message: string }[] }
      if (body.errors?.length || !body.data) throw new Error(`Shopify: ${(body.errors ?? []).map((e) => e.message).join('; ') || 'leeg antwoord'}`)
      return body.data
    }

    // 1. Concept-artikelen eerst, zodat ze daarna ook hun variantfoto krijgen. Een fout hier stopt de foto's niet.
    let drafts: unknown = null
    try {
      const products = await draftProducts(gql)
      const r = await db.rpc('apply_hdb_draft_products', { p_products: products })
      if (r.error) throw new Error(r.error.message)
      drafts = r.data
    } catch (e) {
      drafts = { error: e instanceof Error ? e.message : String(e) }
    }

    // 2. Foto per variant.
    const images: { variant_id: string; url: string }[] = []
    let after: string | null = null
    for (let i = 0; i < 100; i++) {
      const d = await gql<Page>(VARIANT_MEDIA, { after })
      for (const v of d.productVariants.nodes) {
        images.push({ variant_id: numId(v.id), url: v.media.nodes[0]?.preview?.image?.url ?? '' })
      }
      if (!d.productVariants.pageInfo.hasNextPage) break
      after = d.productVariants.pageInfo.endCursor
    }
    const { data, error } = await db.rpc('apply_hdb_variant_images', { p_images: images })
    if (error) throw new Error(error.message)
    return reply(200, { variants: images.length, withImage: images.filter((x) => x.url).length, result: data, drafts })
  } catch (e) {
    return reply(500, { error: e instanceof Error ? e.message : String(e) })
  }
})
