// Kassaverkopen van HDB als conceptorder in de Shopify van HomeDecoBali (opdracht Rick 11 november 2026).
import { beforeEach, describe, expect, it } from 'vitest'
import { newId } from '../src/data/driver'
import { LocalDriver } from '../src/data/localDriver'
import type { CatalogArticle } from '../src/data/types'
import { seedDemo } from '../src/domain/demo'
import type { PosLine } from '../src/domain/pos'
import { createCreditInvoice, importShowroom, posCheckout, pushToShopify, saveSettings, sendSaleToShopify, syncCatalogArticles } from '../src/domain/services'
import { goesToShopify, paidCashOnly, shopifyAdminUrl, shopifyBacklog, shopifyCompletes, shopifyOrderOf, shopifySendingOn, shopifyStockOnly } from '../src/domain/shopify'
import { FULFILLMENT_CREATE, ORDER_FULFILLMENT_ORDERS, ORDER_MANUAL_PAYMENT, ORDER_MARK_AS_PAID, ORDER_PAYMENT_STATUS, combinedPayment, countryCode, draftOrderInput, fulfillOrder, fulfillmentInput, invoiceTag, isOrderBusy, manualPayments, provinceCode, recordPayment, retryWhileBusy, splitName, type ShopifySale } from '../supabase/functions/_shared/shopifyDraft'
import { alreadyRefunded, refundInput, refundNote, returnLocation } from '../supabase/functions/_shared/shopifyRefund'
import { adjustInput, stockPlan, stockReference } from '../supabase/functions/_shared/shopifyStock'

const TODAY = '2026-11-11'
const LOL = 'Life Outdoor Living International B.V.'
const HEAD = 'supplier_name,supplier_sku,name,ean,series,categories,price,currency,available_date,available_text,image_url,product_url,scraped_at'
const SHOWROOM = [HEAD, `${LOL},K-TAF,Kassatafel Mara,8719000000099,Testserie,Tuintafels,187.4,EUR,,,,,2026-11-06T17:00:00Z`].join('\n')

const sale = (p: Partial<ShopifySale> = {}): ShopifySale => ({
  invoice_number: 'FS-HDB-2026-0007', invoice_date: '2026-11-11', order_number: 'VO-2026-0042', salesperson: 'Sanne (voorbeeld)',
  payments: [{ method: 'pin', amount: 248 }], customer: null, total: 248,
  lines: [
    { article_number: 'HDB-ACC-0000010058', sku: 'BA26020002', description: 'Mand Wayag', qty: 2, unit_price: 99, discount_pct: 10, vat_rate: 21, variant_id: '55511640441158' },
    { article_number: 'DIVERSEN', sku: '', description: 'Kussenhoes, eigen omschrijving', qty: 1, unit_price: 69.8, discount_pct: 0, vat_rate: 21, variant_id: null },
  ],
  ...p,
})

