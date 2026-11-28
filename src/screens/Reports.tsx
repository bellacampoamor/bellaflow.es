import { useRef, useState } from 'react'
import { ChevronDown, ChevronRight, Printer } from 'lucide-react'
import { invoiceReport, paymentControl, type ControlMethod, periodRange, round2, todayISO, type ReportPeriod } from '../domain/calc'
import { POS_CUSTOMER_NOTE } from '../domain/pos'
import { issuerInfo, listLanguage, type Issuer } from '../domain/issuers'
import type { Language } from '../data/types'
import { getLanguage, tx } from '../i18n'
import { go, useApp } from '../ui/app-context'
import { ShopifyBacklog, ShopifyStatus } from '../ui/ShopifyStatus'
import { goesToShopify } from '../domain/shopify'
import { BackToTop, DocPaper, Empty, eur, fmtDate, Head, Pager, Tabs, TextField } from '../ui/kit'
import { Archive } from './Archive'
import { Deliverable } from './Deliverable'
import { useNavUi } from '../ui/nav'

export type ReportTab = 'facturen' | 'kassacontrole' | 'leverbaar' | 'archief'

/** Op het scherm 50 facturen per pagina (zoals Catalogi en Klanten); het afgedrukte overzicht toont ze allemaal. */
const PAGE_SIZE = 50

// Vaste teksten van de afgedrukte lijst, in de taal uit Instellingen.
type ListText = { title: string; titleKassa: string; period: (from: string, to: string) => string; empty: string; number: string; date: string; order: string; customer: string; base: string; vat: string; total: string; sum: (n: number) => string; method: string; noCustomer: string; methods: Record<string, string>; perMethod: string }
const T: Record<Language, ListText> = {
  nl: { title: 'Factuuroverzicht', titleKassa: 'Factuuroverzicht kassa (facturas simplificadas)', period: (a, b) => `Periode ${a} t/m ${b}`, empty: 'Geen facturen in deze periode.', number: 'Factuurnummer', date: 'Datum', order: 'Verkooporder', customer: 'Klant', base: 'Totaal excl. IVA', vat: 'IVA', total: 'Totaal incl. IVA', sum: (n) => `Totaal (${n} ${n === 1 ? 'factuur' : 'facturen'})`, method: 'Betaalwijze', noCustomer: 'Zonder klantgegevens', methods: { pin: 'Pin', contant: 'Contant', overboeking: 'Overboeking', online: 'Online', verrekening: 'Verrekend', open: 'Open' }, perMethod: 'Per betaalwijze' },
  en: { title: 'Invoice overview', titleKassa: 'POS invoice overview (simplified invoices)', period: (a, b) => `Period ${a} to ${b}`, empty: 'No invoices in this period.', number: 'Invoice number', date: 'Date', order: 'Sales order', customer: 'Customer', base: 'Total excl. VAT', vat: 'VAT', total: 'Total incl. VAT', sum: (n) => `Total (${n} ${n === 1 ? 'invoice' : 'invoices'})`, method: 'Payment', noCustomer: 'No customer details', methods: { pin: 'Card', contant: 'Cash', overboeking: 'Bank transfer', online: 'Online', verrekening: 'Offset', open: 'Open' }, perMethod: 'By payment method' },
  es: { title: 'Resumen de facturas', titleKassa: 'Resumen de facturas simplificadas (TPV)', period: (a, b) => `Periodo del ${a} al ${b}`, empty: 'No hay facturas en este periodo.', number: 'Número de factura', date: 'Fecha', order: 'Pedido de venta', customer: 'Cliente', base: 'Total sin IVA', vat: 'IVA', total: 'Total con IVA', sum: (n) => `Total (${n} ${n === 1 ? 'factura' : 'facturas'})`, method: 'Forma de pago', noCustomer: 'Sin datos del cliente', methods: { pin: 'Tarjeta', contant: 'Efectivo', overboeking: 'Transferencia', online: 'Online', verrekening: 'Compensado', open: 'Pendiente' }, perMethod: 'Por forma de pago' },
}

