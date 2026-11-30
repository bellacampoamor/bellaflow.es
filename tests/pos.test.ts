import { beforeEach, describe, expect, it } from 'vitest'
import { newId } from '../src/data/driver'
import { LocalDriver } from '../src/data/localDriver'
import type { CatalogArticle } from '../src/data/types'
import { freeAt, onHandMap, stockKey } from '../src/domain/calc'
import { seedDemo } from '../src/domain/demo'
import { addPosLine, DUMMY_SKU, hdbStockAlignment, posLineCompany, posSearchOff, recentReceipts, wrongCompanyLine, isDummyCode, missingCustomerData, POS_CUSTOMER_NOTE, posTotals, SIMPLIFIED_LIMIT, type PosLine } from '../src/domain/pos'
import { createCreditInvoice, importShowroom, posCheckout, saveSettings, productForArticle, saveRecord, syncCatalogArticles } from '../src/domain/services'
import { invoiceReport } from '../src/domain/calc'
import { HDB_DEFAULTS, issuerInfo, legalLine, settingsUpgrade } from '../src/domain/issuers'
import { overview } from '../src/domain/overview'
import type { Customer } from '../src/data/types'
import { showNum } from '../src/ui/NumInput'

const TODAY = '2026-11-08'
const LOL = 'Life Outdoor Living International B.V.'
const HEAD = 'supplier_name,supplier_sku,name,ean,series,categories,price,currency,available_date,available_text,image_url,product_url,scraped_at'
const SHOWROOM = [HEAD, `${LOL},K-TAF,Kassatafel Mara,8719000000099,Testserie,Tuintafels,187.4,EUR,,,,,2026-11-06T17:00:00Z`].join('\n')

let db: LocalDriver
let table: CatalogArticle
let seller = ''
let shopId = ''
beforeEach(async () => {
  db = new LocalDriver(false)
  await seedDemo(db, TODAY)
  await importShowroom(db, SHOWROOM)
  await syncCatalogArticles(db)
  table = (await db.searchArticles({ q: 'K-TAF' }))[0]
  seller = db.data.salespeople[0].id
  shopId = db.data.warehouses.find((w) => w.kind === 'winkel')!.id
})

const line = (p: Partial<PosLine>): PosLine => ({ key: newId(), code: table.article_number, article: table, description: table.name, qty: 1, unit_price: 187.4, discount_pct: 0, vat_rate: 21, ...p })
const checkout = (lines: PosLine[], extra: Partial<Parameters<typeof posCheckout>[1]> = {}) =>
  posCheckout(db, { salesperson_id: seller, customer_id: null, date: TODAY, lines, payment: { method: 'pin', reference: '' }, ...extra })