describe('Shopify: opbouw van de conceptorder', () => {
  it('koppelt artikelen aan de variant met de prijs en korting van de kassa', () => {
    const input = draftOrderInput(sale()) as { lineItems: Record<string, unknown>[] }
    expect(input.lineItems[0]).toEqual({
      variantId: 'gid://shopify/ProductVariant/55511640441158', quantity: 2, priceOverride: { amount: '99.00', currencyCode: 'EUR' },
      appliedDiscount: { valueType: 'PERCENTAGE', value: 10, title: 'Korting kassa', description: '10% korting aan de kassa' },
    })
  })

  it('zet DIVERSEN als los artikel met eigen omschrijving en prijs, zonder verzending', () => {
    const input = draftOrderInput(sale()) as { lineItems: Record<string, unknown>[] }
    expect(input.lineItems[1]).toMatchObject({ title: 'Kussenhoes, eigen omschrijving', quantity: 1, originalUnitPriceWithCurrency: { amount: '69.80', currencyCode: 'EUR' }, sku: '', taxable: true, requiresShipping: false })
    expect(input.lineItems[1]).not.toHaveProperty('variantId')
  })

  it('legt factuur, verkooporder, verkoper en betaalwijze vast in notitie, tags en extra velden', () => {
    const input = draftOrderInput(sale({ payments: [{ method: 'pin', amount: 200 }, { method: 'contant', amount: 48 }] })) as Record<string, unknown>
    expect(input.note).toContain('Factuur: FS-HDB-2026-0007 van 11-11-2026')
    expect(input.note).toContain('Verkooporder: VO-2026-0042')
    expect(input.note).toContain('Verkoper: Sanne (voorbeeld)')
    expect(input.note).toContain('Betaald: PIN € 200,00, Contant € 48,00')
    expect(input.tags).toEqual(['Bella Flow', 'Kassa Bella Campoamor', invoiceTag('FS-HDB-2026-0007'), 'PIN', 'Contant'])
    expect(input.customAttributes).toContainEqual({ key: 'Factuur', value: 'FS-HDB-2026-0007' })
    expect(input.customAttributes).toContainEqual({ key: 'Betaalwijze', value: 'PIN, Contant' })
    expect(input.presentmentCurrencyCode).toBe('EUR')
  })

  it('zonder klantgegevens (kassaverkoop) geen klant, adres of e-mail', () => {
    const input = draftOrderInput(sale()) as Record<string, unknown>
    expect(input).not.toHaveProperty('email')
    expect(input).not.toHaveProperty('billingAddress')
  })

  it('met klant: e-mail, telefoon en adres; NIE alleen in de notitie', () => {
    const input = draftOrderInput(sale({ customer: { name: 'Ana María López', company: '', email: ' ana@example.com ', phone: '+34 600 000 000', tax_id: 'X0000000T', address: 'Calle Falsa 1', postal_code: '03189', city: 'Orihuela Costa', province: 'Alicante', country: 'España' } })) as Record<string, unknown>
    expect(input.email).toBe('ana@example.com')
    expect(input.billingAddress).toMatchObject({ firstName: 'Ana María', lastName: 'López', address1: 'Calle Falsa 1', zip: '03189', city: 'Orihuela Costa', countryCode: 'ES', provinceCode: 'A' })
    expect(input.shippingAddress).toEqual(input.billingAddress)
    expect(input.note).toContain('NIF / NIE / paspoort: X0000000T')
  })

  it('landcode uit het land van de klant; onbekend land geeft geen adres', () => {
    expect(countryCode('Nederland')).toBe('NL')
    expect(countryCode('België')).toBe('BE')
    expect(countryCode('')).toBe('ES')
    expect(countryCode('Atlantis')).toBeNull()
    const input = draftOrderInput(sale({ customer: { name: 'X', company: '', email: '', phone: '', tax_id: '', address: 'Weg 1', postal_code: '1', city: 'Y', province: '', country: 'Atlantis' } })) as Record<string, unknown>
    expect(input).not.toHaveProperty('billingAddress')
    expect(splitName('Cher')).toEqual({ firstName: '', lastName: 'Cher' })
  })

  it('provincie gaat als provinceCode mee naar Shopify', () => {
    expect(provinceCode('Alicante', 'ES')).toBe('A')
    expect(provinceCode(' alacant ', 'ES')).toBe('A')
    expect(provinceCode('Región de Murcia', 'ES')).toBe('MU')
    expect(provinceCode('A Coruña', 'ES')).toBe('C')
    expect(provinceCode('ES-V', 'ES')).toBe('V')
    expect(provinceCode('Onbekend', 'ES')).toBeNull()
    expect(provinceCode('', 'ES')).toBeNull()
    expect(provinceCode('NH', 'NL')).toBe('NH')
    expect(provinceCode('Noord-Holland', 'NL')).toBeNull()
    const input = draftOrderInput(sale({ customer: { name: 'X', company: '', email: '', phone: '', tax_id: '', address: 'Calle 1', postal_code: '30001', city: 'Murcia', province: 'Murcia', country: 'España' } })) as Record<string, unknown>
    expect(input.billingAddress).toMatchObject({ provinceCode: 'MU' })
    const zonder = draftOrderInput(sale({ customer: { name: 'X', company: '', email: '', phone: '', tax_id: '', address: 'Calle 1', postal_code: '1', city: 'Y', province: 'Atlantis', country: 'España' } })) as Record<string, unknown>
    expect(zonder.billingAddress).not.toHaveProperty('provinceCode')
  })
})

