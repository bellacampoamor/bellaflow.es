// Besluit Rick 1 december 2026: facturen van HomeDecoBali worden verstuurd vanuit HomeDecoBali (Facturatie Agent / DEWI),
// nooit door Bella Flow. Facturen van Bella mailt Bella Flow zoals voorheen.
import { beforeEach, describe, expect, it } from 'vitest'
import { newId } from '../src/data/driver'
import { LocalDriver } from '../src/data/localDriver'
import { seedDemo } from '../src/domain/demo'
import { DUMMY_SKU, type PosLine } from '../src/domain/pos'
import { mailInvoice, posCheckout } from '../src/domain/services'

const TODAY = '2026-12-01'
let db: LocalDriver
let seller = ''
beforeEach(async () => {
  db = new LocalDriver(false)
  await seedDemo(db, TODAY)
  seller = db.data.salespeople[0].id
})

const line = (): PosLine => ({ key: newId(), code: DUMMY_SKU, dummy: true, description: 'Pluma decorativa (verzonnen)', qty: 1, unit_price: 29, discount_pct: 0, vat_rate: 21 })
const checkout = (issuer: 'bella' | 'hdb', method: 'pin' | 'contant') =>
  posCheckout(db, { salesperson_id: seller, customer_id: null, date: TODAY, lines: [line()], payment: { method, reference: '' }, invoiceEmail: 'klant@voorbeeld.test', issuer })
const mailsOf = (invoiceId: string) => db.data.email_outbox.filter((m) => m.kind === 'factuur' && m.invoice_id === invoiceId)

describe('Factuur van HomeDecoBali niet mailen vanuit Bella Flow', () => {
  it('een kassabon van HDB (pin en contant) wordt niet gemaild, ook niet met een adres', async () => {
    for (const method of ['pin', 'contant'] as const) {
      const r = await checkout('hdb', method)
      expect(mailsOf(r.invoiceId)).toHaveLength(0)
    }
  })
  it('handmatig mailen van een HDB-factuur wordt geweigerd', async () => {
    const r = await checkout('hdb', 'pin')
    await expect(mailInvoice(db, r.invoiceId, 'klant@voorbeeld.test')).rejects.toThrow(/HomeDecoBali/)
    expect(mailsOf(r.invoiceId)).toHaveLength(0)
  })
  it('een kassabon van Bella mailt Bella Flow nog wel', async () => {
    const r = await checkout('bella', 'pin')
    expect(mailsOf(r.invoiceId)).toHaveLength(1)
  })
})