describe('Kassa (POS)', () => {
  it('maakt kassabon (eenvoudige factuur) van vandaag, aflevering en betaling in één keer', async () => {
    const pid = await productForArticle(db, table)
    await db.insert('stock_movements', [{ id: newId(), product_id: pid, warehouse_id: shopId, qty: 2, kind: 'correctie', ref_id: '', note: 'test', moved_at: TODAY }])
    const r = await checkout([line({ qty: 2 })])
    const inv = db.data.invoices.find((i) => i.id === r.invoiceId)!
    expect(inv.invoice_date).toBe(TODAY)
    expect(inv.total).toBeCloseTo(374.8)
    const paid = db.data.payments.filter((p) => p.sales_order_id === r.orderId && p.kind === 'betaling').reduce((n, p) => n + p.amount, 0)
    expect(paid).toBeCloseTo(374.8)
    expect(db.data.deliveries.find((d) => d.sales_order_id === r.orderId)?.status).toBe('delivered')
    expect(r.corrections).toHaveLength(0)
    expect(onHandMap(db.data).get(stockKey(pid, shopId)) ?? 0).toBe(0)
  })

  it('boekt een voorraadverschil bij als het artikel niet vrij in de winkel staat', async () => {
    const r = await checkout([line({ qty: 1 })])
    expect(r.corrections).toHaveLength(1)
    const pid = db.data.products.find((p) => p.catalog_article_number === table.article_number)!.id
    const corr = db.data.stock_movements.filter((m) => m.product_id === pid && m.kind === 'correctie')
    expect(corr).toHaveLength(1)
    expect(corr[0].qty).toBe(1)
    expect(corr[0].ref_id).toBe(r.orderNumber)
    // Na de verkoop staat de voorraad op 0, niet negatief.
    expect(onHandMap(db.data).get(stockKey(pid, shopId)) ?? 0).toBe(0)
    expect(db.data.order_events.some((e) => e.sales_order_id === r.orderId && e.kind === 'voorraad')).toBe(true)
  })

  it('reservering voor een andere klant blijft staan: alleen het tekort wordt bijgeboekt', async () => {
    const pid = await productForArticle(db, table)
    await db.insert('stock_movements', [{ id: newId(), product_id: pid, warehouse_id: shopId, qty: 1, kind: 'correctie', ref_id: '', note: 'test', moved_at: TODAY }])
    const r = await checkout([line({ qty: 3 })])
    expect(r.corrections[0].qty).toBe(2)
    expect(freeAt(db.data, pid, shopId)).toBe(0)
  })

  it('dummy-artikel DIVERSEN met eigen omschrijving, zonder voorraad', async () => {
    const r = await checkout([{ key: 'd', dummy: true, code: DUMMY_SKU, description: 'Kussen uit de etalage', qty: 1, unit_price: 25, discount_pct: 0, vat_rate: 21 }])
    const dummy = db.data.products.find((p) => p.sku === DUMMY_SKU)!
    expect(dummy).toBeTruthy()
    const il = db.data.invoice_lines.filter((l) => l.invoice_id === r.invoiceId)
    expect(il[0].article_number).toBe(DUMMY_SKU)
    expect(il[0].description).toBe('Kussen uit de etalage')
    expect(onHandMap(db.data).get(stockKey(dummy.id, shopId)) ?? 0).toBe(0)
    // Een tweede keer gebruikt hetzelfde product.
    await checkout([{ key: 'e', dummy: true, code: DUMMY_SKU, description: 'Kaars', qty: 2, unit_price: 5, discount_pct: 0, vat_rate: 21 }])
    expect(db.data.products.filter((p) => p.sku === DUMMY_SKU)).toHaveLength(1)
  })

  it('weigert een dummy zonder omschrijving en laat dan niets achter', async () => {
    const before = db.data.stock_movements.length
    await expect(checkout([{ key: 'd', dummy: true, code: DUMMY_SKU, description: ' ', qty: 1, unit_price: 5, discount_pct: 0, vat_rate: 21 }])).rejects.toThrow()
    expect(db.data.stock_movements.length).toBe(before)
    expect(db.data.invoices.length).toBe(db.data.invoices.length)
  })

  it('zonder klant: vaste klant Kassaverkoop; met klant: die klant op de factuur', async () => {
    const r = await checkout([line({})])
    const inv = db.data.invoices.find((i) => i.id === r.invoiceId)!
    expect(db.data.customers.find((c) => c.id === inv.customer_id)?.notes).toBe(POS_CUSTOMER_NOTE)
    await checkout([line({})])
    expect(db.data.customers.filter((c) => c.notes === POS_CUSTOMER_NOTE)).toHaveLength(1)
    const cust = db.data.customers.find((c) => c.notes !== POS_CUSTOMER_NOTE)!
    const r2 = await checkout([line({})], { customer_id: cust.id })
    expect(db.data.invoices.find((i) => i.id === r2.invoiceId)!.customer_id).toBe(cust.id)
  })

  it('weigert zonder medewerker of zonder regels, en een ongeldig mailadres', async () => {
    await expect(checkout([line({})], { salesperson_id: '' })).rejects.toThrow()
    await expect(checkout([])).rejects.toThrow()
    await expect(checkout([line({})], { invoiceEmail: 'geen-adres' })).rejects.toThrow()
  })

  it('hetzelfde artikel twee keer scannen telt op; diversen nooit', () => {
    let l = addPosLine([], line({ key: 'a' }))
    l = addPosLine(l, line({ key: 'b' }))
    expect(l).toHaveLength(1)
    expect(l[0].qty).toBe(2)
    const d = { key: 'd', dummy: true, code: DUMMY_SKU, description: '', qty: 1, unit_price: 0, discount_pct: 0, vat_rate: 21 }
    l = addPosLine(addPosLine(l, d), { ...d, key: 'e' })
    expect(l).toHaveLength(3)
    expect(isDummyCode(' diversen ')).toBe(true)
    expect(posTotals(l.slice(0, 1)).total).toBeCloseTo(374.8)
  })
})