describe('Shopify: kassa en wachtrij', () => {
  let db: LocalDriver
  let table: CatalogArticle
  let seller = ''
  beforeEach(async () => {
    db = new LocalDriver(false)
    await seedDemo(db, TODAY)
    await importShowroom(db, SHOWROOM)
    await syncCatalogArticles(db)
    table = (await db.searchArticles({ q: 'K-TAF' }))[0]
    seller = db.data.salespeople[0].id
  })
  // Een bon van HDB mag alleen HDB-artikelen bevatten (besluit Rick 16 november 2026): dan hetzelfde artikel als HDB-artikel.
  const line = (issuer: 'bella' | 'hdb'): PosLine => {
    const a: CatalogArticle = issuer === 'hdb' ? { ...table, source: 'hdb' } : table
    return { key: newId(), code: a.article_number, article: a, description: a.name, qty: 1, unit_price: 187.4, discount_pct: 0, vat_rate: 21 }
  }
  const checkout = (issuer: 'bella' | 'hdb', method: 'pin' | 'contant' = 'pin') => posCheckout(db, { salesperson_id: seller, customer_id: null, date: TODAY, lines: [line(issuer)], payment: { method, reference: '' }, issuer })

  // Besluit Rick 18 november 2026: contant aan de kassa geen bestelling en geen betaling in Shopify, alleen voorraad afboeken.
  it('contant afgerekend: in de wachtrij als voorraad (geen bestelling); pin blijft een bestelling', async () => {
    const cash = await checkout('hdb', 'contant')
    const row = shopifyOrderOf(db.data, cash.invoiceId)!
    expect(row.kind).toBe('voorraad')
    expect(shopifyStockOnly(row)).toBe(true)
    const card = await checkout('hdb', 'pin')
    expect(shopifyOrderOf(db.data, card.invoiceId)!.kind).toBe('verkoop')
    expect(paidCashOnly([{ invoice_id: 'a', method: 'contant' }, { invoice_id: 'a', method: 'pin' }], 'a')).toBe(false)
    expect(paidCashOnly([{ invoice_id: 'a', method: 'contant' }, { invoice_id: 'a', method: 'verrekening' }], 'a')).toBe(true)
    expect(paidCashOnly([], 'a')).toBe(false)
  })

  it('retour op een contante kassabon: voorraad_retour (voorraad terug), geen refund', async () => {
    const r = await checkout('hdb', 'contant')
    const sale = db.data.invoices.find((i) => i.id === r.invoiceId)!
    const line = db.data.invoice_lines.find((l) => l.invoice_id === sale.id)!
    const shop = db.data.warehouses.find((w) => w.kind === 'winkel')!
    const id = await createCreditInvoice(db, { invoice_id: sale.id, date: TODAY, reason: 'Retour', lines: [{ invoice_line_id: line.id, qty: 1, return_warehouse_id: shop.id }], refund: { method: 'contant', reference: '' } })
    expect(shopifyOrderOf(db.data, id)!.kind).toBe('voorraad_retour')
  })

  it('een kassaverkoop van HDB komt één keer in de wachtrij; in de browserversie als testversie', async () => {
    const r = await checkout('hdb')
    expect(r.shopify).toBe('demo')
    const row = shopifyOrderOf(db.data, r.invoiceId)!
    expect(row).toMatchObject({ status: 'demo', complete_order: true, shopify_order_name: '' })
    await sendSaleToShopify(db, r.invoiceId)
    expect(db.data.hdb_shopify_orders.filter((x) => x.invoice_id === r.invoiceId)).toHaveLength(1)
  })

  it('een kassaverkoop van Bella gaat niet naar Shopify', async () => {
    const r = await checkout('bella')
    expect(r.shopify).toBeNull()
    expect(db.data.hdb_shopify_orders).toHaveLength(0)
    await expect(sendSaleToShopify(db, r.invoiceId)).rejects.toThrow(/Alleen kassaverkopen van HDB/)
  })

  it('volgt de instelling: conceptorder laten staan', async () => {
    await saveSettings(db, { hdb_shopify_complete: false })
    expect(shopifyCompletes(db.data.settings[0])).toBe(false)
    const r = await checkout('hdb')
    expect(shopifyOrderOf(db.data, r.invoiceId)!.complete_order).toBe(false)
  })

  it('lukt versturen niet, dan blijft de verkoop staan en is hij mislukt met de melding', async () => {
    db.pushShopifyOrders = async () => { throw new Error('Functie niet bereikbaar') }
    const r = await checkout('hdb')
    expect(r.shopify).toBe('mislukt')
    expect(db.data.invoices.some((i) => i.id === r.invoiceId)).toBe(true)
    expect(shopifyOrderOf(db.data, r.invoiceId)).toMatchObject({ status: 'mislukt', error: 'Functie niet bereikbaar' })
    expect(shopifyBacklog(db.data)).toHaveLength(1)
    // Opnieuw versturen: de opslag zet hem in Shopify (zoals de edge function doet).
    db.pushShopifyOrders = async (ids) => {
      for (const r2 of db.data.hdb_shopify_orders) if (!ids.length || ids.includes(r2.id)) Object.assign(r2, { status: 'aangemaakt', error: '', shopify_draft_name: '#D12', shopify_order_name: '#1188', shopify_order_id: 'gid://shopify/Order/6012345678' })
      return 'sent'
    }
    expect(await pushToShopify(db)).toBe('aangemaakt')
    expect(shopifyBacklog(db.data)).toHaveLength(0)
    const row = shopifyOrderOf(db.data, r.invoiceId)!
    expect(shopifyAdminUrl(row, 'homedecobali.myshopify.com')).toBe('https://admin.shopify.com/store/homedecobali/orders/6012345678')
  })

  it('versturen uit (testperiode): niets naar Shopify; weer aan, dan per factuur alsnog', async () => {
    let pushed = 0
    db.pushShopifyOrders = async () => { pushed++; return 'sent' }
    await saveSettings(db, { hdb_shopify_enabled: false })
    expect(shopifySendingOn(db.data.settings[0])).toBe(false)
    const r = await checkout('hdb')
    expect(r.shopify).toBe('uit')
    expect(db.data.hdb_shopify_orders).toHaveLength(0)
    expect(pushed).toBe(0)
    await expect(sendSaleToShopify(db, r.invoiceId)).rejects.toThrow(/staat uit/)
    await expect(pushToShopify(db)).rejects.toThrow(/staat uit/)
    await saveSettings(db, { hdb_shopify_enabled: true })
    await sendSaleToShopify(db, r.invoiceId)
    expect(shopifyOrderOf(db.data, r.invoiceId)).toBeDefined()
    expect(pushed).toBe(1)
  })

  it('creditfacturen van HDB gaan als retour naar Shopify (opdracht Rick 17 november 2026)', () => {
    expect(goesToShopify({ simplified: true, issuer: 'hdb', kind: 'volledig', credit_of: null })).toBe(true)
    expect(goesToShopify({ simplified: true, issuer: 'hdb', kind: 'creditfactuur', credit_of: 'x' })).toBe(true)
    expect(goesToShopify({ simplified: true, issuer: 'bella', kind: 'creditfactuur', credit_of: 'x' })).toBe(false)
    expect(goesToShopify({ simplified: false, issuer: 'bella', kind: 'volledig', credit_of: null })).toBe(false)
  })

  it('retour van een kassabon van HDB: creditfactuur, voorraad terug en in de wachtrij als retour voor Shopify', async () => {
    let pushed: string[][] = []
    db.pushShopifyOrders = async (ids) => { pushed.push(ids); return 'sent' }
    const r = await checkout('hdb')
    const sale = db.data.invoices.find((i) => i.id === r.invoiceId)!
    const line = db.data.invoice_lines.find((l) => l.invoice_id === sale.id)!
    const shop = db.data.warehouses.find((w) => w.kind === 'winkel')!
    pushed = []
    const id = await createCreditInvoice(db, { invoice_id: sale.id, date: TODAY, reason: 'Retour', lines: [{ invoice_line_id: line.id, qty: 1, return_warehouse_id: shop.id }], refund: { method: 'pin', reference: '' } })
    const row = shopifyOrderOf(db.data, id)!
    expect(row.kind).toBe('retour')
    expect(pushed).toEqual([[row.id]])
    expect(db.data.stock_movements.some((m) => m.kind === 'retour' && m.ref_id === db.data.invoices.find((i) => i.id === id)!.number)).toBe(true)
  })
})

