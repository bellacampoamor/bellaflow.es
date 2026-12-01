// Opdracht Rick 1 december 2026: elke afgeronde contante kassabon van HDB en elke credit of retour daarop gaat naar DEWI.
// Pinbonnen niet (die lopen via Shopify). Dezelfde bon nooit twee keer.
import { beforeEach, describe, expect, it } from 'vitest'
import { newId } from '../src/data/driver'
import { LocalDriver } from '../src/data/localDriver'
import { seedDemo } from '../src/domain/demo'
import { dewiPayload, goesToDewi } from '../src/domain/dewi'
import { DUMMY_SKU, type PosLine } from '../src/domain/pos'
import { createCreditInvoice, posCheckout, queueForDewi } from '../src/domain/services'

const TODAY = '2026-12-01'
let db: LocalDriver
let seller = ''
beforeEach(async () => {
  db = new LocalDriver(false)
  await seedDemo(db, TODAY)
  seller = db.data.salespeople[0].id
})

const line = (price: number, qty = 1, discount = 0): PosLine => ({ key: newId(), code: DUMMY_SKU, dummy: true, description: 'Pluma decorativa (verzonnen)', qty, unit_price: price, discount_pct: discount, vat_rate: 21 })
const checkout = (issuer: 'bella' | 'hdb', method: 'pin' | 'contant', lines = [line(29), line(26.5, 2)]) =>
  posCheckout(db, { salesperson_id: seller, customer_id: null, date: TODAY, lines, payment: { method, reference: '' }, issuer })
const rowsOf = (invoiceId: string) => db.data.dewi_receipts.filter((r) => r.invoice_id === invoiceId)

describe('Contante kassabon naar DEWI', () => {
  it('een contante kassabon van HDB gaat één keer naar DEWI, met de juiste JSON', async () => {
    const r = await checkout('hdb', 'contant')
    const rows = rowsOf(r.invoiceId)
    expect(rows).toHaveLength(1)
    expect(rows[0].status).toBe('demo')
    const p = rows[0].payload
    expect(p.number).toMatch(/^FSE-HDB-2026-\d{4}$/)
    expect(p).toMatchObject({ type: 'factura', date: TODAY, credit_for: null, total: 82 })
    expect(p.customer).toEqual({ name: '', nif: '', address1: '', zip: '', city: '', country: '' })
    expect(p.lines.map((l) => [l.quantity, l.unit_price, l.vat_rate])).toEqual([[1, 29, 21], [2, 26.5, 21]])
    expect(p.lines.every((l) => l.sku && l.description)).toBe(true)
    // Nog een keer versturen maakt geen tweede rij.
    await queueForDewi(db, r.invoiceId)
    expect(rowsOf(r.invoiceId)).toHaveLength(1)
  })

  it('pinbonnen en bonnen van Bella gaan niet naar DEWI', async () => {
    const pin = await checkout('hdb', 'pin')
    const bella = await checkout('bella', 'contant')
    expect(rowsOf(pin.invoiceId)).toHaveLength(0)
    expect(rowsOf(bella.invoiceId)).toHaveLength(0)
    expect(await queueForDewi(db, pin.invoiceId)).toBeNull()
  })

  it('prijs per stuk is inclusief IVA en na korting', async () => {
    const r = await checkout('hdb', 'contant', [line(40, 2, 10)])
    const p = rowsOf(r.invoiceId)[0].payload
    expect(p.total).toBe(72)
    expect(p.lines[0]).toMatchObject({ quantity: 2, unit_price: 36 })
  })

  it('een retour op een contante bon gaat als credit, met positieve bedragen en het oorspronkelijke nummer', async () => {
    const r = await checkout('hdb', 'contant')
    const first = db.data.invoice_lines.find((l) => l.invoice_id === r.invoiceId)!
    const creditId = await createCreditInvoice(db, { invoice_id: r.invoiceId, date: TODAY, reason: 'Retour', lines: [{ invoice_line_id: first.id, qty: 1, return_warehouse_id: null }], refund: { method: 'contant', reference: '' } })
    const rows = rowsOf(creditId)
    expect(rows).toHaveLength(1)
    const p = rows[0].payload
    expect(p).toMatchObject({ type: 'credit', credit_for: r.invoiceNumber, total: 29 })
    expect(p.number).toMatch(/^FRS-HDB-2026-\d{4}$/)
    expect(p.lines).toHaveLength(1)
    expect(p.lines[0]).toMatchObject({ quantity: 1, unit_price: 29 })
  })

  it('een retour op een pinbon gaat niet naar DEWI', async () => {
    const r = await checkout('hdb', 'pin')
    const first = db.data.invoice_lines.find((l) => l.invoice_id === r.invoiceId)!
    const creditId = await createCreditInvoice(db, { invoice_id: r.invoiceId, date: TODAY, reason: 'Retour', lines: [{ invoice_line_id: first.id, qty: 1, return_warehouse_id: null }], refund: { method: 'pin', reference: '' } })
    expect(rowsOf(creditId)).toHaveLength(0)
    const inv = db.data.invoices.find((i) => i.id === creditId)!
    expect(goesToDewi(db.data, inv)).toBe(false)
  })

  it('een echte klant komt mee in de JSON', async () => {
    const r = await checkout('hdb', 'contant')
    const inv = db.data.invoices.find((i) => i.id === r.invoiceId)!
    const c = db.data.customers.find((x) => x.notes !== 'Vaste klant voor kassaverkopen zonder klantgegevens (Bella Flow).')!
    const p = dewiPayload({ ...db.data, invoices: [{ ...inv, customer_id: c.id }] }, { ...inv, customer_id: c.id })
    expect(p.customer.name).toBe(c.company || c.name)
    expect(p.customer.zip).toBe(c.postal_code)
  })
})