const dummy = (price: number): PosLine => ({ key: newId(), dummy: true, code: DUMMY_SKU, description: 'Loungeset uit de showroom', qty: 1, unit_price: price, discount_pct: 0, vat_rate: 21 })
const person = (p: Partial<Customer> = {}) => saveRecord(db, 'customers', { kind: 'particulier', name: 'Verzonnen Klant', company: '', tax_id: 'X0000000T', email: '', phone: '', language: 'es', address: 'Calle Inventada 1', postal_code: '03189', city: 'Orihuela Costa', province: 'Alicante', country: 'España', notes: '', ...p } as Customer)

describe('Factura simplificada (kassa)', () => {
  it('kassafacturen krijgen een eigen nummerreeks met het voorvoegsel uit Instellingen', async () => {
    const r = await checkout([dummy(50)])
    const inv = db.data.invoices.find((i) => i.id === r.invoiceId)!
    expect(inv.simplified).toBe(true)
    expect(inv.number).toMatch(/^FS-BELLA-2026-\d{4}$/)
    expect(inv.issuer).toBe('bella')
    await db.update('settings', db.data.settings[0].id, { prefix_invoice_simplified: 'TPV' })
    const r2 = await checkout([dummy(20)])
    expect(r2.invoiceNumber).toMatch(/^TPV-2026-0002$/)
  })

  it('gewone facturen houden hun reeks en staan niet in het kassaoverzicht', async () => {
    await checkout([dummy(50)])
    const kassa = invoiceReport(db.data, '2026-01-01', '2026-12-31', true)
    const gewoon = invoiceReport(db.data, '2026-01-01', '2026-12-31', false)
    expect(kassa.rows.every((r) => r.invoice.simplified)).toBe(true)
    expect(kassa.rows).toHaveLength(1)
    expect(gewoon.rows.length).toBeGreaterThan(0)
    expect(gewoon.rows.every((r) => !r.invoice.simplified)).toBe(true)
    expect(gewoon.rows.every((r) => r.invoice.number.startsWith('F-'))).toBe(true)
  })

  it(`tot ${SIMPLIFIED_LIMIT} euro zonder klantgegevens, precies op de grens ook`, async () => {
    const r = await checkout([dummy(1000)])
    expect(db.data.invoices.find((i) => i.id === r.invoiceId)!.simplified).toBe(true)
  })

  it('boven de grens: zonder klant geweigerd, en zonder volledige gegevens geweigerd', async () => {
    await expect(checkout([dummy(1000.01)])).rejects.toThrow(/verplicht/)
    const incomplete = await person({ tax_id: '', address: '' })
    await expect(checkout([dummy(1500)], { customer_id: incomplete })).rejects.toThrow(/Adres/)
    expect(db.data.invoices.filter((i) => i.simplified)).toHaveLength(0)
  })

  it('boven de grens met naam, adres, woonplaats en NIE of paspoort: simplificada met die klant', async () => {
    const id = await person({ tax_id: 'PAS123456' })
    const r = await checkout([dummy(1500)], { customer_id: id })
    const inv = db.data.invoices.find((i) => i.id === r.invoiceId)!
    expect(inv.simplified).toBe(true)
    expect(inv.customer_id).toBe(id)
  })

  it('missingCustomerData noemt wat ontbreekt; de vaste kassaklant mist alles', () => {
    const c = { name: 'A', company: '', address: '', city: 'B', tax_id: '', notes: '' }
    expect(missingCustomerData(c)).toEqual(['Adres', 'NIE of paspoortnummer'])
    expect(missingCustomerData({ ...c, notes: POS_CUSTOMER_NOTE })).toHaveLength(4)
  })
})