describe('Shopify: retour als terugbetaling (refund)', () => {
  const orderLines = [
    { id: 'L1', variant: { id: 'gid://shopify/ProductVariant/111' }, quantity: 2, refundableQuantity: 2, unfulfilledQuantity: 2 },
    { id: 'L2', variant: { id: 'gid://shopify/ProductVariant/222' }, quantity: 1, refundableQuantity: 1, unfulfilledQuantity: 0 },
  ]
  const transactions = [{ id: 'T1', kind: 'SALE', status: 'SUCCESS', gateway: 'manual', amountSet: { presentmentMoney: { amount: '300.00', currencyCode: 'EUR' } } }]
  const base = { orderId: 'gid://shopify/Order/9', locationId: 'gid://shopify/Location/1', note: refundNote('CRE-FS-HDB-2026-0001', 'FS-HDB-2026-0003', 'Retour'), transactions, orderLines }

  it('artikel terug in voorraad: nog niet afgehandeld = CANCEL, afgehandeld = RETURN, geld terug via de betaling', () => {
    const { input, unmatched } = refundInput({ ...base, amount: 250, lines: [
      { article_number: 'HDB-ACC-1', variant_id: '111', qty: 1, restock: true },
      { article_number: 'HDB-ACC-2', variant_id: '222', qty: 1, restock: true },
    ] })
    expect(unmatched).toEqual([])
    expect(input.refundLineItems).toEqual([
      { lineItemId: 'L1', quantity: 1, restockType: 'CANCEL', locationId: 'gid://shopify/Location/1' },
      { lineItemId: 'L2', quantity: 1, restockType: 'RETURN', locationId: 'gid://shopify/Location/1' },
    ])
    expect(input.transactions).toEqual([{ orderId: 'gid://shopify/Order/9', parentId: 'T1', gateway: 'manual', kind: 'REFUND', amount: '250.00' }])
    expect(input.notify).toBe(false)
  })

  it('geen retour in voorraad: NO_RESTOCK; los artikel alleen bedrag; nooit meer terug dan betaald', () => {
    const { input, unmatched } = refundInput({ ...base, amount: 999, lines: [
      { article_number: 'HDB-ACC-1', variant_id: '111', qty: 2, restock: false },
      { article_number: 'HDB-ACC-9', variant_id: null, qty: 1, restock: false },
      { article_number: 'DIVERSEN', variant_id: null, qty: 1, restock: false },
    ] })
    expect(input.refundLineItems).toEqual([{ lineItemId: 'L1', quantity: 2, restockType: 'NO_RESTOCK' }])
    expect(unmatched).toEqual(['HDB-ACC-9'])
    expect((input.transactions as { amount: string }[])[0].amount).toBe('300.00')
  })

  it('voorraad en retour altijd op Centraal magazijn, niet op de locatie Campoamor (besluit Rick 18 november 2026)', () => {
    expect(returnLocation([{ id: 'B', name: 'Bella Outdoor & Furniture - Campoamor', isActive: true }, { id: 'A', name: 'Centraal magazijn', isActive: true }])).toBe('A')
    expect(returnLocation([{ id: 'A', name: 'Centraal magazijn', isActive: false }, { id: 'B', name: 'Bella Outdoor & Furniture - Campoamor', isActive: true }])).toBe('B')
    expect(returnLocation([])).toBeNull()
  })

  it('herkent een refund die al in Shopify staat aan het nummer van de creditfactuur', () => {
    const refunds = [{ id: 'R1', note: refundNote('CRE-FS-HDB-2026-0001', 'FS-HDB-2026-0003', '') }]
    expect(alreadyRefunded(refunds, 'CRE-FS-HDB-2026-0001')?.id).toBe('R1')
    expect(alreadyRefunded(refunds, 'CRE-FS-HDB-2026-0002')).toBeNull()
  })
})

