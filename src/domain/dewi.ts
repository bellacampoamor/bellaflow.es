// Contante kassabonnen van HDB naar DEWI (opdracht Rick 1 december 2026).
// DEWI (de agent van HomeDecoBali in n8n) maakt van elke contante bon een pdf en mailt die naar de administratie.
// Pinbonnen gaan niet: die lopen al via Shopify. Per bon één rij in dewi_receipts met de JSON die DEWI krijgt;
// de edge function hdb-dewi verstuurt hem, met de sleutel als secret (niet in de code).
import type { DewiReceipt, Invoice, InvoiceLine, Snapshot } from '../data/types'
import { round2 } from './calc'
import { isCredit } from './credit'
import { POS_CUSTOMER_NOTE } from './pos'
import { spanishLine } from './receipt'
import { hiddenBrands, hideBrands } from './brands'
import { paidCashOnly } from './shopify'

export type DewiType = 'factura' | 'credit'

/** Wat DEWI per bon verwacht. Bedragen altijd positief; bij een credit maakt DEWI ze zelf negatief. */
export interface DewiPayload {
  number: string
  type: DewiType
  date: string
  /** Bij een credit: het nummer van de oorspronkelijke bon. */
  credit_for: string | null
  total: number
  customer: { name: string; nif: string; address1: string; zip: string; city: string; country: string }
  /** unit_price inclusief IVA; sku is het artikelnummer van HDB (Ref. HDB). */
  lines: { sku: string; description: string; quantity: number; unit_price: number; vat_rate: number }[]
}

type S = Pick<Snapshot, 'invoices' | 'invoice_lines' | 'payments' | 'customers' | 'products' | 'delivery_lines' | 'sales_order_lines'> & Partial<Pick<Snapshot, 'settings'>>

/**
 * Gaat deze bon naar DEWI? Alleen kassabonnen (eenvoudige facturen) van HDB:
 * - verkoop: volledig contant betaald;
 * - credit of retour: op een kassabon die volledig contant betaald is.
 */
export function goesToDewi(s: Pick<Snapshot, 'invoices' | 'payments'>, inv: Pick<Invoice, 'id' | 'simplified' | 'issuer' | 'kind' | 'credit_of'>) {
  if (!inv.simplified || inv.issuer !== 'hdb') return false
  if (!isCredit(inv)) return paidCashOnly(s.payments, inv.id)
  return !!inv.credit_of && paidCashOnly(s.payments, inv.credit_of)
}

function productOfLine(s: S, l: InvoiceLine) {
  const viaDelivery = s.sales_order_lines.find((x) => x.id === s.delivery_lines.find((y) => y.id === l.delivery_line_id)?.sales_order_line_id)?.product_id
  if (viaDelivery) return s.products.find((p) => p.id === viaDelivery)
  return l.article_number ? s.products.find((p) => p.sku === l.article_number || p.catalog_article_number === l.article_number) : undefined
}

/** De JSON voor DEWI, zoals op de kassabon: Spaanse omschrijving, artikelnummer van HDB, prijzen inclusief IVA. */
export function dewiPayload(s: S, inv: Invoice): DewiPayload {
  const credit = isCredit(inv)
  const original = credit && inv.credit_of ? s.invoices.find((i) => i.id === inv.credit_of) : undefined
  const c = s.customers.find((x) => x.id === inv.customer_id)
  const real = c && c.notes !== POS_CUSTOMER_NOTE ? c : null
  const brands = hiddenBrands(s.settings?.[0])
  const lines = s.invoice_lines.filter((l) => l.invoice_id === inv.id).map((l) => {
    const p = productOfLine(s, l)
    const qty = Math.abs(Number(l.qty))
    const total = Math.abs(Number(l.line_total))
    return {
      sku: p?.hdb_sku?.trim() || l.article_number || p?.sku || '',
      description: hideBrands(spanishLine(l.description, p?.name, p?.name_es), brands),
      quantity: qty,
      // Prijs per stuk inclusief IVA en na korting, zodat aantal x prijs het regeltotaal op de bon geeft.
      unit_price: qty ? round2(total / qty) : total,
      vat_rate: Number(l.vat_rate),
    }
  })
  return {
    number: inv.number,
    type: credit ? 'credit' : 'factura',
    date: inv.invoice_date.slice(0, 10),
    credit_for: credit ? original?.number ?? null : null,
    total: round2(Math.abs(Number(inv.total))),
    customer: {
      name: real ? real.company || real.name : '', nif: real?.tax_id ?? '', address1: real?.address ?? '',
      zip: real?.postal_code ?? '', city: real?.city ?? '', country: real?.country ?? '',
    },
    lines,
  }
}

/** Nieuwe rij voor de wachtrij. Een bon staat er maar één keer in (uniek op factuur), dus DEWI krijgt hem nooit twee keer. */
export function dewiQueueRow(s: S, inv: Invoice, id: string): DewiReceipt {
  const payload = dewiPayload(s, inv)
  return {
    id, invoice_id: inv.id, invoice_number: inv.number, type: payload.type, payload, status: 'wachtrij', error: '', attempts: 0,
    claimed_at: null, created_at: new Date().toISOString(), sent_at: null,
  }
}

export const dewiReceiptOf = (s: Pick<Snapshot, 'dewi_receipts'>, invoiceId: string) => (s.dewi_receipts ?? []).find((r) => r.invoice_id === invoiceId)

/** Schermtekst (Nederlandse sleutel voor tx) en toon per status. */
export const DEWI_STATE: Record<DewiReceipt['status'], [string, 'good' | 'info' | 'warn' | 'bad']> = {
  wachtrij: ['Wacht op DEWI', 'warn'],
  bezig: ['Wordt naar DEWI gestuurd', 'info'],
  verstuurd: ['Naar DEWI gestuurd', 'good'],
  mislukt: ['DEWI mislukt', 'bad'],
  demo: ['Testversie: niet naar DEWI', 'info'],
}