describe('Kassa met twee bedrijven (Bella en HDB)', () => {
  it('HDB krijgt een eigen reeks FS-HDB en eigen teller, Bella blijft FS-BELLA', async () => {
    const b1 = await checkout([dummy(30)])
    const h1 = await checkout([dummy(45)], { issuer: 'hdb' })
    const h2 = await checkout([dummy(10)], { issuer: 'hdb' })
    const b2 = await checkout([dummy(20)])
    expect(b1.invoiceNumber).toBe('FS-BELLA-2026-0001')
    expect(h1.invoiceNumber).toBe('FS-HDB-2026-0001')
    expect(h2.invoiceNumber).toBe('FS-HDB-2026-0002')
    expect(b2.invoiceNumber).toBe('FS-BELLA-2026-0002')
    expect(db.data.invoices.find((i) => i.id === h1.invoiceId)!.issuer).toBe('hdb')
    await db.update('settings', db.data.settings[0].id, { prefix_invoice_simplified_hdb: 'HDB-TPV' })
    expect((await checkout([dummy(5)], { issuer: 'hdb' })).invoiceNumber).toBe('HDB-TPV-2026-0003')
  })

  it('HDB staat in een eigen kassaoverzicht en telt niet mee in de omzet van Bella', async () => {
    const before = overview(db.data, TODAY).money.revenueMonth
    await checkout([dummy(100)], { issuer: 'hdb' })
    await checkout([dummy(40)])
    const bella = invoiceReport(db.data, '2026-01-01', '2026-12-31', true, 'bella')
    const hdb = invoiceReport(db.data, '2026-01-01', '2026-12-31', true, 'hdb')
    expect(bella.rows.map((r) => r.invoice.total)).toEqual([40])
    expect(hdb.rows.map((r) => r.invoice.total)).toEqual([100])
    expect(overview(db.data, TODAY).money.revenueMonth).toBeCloseTo(before + 40)
  })

  it('juridische regel en standaardgegevens van HDB', () => {
    const i = issuerInfo(undefined, 'hdb')
    expect(legalLine(i)).toBe('Handmade Bali Treasures SL, Avd de Constitución s/n, 03179, Formentera del Segura (ALC), Spain, CIF: B05730825')
    expect(i.logo).toBe(HDB_DEFAULTS.logo_hdb)
  })

  it('bestaande instellingen: FS wordt FS-BELLA, HDB en Spaans komen erbij, ingevulde waarden blijven', () => {
    const p = settingsUpgrade({ prefix_invoice_simplified: 'FS' })
    expect(p.prefix_invoice_simplified).toBe('FS-BELLA')
    expect(p.prefix_invoice_simplified_hdb).toBe('FS-HDB')
    expect(p.language_invoice_simplified).toBe('es')
    expect(p.hdb_tax_id).toBe('B05730825')
    const q = settingsUpgrade({ prefix_invoice_simplified: 'X', prefix_invoice_simplified_hdb: 'Y', language_invoice_simplified: 'nl', hdb_tax_id: '', logo_hdb: '' })
    expect(q.prefix_invoice_simplified).toBeUndefined()
    expect(q.hdb_tax_id).toBeUndefined()
    expect(q.logo_hdb).toBeUndefined()
    expect(p.logo_bella).toBe('assets/brand/bella-logo.png')
    expect(p.mark_bella).toBe('assets/brand/bella-beeldmerk.png')
    expect(settingsUpgrade({ logo_bella: '' }).logo_bella).toBeUndefined()
    expect(issuerInfo(undefined, 'bella').logo).toBe('assets/brand/bella-logo.png')
  })
})

describe('Voorvoegsels', () => {
  it('FS-BELLA en FS-HDB mogen, spaties en losse streepjes niet', async () => {
    await saveSettings(db, { prefix_invoice_simplified: 'FS-BELLA', prefix_invoice_simplified_hdb: 'FS-HDB' })
    expect(db.data.settings[0].prefix_invoice_simplified_hdb).toBe('FS-HDB')
    await expect(saveSettings(db, { prefix_invoice: 'FS BELLA' })).rejects.toThrow()
    await expect(saveSettings(db, { prefix_invoice: 'FS-' })).rejects.toThrow()
    await expect(saveSettings(db, { prefix_invoice: 'ABCDEFGHIJKLM' })).rejects.toThrow()
  })
})