describe('Shopify: contant alleen voorraad', () => {
  it('telt per variant op, boekt af bij verkoop en bij bij retour; DIVERSEN en losse artikelen niet', () => {
    const lines = [
      { article_number: 'HDB-ACC-1', variant_id: '111', qty: 2 },
      { article_number: 'HDB-ACC-1', variant_id: 'gid://shopify/ProductVariant/111', qty: 1 },
      { article_number: 'HDB-ACC-9', variant_id: null, qty: 1 },
      { article_number: 'DIVERSEN', variant_id: null, qty: 1 },
    ]
    expect(stockPlan(lines, -1)).toEqual({ deltas: [{ variantId: 'gid://shopify/ProductVariant/111', delta: -3 }], unlinked: ['HDB-ACC-9'] })
    expect(stockPlan(lines, 1).deltas).toEqual([{ variantId: 'gid://shopify/ProductVariant/111', delta: 3 }])
  })

  it('past de beschikbare voorraad van de locatie aan, zonder vergelijking met de stand in Shopify', () => {
    const input = adjustInput({ deltas: [{ inventoryItemId: 'gid://shopify/InventoryItem/5', delta: -2 }], locationId: 'gid://shopify/Location/1', sign: -1, reference: stockReference('FS-HDB-2026-0007') })
    expect(input).toEqual({
      name: 'available', reason: 'correction', referenceDocumentUri: 'bellaflow://factuur/FS-HDB-2026-0007',
      changes: [{ inventoryItemId: 'gid://shopify/InventoryItem/5', locationId: 'gid://shopify/Location/1', delta: -2, changeFromQuantity: null }],
    })
    expect(adjustInput({ deltas: [], locationId: 'L', sign: 1, reference: 'x' }).reason).toBe('restock')
  })
})