/** Rapportage: lijsten om af te drukken, en het Archief. */
export function Reports({ tab }: { tab: ReportTab }) {
  return (
    <>
      <Head title={tx("Rapportage")} sub={tab === 'archief' ? tx("Alle afgeleverde leveringen met hun afleverbonnen en facturen.") : tab === 'kassacontrole' ? tx("Elke bon en factuur met wat er per pin en contant is betaald. Klik op een regel voor wat er op de bon staat.") : tab === 'leverbaar' ? tx("Welke verkooporders kunnen worden afgeleverd met wat er binnen is.") : tx("Kies een periode. Afdrukken of PDF maakt er een A4-document van.")}>
        {(tab === 'facturen' || tab === 'kassacontrole') && <button className="btn primary" onClick={() => window.print()}><Printer size={16} />{tx("Afdrukken of PDF")}</button>}
      </Head>
      <div className="no-print">
        <Tabs<ReportTab> value={tab} onChange={(v) => go(v === 'archief' ? 'archief' : v === 'leverbaar' ? 'rapportage-leverbaar' : v === 'kassacontrole' ? 'rapportage-kassacontrole' : 'rapportage')} tabs={[{ value: 'facturen', label: tx("Factuuroverzicht") }, { value: 'kassacontrole', label: tx("Kassacontrole") }, { value: 'leverbaar', label: tx("Leverbaar") }, { value: 'archief', label: tx("Archief") }]} />
      </div>
      {tab === 'facturen' ? <InvoiceList key="f" /> : tab === 'kassacontrole' ? <ControlList key="c" /> : tab === 'leverbaar' ? <Deliverable /> : <Archive />}
    </>
  )
}

