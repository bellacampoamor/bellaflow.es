// Besluit Rick 28 november 2026 (hdb_sku op het product vult de database, migratie 20261128120000): op de kassabon ook het artikelnummer van HomeDecoBali (bijv. LI26010081), en onder
// Rapportage Kassacontrole: per bon, met pin en contant, per dag, week of van t/m (besluit Rick 28 november 2026). Voorbeeldgegevens zijn verzonnen.
import { describe, expect, it } from 'vitest'
import type { Invoice, InvoiceLine, Product, Snapshot } from '../src/data/types'
import { paymentControl, periodRange } from '../src/domain/calc'
import { hdbSku, receiptLines } from '../src/domain/receipt'

const product = (p: Partial<Product>): Product => ({
  id: 'p', sku: '', name: '', collection: '', category: '', material: '', color: '', dimensions: '', weight_kg: 0, colli: 1, purchase_price: 0,
  sale_price: 0, vat_rate: 21, supplier_id: null, min_stock: 0, is_active: true, volume_m3: 0, ...p,
})
const invoice = (i: Partial<Invoice>): Invoice => ({
  id: 'i', number: '', sales_order_id: '', customer_id: '', kind: 'volledig', invoice_date: '2026-11-28', due_date: '2026-11-28',
  base_amount: 0, vat_amount: 0, total: 0, deposit_settled: 0, language: 'es', ...i,
})
const line = (l: Partial<InvoiceLine>): InvoiceLine => ({
  id: 'l', invoice_id: 'i', delivery_line_id: null, article_number: '', description: '', qty: 1, unit_price: 0, discount_pct: 0, vat_rate: 21, line_total: 0, ...l,
})
const snap = (x: Partial<Snapshot>) => ({ invoices: [], invoice_lines: [], products: [], sales_order_lines: [], delivery_lines: [], payments: [], customers: [], ...x }) as unknown as Snapshot

describe('Artikelnummer van HDB op de kassabon', () => {
  it('het deel voor het streepje van het artikelnummer van de leverancier', () => {
    expect(hdbSku('LI26010081')).toBe('LI26010081')
    expect(hdbSku('DE24010052-55511600726342')).toBe('DE24010052')
    expect(hdbSku('')).toBeNull()
    expect(hdbSku(null)).toBeNull()
  })
  it('op de bon onder het eigen artikelnummer; zonder HDB-nummer niets extra', () => {
    const l = { article_number: 'HDB-VER-0000000001', description: 'Lamp (verzonnen)', qty: 1, unit_price: 199, discount_pct: 0, vat_rate: 21, line_total: 199 }
    expect(receiptLines([{ ...l, hdb_sku: 'LI26010081' }], (n) => n.toFixed(2))[0]).toMatchObject({ code: 'HDB-VER-0000000001', hdb: 'LI26010081' })
    expect(receiptLines([l], (n) => n.toFixed(2))[0].hdb).toBe('')
  })
})

describe('Kassacontrole: per bon, met pin en contant', () => {
  const s = snap({
    products: [product({ id: 'p1', sku: 'HDB-VER-0000000001', hdb_sku: 'LI26010081' }), product({ id: 'p2', sku: 'LOL-STO-0000000001' })],
    invoices: [
      invoice({ id: 'i1', number: 'FS-HDB-2026-0001', invoice_date: '2026-11-28', issuer: 'hdb', simplified: true, total: 242, base_amount: 200, vat_amount: 42 }),
      invoice({ id: 'i2', number: 'F-2026-0001', invoice_date: '2026-11-27', total: 90 }),
      invoice({ id: 'i3', number: 'FS-HDB-2026-0002', invoice_date: '2026-11-24', issuer: 'hdb', simplified: true, total: 121 }),
      invoice({ id: 'i4', number: 'FS-HDB-2026-0003', invoice_date: '2026-11-20', issuer: 'hdb', simplified: true, total: 50 }),
    ],
    invoice_lines: [
      line({ id: 'l1', invoice_id: 'i1', article_number: 'HDB-VER-0000000001', description: 'Lamp', qty: 2, unit_price: 121, line_total: 242 }),
      line({ id: 'l2', invoice_id: 'i2', article_number: 'LOL-STO-0000000001', description: 'Stoel', qty: 1, unit_price: 100, discount_pct: 10, line_total: 90 }),
      line({ id: 'l3', invoice_id: 'i3', article_number: 'HDB-VER-0000000001', description: 'Lamp', qty: 1, unit_price: 121, line_total: 121 }),
    ],
    payments: [
      { id: 'b1', sales_order_id: '', invoice_id: 'i1', kind: 'betaling', method: 'pin', amount: 242, paid_at: '2026-11-28', reference: '' },
      { id: 'b3', sales_order_id: '', invoice_id: 'i3', kind: 'betaling', method: 'contant', amount: 121, paid_at: '2026-11-24', reference: '' },
    ],
    customers: [],
  })
  it('periode: vandaag en deze week (vanaf maandag)', () => {
    expect(periodRange('dag', '2026-11-28')).toEqual({ from: '2026-11-28', to: '2026-11-28' })
    expect(periodRange('week', '2026-11-28')).toEqual({ from: '2026-11-23', to: '2026-11-28' })
    expect(periodRange('week', '2026-11-23')).toEqual({ from: '2026-11-23', to: '2026-11-23' })
    expect(periodRange('week', '2026-12-01')).toEqual({ from: '2026-11-30', to: '2026-12-01' })
  })
  it('elke bon en factuur in de periode, op datum, met pin, contant en open', () => {
    const r = paymentControl(s, '2026-11-23', '2026-11-28')
    expect(r.rows.map((x) => x.invoice.number)).toEqual(['FS-HDB-2026-0002', 'F-2026-0001', 'FS-HDB-2026-0001'])
    expect(r.rows[2]).toMatchObject({ pin: 242, contant: 0, open: 0 })
    expect(r.rows[1]).toMatchObject({ pin: 0, contant: 0, open: 90 })
    expect(r).toMatchObject({ pin: 242, contant: 121, open: 90, total: 453 })
  })
  it('regels van de bon met het artikelnummer van HDB', () => {
    const r = paymentControl(s, '2026-11-28', '2026-11-28')
    expect(r.rows[0].lines).toHaveLength(1)
    expect(r.rows[0].lines[0]).toMatchObject({ article_number: 'HDB-VER-0000000001', hdb_sku: 'LI26010081', qty: 2, total: 242 })
  })
  it('filter op bedrijf en betaalwijze', () => {
    expect(paymentControl(s, '2026-11-01', '2026-11-28', 'hdb', 'pin').rows.map((x) => x.invoice.number)).toEqual(['FS-HDB-2026-0001'])
    expect(paymentControl(s, '2026-11-01', '2026-11-28', 'hdb', 'contant').rows.map((x) => x.invoice.number)).toEqual(['FS-HDB-2026-0002'])
    expect(paymentControl(s, '2026-11-01', '2026-11-28', 'hdb', 'open').rows.map((x) => x.invoice.number)).toEqual(['FS-HDB-2026-0003'])
    expect(paymentControl(s, '2026-11-01', '2026-11-28', 'bella').rows.map((x) => x.invoice.number)).toEqual(['F-2026-0001'])
  })
})