describe('betaalmethode in Shopify', () => {
  it('één betaalwijze: PIN zonder bedrag (Shopify boekt het openstaande bedrag)', () => {
    expect(manualPayments(sale({ payments: [{ method: 'pin', amount: 248 }] }))).toEqual([{ name: 'PIN', amount: null }])
  })
  it('meer betaalwijzen: per betaalwijze met bedrag, en een samengevoegde terugval', () => {
    const p = manualPayments(sale({ payments: [{ method: 'pin', amount: 200 }, { method: 'contant', amount: 48 }] }))
    expect(p).toEqual([{ name: 'PIN', amount: 200 }, { name: 'Contant', amount: 48 }])
    expect(combinedPayment(p)).toEqual({ name: 'PIN + Contant', amount: null })
  })
  it('zonder betaling geen handmatige betaling', () => {
    expect(manualPayments(sale({ payments: [] }))).toEqual([])
  })
})

describe('betaling vastleggen: wachten zolang Shopify de bestelling nog verwerkt (#HDB26-1885)', () => {
  const busy = 'id: Order is temporarily unavailable to be modified.'
  it('herkent de melding van Shopify', () => {
    expect(isOrderBusy(busy)).toBe(true)
    expect(isOrderBusy('paymentMethodName: Payment provider is not configured on shop.')).toBe(false)
  })
  it('probeert opnieuw tot het lukt', async () => {
    const answers = [busy, busy, '']
    const waits: number[] = []
    const err = await retryWhileBusy(async () => answers.shift()!, async (ms) => { waits.push(ms) }, [10, 20, 30])
    expect(err).toBe('')
    expect(waits).toEqual([10, 20])
  })
  it('stopt meteen bij een andere fout, en na de laatste poging', async () => {
    let n = 0
    expect(await retryWhileBusy(async () => { n++; return 'iets anders' }, async () => {}, [1, 1])).toBe('iets anders')
    expect(n).toBe(1)
    n = 0
    expect(await retryWhileBusy(async () => { n++; throw new Error(busy) }, async () => {}, [1, 1])).toBe(busy)
    expect(n).toBe(3)
  })
})