/** Gewone facturen, of met kassa alleen de facturas simplificadas van de kassa (eigen nummerreeks), met betaalwijze. Kassa staat onder Beheer > Kassa. */
export function InvoiceList({ kassa = false }: { kassa?: boolean }) {
  const { s } = useApp()
  const today = todayISO()
  const [period, setPeriod] = useNavUi<ReportPeriod>('period', 'maand')
  const [customFrom, setCustomFrom] = useNavUi('from', `${today.slice(0, 7)}-01`)
  const [customTo, setCustomTo] = useNavUi('to', today)
  const { from, to } = periodRange(period, today, customFrom, customTo)
  // Kassa: per bedrijf een eigen lijst (HDB valt buiten de boekhouding van Bella).
  const [issuer, setIssuer] = useNavUi<Issuer>('issuer', 'bella')
  const report = invoiceReport(s, from, to, kassa, kassa ? issuer : undefined)
  // Paginering op het scherm; totalen en Per betaalwijze gaan altijd over de hele periode.
  const [page, setPage] = useNavUi('pagina', 1)
  const listTop = useRef<HTMLElement>(null)
  const pages = Math.max(1, Math.ceil(report.rows.length / PAGE_SIZE))
  const current = Math.min(page, pages)
  const goPage = (p: number) => { setPage(p); listTop.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }
  // HDB: kolom met de stand in Shopify (alleen op het scherm, niet op het afgedrukte overzicht).
  const shopify = kassa && issuer === 'hdb'
  const options: [ReportPeriod, string][] = [['maand', tx("Deze maand")], ['kwartaal', tx("Laatste 3 maanden")], ['jaar', tx("Dit jaar (YTD)")], ['vrij', tx("Van t/m")]]
  const company = s.settings[0]
  // Op het scherm altijd de schermtaal; het afgedrukte document de taal uit Instellingen (standaard ook de schermtaal).
  const screen = getLanguage()
  const docLanguage = listLanguage(company?.language_lists, screen)
  const posCustomers = new Set(s.customers.filter((c) => c.notes === POS_CUSTOMER_NOTE).map((c) => c.id))
  const isPosCustomer = (id: string) => posCustomers.has(id)
  // Betaalwijze per factuur; niet (volledig) betaald telt als Open.
  const methodOf = (invoiceId: string) => {
    const m = [...new Set(s.payments.filter((p) => p.invoice_id === invoiceId).map((p) => p.method as string))]
    return m.length ? m : ['open']
  }
  const sums = new Map<string, number>()
  if (kassa) for (const { invoice: i } of report.rows) {
    const pays = s.payments.filter((p) => p.invoice_id === i.id)
    for (const p of pays) sums.set(p.method, round2((sums.get(p.method) ?? 0) + p.amount))
    const open = round2(i.total - i.deposit_settled - pays.reduce((n, p) => n + p.amount, 0))
    if (open > 0) sums.set('open', round2((sums.get('open') ?? 0) + open))
  }
  const byMethod = [...sums.entries()]
  const name = kassa ? issuerInfo(company, issuer).name : company?.company_name
  const taxId = kassa ? issuerInfo(company, issuer).tax_id : ''

  /** De tabel zelf, in de taal t; met paper als A4-document, anders in de stijl van de site. */
  const table = (t: ListText, paper: boolean) => (
    <>
      {report.rows.length === 0 && <Empty>{t.empty}</Empty>}
      {report.rows.length > 0 && <div className={paper ? 'table-wrap flush' : 'table-wrap'}><table className={paper ? 'report-table report-doc' : 'report-table'}>
        <thead><tr><th>{t.number}</th><th>{t.date}</th>{!kassa && <th>{t.order}</th>}<th>{t.customer}</th>{kassa && <th>{t.method}</th>}{shopify && !paper && <th>Shopify</th>}<th className="num">{t.base}</th><th className="num">{t.vat}</th><th className="num">{t.total}</th></tr></thead>
        <tbody>
          {(paper ? report.rows : report.rows.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE)).map(({ invoice: i, order, customer }) => (
          <tr key={i.id}>
            <td>{paper ? i.number : <a className="rowlink" href={`#facturatie-${i.id}`}>{i.number}</a>}</td>
            <td>{fmtDate(i.invoice_date)}</td>
            {!kassa && <td>{order?.number}</td>}
            <td className="report-customer">{kassa && isPosCustomer(i.customer_id) ? t.noCustomer : customer}</td>
            {kassa && <td>{methodOf(i.id).map((m) => t.methods[m] ?? m).join(', ')}</td>}
            {shopify && !paper && <td>{goesToShopify(i) && <ShopifyStatus invoiceId={i.id} compact />}</td>}
            <td className="num">{eur(i.base_amount)}</td>
            <td className="num">{eur(i.vat_amount)}</td>
            <td className="num">{eur(i.total)}</td>
          </tr>
          ))}
          <tr className="report-total">
            <td colSpan={4 + (shopify && !paper ? 1 : 0)}>{t.sum(report.rows.length)}</td>
            <td className="num">{eur(report.base)}</td>
            <td className="num">{eur(report.vat)}</td>
            <td className="num">{eur(report.total)}</td>
          </tr>
        </tbody>
      </table></div>}
      {kassa && report.rows.length > 0 && <div className="report-methods">
        <div className="small muted">{t.perMethod}</div>
        {byMethod.map(([m, n]) => <div key={m}><span>{t.methods[m] ?? m}</span><span className="num">{eur(n)}</span></div>)}
      </div>}
    </>
  )
  const ts = T[screen]
  const td = T[docLanguage]
  return (
    <div className="stack">
      <section className="panel no-print report-filter">
        <div className="chips">
          {options.map(([value, label]) => <button key={value} className={`chip${period === value ? ' on' : ''}`} aria-pressed={period === value} onClick={() => { setPeriod(value); setPage(1) }}>{label}</button>)}
        </div>
        {kassa && <div className="chips" style={{ marginTop: 10 }}>
          {(['bella', 'hdb'] as Issuer[]).map((k) => <button key={k} className={`chip${issuer === k ? ' on' : ''}`} aria-pressed={issuer === k} onClick={() => { setIssuer(k); setPage(1) }}>{k === 'hdb' ? `HDB · ${issuerInfo(company, 'hdb').name}` : `Bella · ${company?.company_name ?? ''}`}</button>)}
        </div>}
        {period === 'vrij' && <div className="report-dates">
          <TextField label={tx("Van")} type="date" value={customFrom} onChange={(v) => { setCustomFrom(v); setPage(1) }} />
          <TextField label={tx("T/m")} type="date" value={customTo} onChange={(v) => { setCustomTo(v); setPage(1) }} />
        </div>}
      </section>
      {shopify && <ShopifyBacklog />}
      {/* Op het scherm: een gewone lijst in de stijl van de site, in de schermtaal. */}
      <section className="panel no-print" ref={listTop}>
        <div className="report-screen-head">
          <h2>{kassa ? ts.titleKassa : ts.title}</h2>
          <span className="small muted">{name}{taxId ? ` · CIF ${taxId}` : ''} · {ts.period(from ? fmtDate(from) : '–', to ? fmtDate(to) : '–')}</span>
        </div>
        {table(ts, false)}
        {report.rows.length > PAGE_SIZE && <Pager page={current} size={PAGE_SIZE} total={report.rows.length} onPage={goPage} />}
      </section>
      <BackToTop />
      {/* Alleen bij afdrukken: het A4-document, in de taal uit Instellingen. */}
      <div className="print-only">
        <DocPaper language={docLanguage}>
          <div className="paper-top report-top">
            <div><h2>{name}</h2>{kassa && <div className="small muted">CIF: {taxId}</div>}</div>
            <div style={{ textAlign: 'right' }}>
              <h1>{kassa ? td.titleKassa : td.title}</h1>
              <div className="small muted">{td.period(from ? fmtDate(from) : '–', to ? fmtDate(to) : '–')}</div>
            </div>
          </div>
          {table(td, true)}
        </DocPaper>
      </div>
    </div>
  )
}