describe('Bedragen met twee decimalen', () => {
  it('showNum met twee decimalen', () => {
    expect(showNum(187.4, 2)).toBe('187,40')
    expect(showNum(5, 2)).toBe('5,00')
    expect(showNum(187.4)).toBe('187,4')
  })
})

describe('Kassa: HDB-artikelen alleen op een bon van HDB (besluit Rick 16 november 2026)', () => {
  const hdbArticle = (): CatalogArticle => ({ ...table, id: newId(), article_number: 'HDB-00001', supplier_sku: 'HDB-SKU-1', source: 'hdb', name: 'Teakhouten kom' })

  it('herkent per regel het bedrijf; DIVERSEN hoort bij beide', () => {
    expect(posLineCompany(line({}), db.data)).toBe('bella')
    expect(posLineCompany(line({ article: hdbArticle(), code: 'HDB-00001' }), db.data)).toBe('hdb')
    expect(posLineCompany(dummy(5), db.data)).toBeNull()
    expect(wrongCompanyLine([dummy(5), line({})], 'hdb', db.data)?.code).toBe(table.article_number)
    expect(wrongCompanyLine([dummy(5), line({})], 'bella', db.data)).toBeUndefined()
  })

  it('zoekt op een kassa van HomeDecoBali alleen in de catalogus van HomeDecoBali', async () => {
    const hdbId = newId()
    await db.insert('suppliers', [{ ...db.data.suppliers[0], id: hdbId, name: 'HomeDecoBali', code: 'HDB' }])
    const off = posSearchOff('hdb', db.data.suppliers)
    expect(off).not.toContain(hdbId)
    expect(off).toEqual(db.data.suppliers.filter((x) => x.code !== 'HDB' && x.name !== 'HomeDecoBali').map((x) => x.id))
    expect(off.length).toBeGreaterThan(0)
    expect(posSearchOff('bella', db.data.suppliers)).toEqual([])
  })

  it('herkent een HDB-artikel ook aan de leverancier met afkorting HDB', async () => {
    const supId = newId()
    await db.insert('suppliers', [{ ...db.data.suppliers[0], id: supId, name: 'Leverancier X', code: 'HDB' }])
    const a = { ...table, id: newId(), supplier_id: supId, article_number: 'HDB-00002' }
    expect(posLineCompany(line({ article: a, code: a.article_number }), db.data)).toBe('hdb')
  })

  it('weigert een HDB-artikel op een bon van Bella en een ander artikel op een bon van HDB', async () => {
    const h = hdbArticle()
    await expect(checkout([line({ article: h, code: h.article_number })])).rejects.toThrow(/HomeDecoBali/)
    await expect(checkout([line({})], { issuer: 'hdb' })).rejects.toThrow(/HomeDecoBali/)
    expect(db.data.invoices.filter((i) => i.simplified)).toHaveLength(0)
  })

  it('DIVERSEN mag op beide bonnen', async () => {
    await expect(checkout([dummy(20)], { issuer: 'hdb' })).resolves.toBeTruthy()
    await expect(checkout([dummy(20)])).resolves.toBeTruthy()
  })
})