describe('afhandelen in Shopify: kassaverkoop met pin direct op Afgehandeld (besluit Rick 7 december 2026)', () => {
  type Fo = { id: string; status: string; assignedLocation?: { name: string } }
  /** Nep-Shopify: geeft per oproep de fulfillment orders terug en onthoudt welke zijn afgehandeld. */
  function fake(rounds: Fo[][], create: (id: string) => string = () => '') {
    const created: unknown[] = []
    let loads = 0
    const call = async <T,>(query: string, vars: Record<string, unknown>): Promise<T> => {
      if (query === ORDER_FULFILLMENT_ORDERS) {
        const nodes = rounds[Math.min(loads++, rounds.length - 1)]
        return { order: { fulfillmentOrders: { nodes } } } as T
      }
      if (query === FULFILLMENT_CREATE) {
        const f = vars.fulfillment as ReturnType<typeof fulfillmentInput>
        const id = f.lineItemsByFulfillmentOrder[0].fulfillmentOrderId
        const err = create(id)
        if (!err) created.push(f)
        return { fulfillmentCreate: { fulfillment: err ? null : { id: `F-${id}` }, userErrors: err ? [{ field: ['fulfillment'], message: err }] : [] } } as T
      }
      throw new Error('onbekende oproep')
    }
    return { call, created, loads: () => loads }
  }
  const noWait = async () => {}

  it('zonder tracking en zonder bericht aan de klant', () => {
    expect(fulfillmentInput('gid://shopify/FulfillmentOrder/1')).toEqual({ lineItemsByFulfillmentOrder: [{ fulfillmentOrderId: 'gid://shopify/FulfillmentOrder/1' }], notifyCustomer: false })
  })
  it('één fulfillmentCreate per open fulfillment order, ook los artikel en andere locatie (#HDB26-1886)', async () => {
    const f = fake([[
      { id: 'FO1', status: 'OPEN', assignedLocation: { name: 'Centraal magazijn' } },
      { id: 'FO2', status: 'IN_PROGRESS', assignedLocation: { name: 'Winkel' } },
      { id: 'FO3', status: 'OPEN' },
    ]])
    const r = await fulfillOrder(f.call, 'gid://shopify/Order/9', noWait, [1])
    expect(r).toEqual({ fulfilled: 3, errors: [] })
    expect(f.created.map((x) => (x as ReturnType<typeof fulfillmentInput>).lineItemsByFulfillmentOrder[0].fulfillmentOrderId)).toEqual(['FO1', 'FO2', 'FO3'])
  })
  it('opnieuw versturen: wat al afgehandeld of gesloten is, blijft staan en geeft geen fout', async () => {
    const f = fake([[{ id: 'FO1', status: 'CLOSED' }, { id: 'FO2', status: 'CANCELLED' }, { id: 'FO3', status: 'ON_HOLD' }]])
    expect(await fulfillOrder(f.call, 'O', noWait, [1])).toEqual({ fulfilled: 0, errors: [] })
    expect(f.created).toEqual([])
  })
  it('wacht tot Shopify de fulfillment orders heeft aangemaakt', async () => {
    const waits: number[] = []
    const f = fake([[], [], [{ id: 'FO1', status: 'OPEN' }]])
    const r = await fulfillOrder(f.call, 'O', async (ms) => { waits.push(ms) }, [5, 6, 7])
    expect(r).toEqual({ fulfilled: 1, errors: [] })
    expect(waits).toEqual([5, 6])
  })
  it('probeert opnieuw zolang de bestelling bezig is', async () => {
    let n = 0
    const f = fake([[{ id: 'FO1', status: 'OPEN' }]], () => (n++ < 2 ? 'Order is temporarily unavailable to be modified.' : ''))
    expect(await fulfillOrder(f.call, 'O', noWait, [1, 1, 1])).toEqual({ fulfilled: 1, errors: [] })
    expect(n).toBe(3)
  })
  it('lukt het niet, dan een melding per locatie en geen fout naar boven (verkoop blokkeert niet)', async () => {
    const f = fake([[{ id: 'FO1', status: 'OPEN', assignedLocation: { name: 'Winkel' } }, { id: 'FO2', status: 'OPEN' }]], (id) => (id === 'FO1' ? 'Access denied' : ''))
    expect(await fulfillOrder(f.call, 'O', noWait, [1])).toEqual({ fulfilled: 1, errors: ['Winkel: fulfillment: Access denied'] })
    const never = fake([[]])
    const r = await fulfillOrder(never.call, 'O', noWait, [1, 1])
    expect(r.fulfilled).toBe(0)
    expect(r.errors[0]).toMatch(/temporarily unavailable/)
    expect(never.loads()).toBe(3)
  })
  it('een fout van Shopify (bijv. ontbrekende rechten) wordt een melding, geen crash', async () => {
    const call = async <T,>(): Promise<T> => { throw new Error('Shopify: Access denied for fulfillmentOrders field.') }
    expect(await fulfillOrder(call, 'O', noWait, [1])).toEqual({ fulfilled: 0, errors: ['Shopify: Access denied for fulfillmentOrders field.'] })
  })
})