// Kassacontrole (besluit Rick 28 november 2026) -----------------------------------------------------------------

type ControlText = {
  title: string; period: (from: string, to: string) => string; empty: string; all: string; number: string; date: string; kind: string; customer: string
  pin: string; contant: string; overig: string; open: string; total: string; sum: (n: number) => string; noCustomer: string
  simplified: string; invoice: string; credit: string; creditSimplified: string
  article: string; hdb: string; description: string; qty: string; price: string; discount: string; vat: string; base: string; allMethods: string
}
const C: Record<Language, ControlText> = {
  nl: { title: 'Kassacontrole', period: (a, b) => (a === b ? `Datum ${a}` : `Periode ${a} t/m ${b}`), empty: 'Geen bonnen of facturen in deze periode.', all: 'Alle bedrijven', number: 'Nummer', date: 'Datum', kind: 'Soort', customer: 'Klant', pin: 'Pin', contant: 'Contant', overig: 'Overig', open: 'Open', total: 'Totaal', sum: (n) => `Totaal (${n} ${n === 1 ? 'bon of factuur' : 'bonnen en facturen'})`, noCustomer: 'Zonder klantgegevens', simplified: 'Eenvoudige factuur', invoice: 'Factuur', credit: 'Creditfactuur', creditSimplified: 'Creditfactuur kassa', article: 'Artikelnummer', hdb: 'Art.nr. HDB', description: 'Omschrijving', qty: 'Aantal', price: 'Prijs', discount: 'Korting', vat: 'IVA', base: 'Excl. IVA', allMethods: 'Alle betaalwijzen' },
  en: { title: 'Till check', period: (a, b) => (a === b ? `Date ${a}` : `Period ${a} to ${b}`), empty: 'No receipts or invoices in this period.', all: 'All companies', number: 'Number', date: 'Date', kind: 'Type', customer: 'Customer', pin: 'Card', contant: 'Cash', overig: 'Other', open: 'Open', total: 'Total', sum: (n) => `Total (${n} ${n === 1 ? 'receipt or invoice' : 'receipts and invoices'})`, noCustomer: 'No customer details', simplified: 'Simplified invoice', invoice: 'Invoice', credit: 'Credit note', creditSimplified: 'Till credit note', article: 'Item number', hdb: 'HDB item no.', description: 'Description', qty: 'Qty', price: 'Price', discount: 'Discount', vat: 'VAT', base: 'Excl. VAT', allMethods: 'All payment methods' },
  es: { title: 'Control de caja', period: (a, b) => (a === b ? `Fecha ${a}` : `Periodo del ${a} al ${b}`), empty: 'No hay tickets ni facturas en este periodo.', all: 'Todas las empresas', number: 'Número', date: 'Fecha', kind: 'Tipo', customer: 'Cliente', pin: 'Tarjeta', contant: 'Efectivo', overig: 'Otros', open: 'Pendiente', total: 'Total', sum: (n) => `Total (${n} ${n === 1 ? 'ticket o factura' : 'tickets y facturas'})`, noCustomer: 'Sin datos del cliente', simplified: 'Factura simplificada', invoice: 'Factura', credit: 'Factura rectificativa', creditSimplified: 'Rectificativa simplificada', article: 'Referencia', hdb: 'Ref. HDB', description: 'Descripción', qty: 'Cant.', price: 'Precio', discount: 'Dto.', vat: 'IVA', base: 'Sin IVA', allMethods: 'Todas las formas de pago' },
}