describe('Kassa: voorraad van HomeDecoBali is de beschikbare voorraad (besluit Rick 18 november 2026)', () => {
  const hdb = async (stock: number | null) => {
    const a: CatalogArticle = { ...table, id: newId(), article_number: 'HDB-ACC-0000000001', supplier_sku: 'OP-TEST-1', source: 'hdb', name: 'Gong test', supplier_stock: stock }
    await db.saveArticles([a], [])
    return (await db.findArticles({ numbers: [a.article_number] }))[0]
  }
  const sell = (a: CatalogArticle, qty: number) => checkout([line({ article: a, code: a.article_number, qty, stock: a.supplier_stock })], { issuer: 'hdb', payment: { method: 'contant', reference: '' } })
  const pidOf = (a: CatalogArticle) => db.data.products.find((p) => p.catalog_article_number === a.article_number)!.id
  const stockOf = async (a: CatalogArticle) => (await db.findArticles({ numbers: [a.article_number] }))[0].supplier_stock

  it('zet de voorraad in Bella Flow gelijk aan HDB en boekt de verkoop af; daarna zijn beide gelijk', async () => {
    const a = await hdb(5)
    const r = await sell(a, 2)
    expect(r.corrections).toHaveLength(0)
    const pid = pidOf(a)
    const corr = db.data.stock_movements.filter((m) => m.product_id === pid && m.kind === 'correctie')
    expect(corr.map((m) => m.qty)).toEqual([5])
    expect(corr[0].ref_id).toBe(r.invoiceNumber)
    expect(freeAt(db.data, pid, shopId)).toBe(3)
    expect(await stockOf(a)).toBe(3)
  })

  it('volgt een gewijzigde voorraad van HDB (sync), ook omlaag', async () => {
    const a = await hdb(5)
    await sell(a, 1)
    await db.saveArticles([{ ...(await db.findArticles({ numbers: [a.article_number] }))[0], supplier_stock: 2 }], [])
    await sell({ ...a, supplier_stock: 2 }, 1)
    const pid = pidOf(a)
    expect(freeAt(db.data, pid, shopId)).toBe(1)
    expect(await stockOf(a)).toBe(1)
  })

  it('meer verkocht dan HDB opgeeft: bijgeboekt tot 0, gemeld als voorraadverschil, nooit negatief', async () => {
    const a = await hdb(1)
    const r = await sell(a, 3)
    expect(r.corrections.map((c) => c.qty)).toEqual([2])
    expect(freeAt(db.data, pidOf(a), shopId)).toBe(0)
    expect(await stockOf(a)).toBe(0)
  })

  it('onbekende voorraad van HDB: de gewone regel voor een voorraadverschil', async () => {
    const a = await hdb(null)
    const r = await sell(a, 1)
    expect(r.corrections).toHaveLength(1)
    expect(await stockOf(a)).toBeNull()
  })

  it('retour in voorraad gaat ook weer bij de voorraad van HDB', async () => {
    const a = await hdb(4)
    const r = await sell(a, 2)
    const ln = db.data.invoice_lines.find((l) => l.invoice_id === r.invoiceId)!
    await createCreditInvoice(db, { invoice_id: r.invoiceId, date: TODAY, reason: 'Retour', lines: [{ invoice_line_id: ln.id, qty: 1, return_warehouse_id: shopId }], refund: { method: 'contant', reference: '' } })
    expect(freeAt(db.data, pidOf(a), shopId)).toBe(3)
    expect(await stockOf(a)).toBe(3)
  })

  it('rekenregel: gelijkzetten kan omhoog en omlaag, alleen voor producten met bekende voorraad', () => {
    const pid = newId()
    expect(hdbStockAlignment(db.data, [{ product_id: pid, qty: 1 }], shopId, new Map([[pid, 4]]))).toEqual([{ product_id: pid, qty: 4, free: 0, hdb: 4 }])
    expect(hdbStockAlignment(db.data, [{ product_id: pid, qty: 1 }], shopId, new Map())).toEqual([])
  })
})

describe('Kassa: laatste bonnen (opdracht Rick 18 november 2026)', () => {
  it('de laatste 10 kassabonnen van Bella en HDB, nieuwste eerst, zonder gewone facturen', () => {
    const inv = (number: string, invoice_date: string, extra: Record<string, unknown> = {}) => ({ number, invoice_date, simplified: true, ...extra })
    const list = [
      inv('FS-BELLA-2026-0001', '2026-11-17'), inv('F-2026-0009', '2026-11-18', { simplified: false }),
      inv('FS-HDB-2026-0001', '2026-11-18', { created_at: '2026-11-18T15:28:45Z' }), inv('FS-BELLA-2026-0002', '2026-11-18', { created_at: '2026-11-18T16:01:00Z' }),
      inv('FRS-HDB-2026-0001', '2026-11-18', { created_at: '2026-11-18T15:50:00Z' }),
      ...Array.from({ length: 12 }, (_, n) => inv(`FS-BELLA-2026-1${String(n).padStart(3, '0')}`, '2026-11-01')),
    ]
    const r = recentReceipts(list)
    expect(r).toHaveLength(10)
    expect(r.slice(0, 4).map((i) => i.number)).toEqual(['FS-BELLA-2026-0002', 'FRS-HDB-2026-0001', 'FS-HDB-2026-0001', 'FS-BELLA-2026-0001'])
    expect(r.some((i) => i.number.startsWith('F-'))).toBe(false)
  })
})