describe('betaling vastleggen: terugval op Markeren als betaald als Shopify PIN weigert (opdracht Rick 7 december 2026)', () => {
  const order = { id: 'gid://shopify/Order/7', name: '#HDB26-1900' }
  const pin = [{ name: 'PIN', amount: null }]
  const noWait = async () => {}
  const refused = 'paymentMethodName: Payment method not found.'
  /** Nep-Shopify: betaling geeft `payErr` ('' = gelukt, Error = exception); status volgt wat er geboekt is. */
  function fake(o: { payErr?: string | Error; status?: string; canMark?: boolean; markErr?: string | Error } = {}) {
    let status = o.status ?? 'PENDING'
    const calls: string[] = []
    const call = async <T,>(query: string): Promise<T> => {
      if (query === ORDER_MANUAL_PAYMENT) {
        calls.push('pay')
        if (o.payErr instanceof Error) throw o.payErr
        if (!o.payErr) status = 'PAID'
        return { orderCreateManualPayment: { userErrors: o.payErr ? [{ field: null, message: o.payErr }] : [] } } as T
      }
      if (query === ORDER_PAYMENT_STATUS) {
        calls.push('status')
        return { order: { id: order.id, displayFinancialStatus: status, canMarkAsPaid: status !== 'PAID' && (o.canMark ?? true) } } as T
      }
      if (query === ORDER_MARK_AS_PAID) {
        calls.push('mark')
        if (o.markErr instanceof Error) throw o.markErr
        if (o.markErr) return { orderMarkAsPaid: { order: null, userErrors: [{ field: ['id'], message: o.markErr }] } } as T
        status = 'PAID'
        return { orderMarkAsPaid: { order: { id: order.id, displayFinancialStatus: 'PAID' }, userErrors: [] } } as T
      }
      throw new Error('onbekende oproep')
    }
    return { call, calls }
  }

  it('betaling PIN lukt: geen orderMarkAsPaid', async () => {
    const f = fake()
    expect(await recordPayment(f.call, order, pin, 'EUR', noWait, [1])).toEqual({ outcome: 'betaald', note: '' })
    expect(f.calls).toEqual(['pay'])
  })
  it('betaling PIN geweigerd, bestelling open: één keer orderMarkAsPaid en een notitie', async () => {
    const f = fake({ payErr: refused })
    const r = await recordPayment(f.call, order, pin, 'EUR', noWait, [1])
    expect(r.outcome).toBe('terugval')
    expect(r.note).toBe(`Bestelling #HDB26-1900 staat op Betaald, maar Shopify weigerde de betaalnaam PIN (${refused}); betaalmethode staat als manual.`)
    expect(f.calls.filter((c) => c === 'mark')).toHaveLength(1)
    expect(f.calls).toEqual(['pay', 'status', 'mark'])
  })
  it('fout of time-out, maar de bestelling is al betaald: geen orderMarkAsPaid, geen melding', async () => {
    const f = fake({ payErr: new Error('Shopify 504: Gateway Timeout'), status: 'PAID' })
    expect(await recordPayment(f.call, order, pin, 'EUR', noWait, [1])).toEqual({ outcome: 'al_betaald', note: '' })
    expect(f.calls).not.toContain('mark')
  })
  it('beide mislukken: melding met beide redenen', async () => {
    const f = fake({ payErr: refused, markErr: 'Order cannot be marked as paid.' })
    const r = await recordPayment(f.call, order, pin, 'EUR', noWait, [1])
    expect(r.outcome).toBe('mislukt')
    expect(r.note).toContain('staat in Shopify als nog te betalen')
    expect(r.note).toContain(refused)
    expect(r.note).toContain('Order cannot be marked as paid.')
    expect(r.note).toContain('Markeer hem in Shopify zelf als betaald.')
  })
  it('exception in plaats van userErrors: zelfde terugval', async () => {
    const f = fake({ payErr: new Error('Shopify: Invalid payment method name') })
    const r = await recordPayment(f.call, order, pin, 'EUR', noWait, [1])
    expect(r.outcome).toBe('terugval')
    expect(r.note).toContain('Shopify: Invalid payment method name')
    expect(f.calls).toEqual(['pay', 'status', 'mark'])
  })
  it('bezig bij markeren: leest voor elke nieuwe poging opnieuw de status, nooit dubbel geboekt', async () => {
    // Eerste orderMarkAsPaid komt wel door maar geeft "bezig" terug; de nieuwe poging ziet PAID en boekt niet nog eens.
    const f = fake({ payErr: refused })
    let first = true
    const call = async <T,>(query: string): Promise<T> => {
      if (query === ORDER_MARK_AS_PAID && first) {
        first = false
        await f.call(query)
        throw new Error('Order is temporarily unavailable to be modified.')
      }
      return f.call<T>(query)
    }
    const r = await recordPayment(call, order, pin, 'EUR', noWait, [1, 1])
    expect(r.outcome).toBe('terugval')
    expect(f.calls).toEqual(['pay', 'status', 'mark', 'status'])
  })
  it('kan niet als betaald worden gemarkeerd: melding, geen orderMarkAsPaid', async () => {
    const f = fake({ payErr: refused, canMark: false })
    const r = await recordPayment(f.call, order, pin, 'EUR', noWait, [1])
    expect(r.outcome).toBe('mislukt')
    expect(f.calls).not.toContain('mark')
  })
  it('meerdere betaalwijzen zonder Plus: samengevoegde naam in de notitie', async () => {
    const f = fake({ payErr: refused })
    const r = await recordPayment(f.call, order, [{ name: 'PIN', amount: 200 }, { name: 'Contant', amount: 48 }], 'EUR', noWait, [1])
    expect(f.calls).toEqual(['pay', 'pay', 'status', 'mark'])
    expect(r.note).toContain('betaalnaam PIN + Contant')
  })
})