/**
 * Rapportage > Kassacontrole: per dag, week, maand of van t/m elke bon en factuur (eenvoudige factuur, gewone factuur,
 * creditfacturen), met wat er per pin en contant betaald is. Te filteren op bedrijf en betaalwijze. Klik op een regel
 * om te zien wat er op de bon berekend is. Afdrukken of PDF maakt er een A4-document van, met de opengevouwen regels.
 */
export function ControlList() {
  const { s } = useApp()
  const today = todayISO()
  const [period, setPeriod] = useNavUi<ReportPeriod>('cperiod', 'dag')
  const [customFrom, setCustomFrom] = useNavUi('cfrom', today)
  const [customTo, setCustomTo] = useNavUi('cto', today)
  const [who, setWho] = useNavUi<'alle' | Issuer>('cwho', 'hdb')
  const [method, setMethod] = useNavUi<'alle' | ControlMethod>('cmethod', 'alle')
  const [page, setPage] = useNavUi('cpagina', 1)
  const [opened, setOpened] = useState<Set<string>>(new Set())
  const listTop = useRef<HTMLElement>(null)
  const { from, to } = periodRange(period, today, customFrom, customTo)
  const report = paymentControl(s, from, to, who === 'alle' ? undefined : who, method === 'alle' ? undefined : method)
  const company = s.settings[0]
  const screen = getLanguage()
  const docLanguage = listLanguage(company?.language_lists, screen)
  const posCustomers = new Set(s.customers.filter((c) => c.notes === POS_CUSTOMER_NOTE).map((c) => c.id))
  const showOverig = report.rows.some((r) => Math.abs(r.overig) >= 0.005)
  const showOpen = report.rows.some((r) => Math.abs(r.open) >= 0.005)
  const pages = Math.max(1, Math.ceil(report.rows.length / PAGE_SIZE))
  const current = Math.min(page, pages)
  const goPage = (p: number) => { setPage(p); listTop.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }
  const toggle = (id: string) => setOpened((o) => { const n = new Set(o); if (n.has(id)) n.delete(id); else n.add(id); return n })
  const allOpen = report.rows.length > 0 && report.rows.every((r) => opened.has(r.invoice.id))
  const name = who === 'alle' ? null : who === 'hdb' ? issuerInfo(company, 'hdb').name : company?.company_name
  const periods: [ReportPeriod, string][] = [['dag', tx("Vandaag")], ['week', tx("Deze week")], ['maand', tx("Deze maand")], ['vrij', tx("Van t/m")]]
  const methods: ['alle' | ControlMethod, string][] = [['alle', tx("Alle betaalwijzen")], ['pin', tx("Pin")], ['contant', tx("Contant")], ['overig', tx("Overig")], ['open', tx("Open")]]
  const periodText = (t: ControlText) => t.period(from ? fmtDate(from) : '–', to ? fmtDate(to) : '–')
  const methodText = (t: ControlText) => (method === 'alle' ? t.allMethods : t[method])
  const kindOf = (t: ControlText, i: (typeof report.rows)[number]['invoice']) => (i.kind === 'creditfactuur' ? (i.simplified ? t.creditSimplified : t.credit) : i.simplified ? t.simplified : t.invoice)
  const cols = 7 + (showOverig ? 1 : 0) + (showOpen ? 1 : 0)
  const amount = (n: number) => (Math.abs(n) >= 0.005 ? eur(n) : '')

  const table = (t: ControlText, paper: boolean) => {
    if (report.rows.length === 0) return <Empty>{t.empty}</Empty>
    const rows = paper ? report.rows : report.rows.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE)
    const hasHdb = (r: (typeof rows)[number]) => r.lines.some((l) => l.hdb_sku)
    return (
      <div className={paper ? 'table-wrap flush' : 'table-wrap'}><table className={paper ? 'report-table report-doc control-table' : 'report-table control-table'}>
        <thead><tr><th>{t.number}</th><th>{t.date}</th><th>{t.kind}</th><th>{t.customer}</th><th className="num">{t.pin}</th><th className="num">{t.contant}</th>{showOverig && <th className="num">{t.overig}</th>}{showOpen && <th className="num">{t.open}</th>}<th className="num">{t.total}</th></tr></thead>
        <tbody>
          {rows.map((r) => {
            const i = r.invoice
            const open = opened.has(i.id)
            return [
              <tr key={i.id} className={paper ? undefined : `click${open ? ' control-open' : ''}`} onClick={paper ? undefined : () => toggle(i.id)} aria-expanded={paper ? undefined : open}>
                <td>{!paper && (open ? <ChevronDown size={14} className="control-chev" /> : <ChevronRight size={14} className="control-chev" />)}{paper ? i.number : <a className="rowlink" href={`#facturatie-${i.id}`} onClick={(e) => e.stopPropagation()}>{i.number}</a>}</td>
                <td>{fmtDate(i.invoice_date)}</td>
                <td>{kindOf(t, i)}</td>
                <td className="report-customer">{posCustomers.has(i.customer_id) ? t.noCustomer : r.customer}</td>
                <td className="num">{amount(r.pin)}</td>
                <td className="num">{amount(r.contant)}</td>
                {showOverig && <td className="num">{amount(r.overig)}</td>}
                {showOpen && <td className="num">{amount(r.open)}</td>}
                <td className="num">{eur(i.total)}</td>
              </tr>,
              open && <tr key={`${i.id}-r`} className="control-lines"><td colSpan={cols}>
                <table className="control-sub">
                  <thead><tr><th>{t.article}</th>{hasHdb(r) && <th>{t.hdb}</th>}<th>{t.description}</th><th className="num">{t.qty}</th><th className="num">{t.price}</th><th className="num">{t.discount}</th><th className="num">{t.vat}</th><th className="num">{t.total}</th></tr></thead>
                  <tbody>
                    {r.lines.map((l) => <tr key={l.line.id}><td>{l.article_number}</td>{hasHdb(r) && <td>{l.hdb_sku}</td>}<td>{l.description}</td><td className="num">{l.qty}</td><td className="num">{eur(l.unit_price)}</td><td className="num">{l.discount_pct ? `${l.discount_pct}%` : ''}</td><td className="num">{l.vat_rate}%</td><td className="num">{eur(l.total)}</td></tr>)}
                    <tr className="control-sum"><td colSpan={hasHdb(r) ? 6 : 5}>{t.base} {eur(i.base_amount)} · {t.vat} {eur(i.vat_amount)}</td><td colSpan={2} className="num">{eur(i.total)}</td></tr>
                  </tbody>
                </table>
              </td></tr>,
            ]
          })}
          <tr className="report-total">
            <td colSpan={4}>{t.sum(report.rows.length)}</td>
            <td className="num">{eur(report.pin)}</td>
            <td className="num">{eur(report.contant)}</td>
            {showOverig && <td className="num">{eur(report.overig)}</td>}
            {showOpen && <td className="num">{eur(report.open)}</td>}
            <td className="num">{eur(report.total)}</td>
          </tr>
        </tbody>
      </table></div>
    )
  }
  const ts = C[screen]
  const td = C[docLanguage]
  return (
    <div className="stack">
      <section className="panel no-print report-filter">
        <div className="chips">
          {periods.map(([value, label]) => <button key={value} className={`chip${period === value ? ' on' : ''}`} aria-pressed={period === value} onClick={() => { setPeriod(value); setPage(1) }}>{label}</button>)}
        </div>
        <div className="chips" style={{ marginTop: 10 }}>
          {(['hdb', 'bella', 'alle'] as const).map((k) => <button key={k} className={`chip${who === k ? ' on' : ''}`} aria-pressed={who === k} onClick={() => { setWho(k); setPage(1) }}>{k === 'alle' ? tx("Alle bedrijven") : k === 'hdb' ? `HDB · ${issuerInfo(company, 'hdb').name}` : `Bella · ${company?.company_name ?? ''}`}</button>)}
        </div>
        <div className="chips" style={{ marginTop: 10 }}>
          {methods.map(([value, label]) => <button key={value} className={`chip${method === value ? ' on' : ''}`} aria-pressed={method === value} onClick={() => { setMethod(value); setPage(1) }}>{label}</button>)}
        </div>
        {period === 'vrij' && <div className="report-dates">
          <TextField label={tx("Van")} type="date" value={customFrom} onChange={(v) => { setCustomFrom(v); setPage(1) }} />
          <TextField label={tx("T/m")} type="date" value={customTo} onChange={(v) => { setCustomTo(v); setPage(1) }} />
        </div>}
      </section>
      <section className="panel no-print" ref={listTop}>
        <div className="report-screen-head">
          <h2>{ts.title}</h2>
          <span className="small muted">{name ?? ts.all} · {periodText(ts)} · {methodText(ts)}</span>
          {report.rows.length > 0 && <button className="btn" style={{ marginLeft: 'auto' }} onClick={() => setOpened(allOpen ? new Set() : new Set(report.rows.map((r) => r.invoice.id)))}>{allOpen ? tx("Alles dichtvouwen") : tx("Alles openvouwen")}</button>}
        </div>
        {table(ts, false)}
        {report.rows.length > PAGE_SIZE && <Pager page={current} size={PAGE_SIZE} total={report.rows.length} onPage={goPage} />}
      </section>
      <BackToTop />
      <div className="print-only">
        <DocPaper language={docLanguage}>
          <div className="paper-top report-top">
            <div><h2>{name ?? td.all}</h2>{who !== 'alle' && <div className="small muted">CIF: {issuerInfo(company, who).tax_id}</div>}</div>
            <div style={{ textAlign: 'right' }}>
              <h1>{td.title}</h1>
              <div className="small muted">{periodText(td)} · {methodText(td)}</div>
            </div>
          </div>
          {table(td, true)}
        </DocPaper>
      </div>
    </div>
  )
}
