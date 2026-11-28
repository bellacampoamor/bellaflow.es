import { useRef, useState } from 'react'
import { Printer } from 'lucide-react'
import { invoicedArticles, invoiceReport, periodRange, round2, todayISO, type ReportPeriod } from '../domain/calc'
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

export type ReportTab = 'facturen' | 'artikelen' | 'leverbaar' | 'archief'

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
      <Head title={tx("Rapportage")} sub={tab === 'archief' ? tx("Alle afgeleverde leveringen met hun afleverbonnen en facturen.") : tab === 'artikelen' ? tx("Alle gefactureerde artikelen in een periode, ook de kassa. Afdrukken of PDF maakt er een A4-document van.") : tab === 'leverbaar' ? tx("Welke verkooporders kunnen worden afgeleverd met wat er binnen is.") : tx("Kies een periode. Afdrukken of PDF maakt er een A4-document van.")}>
        {(tab === 'facturen' || tab === 'artikelen') && <button className="btn primary" onClick={() => window.print()}><Printer size={16} />{tx("Afdrukken of PDF")}</button>}
      </Head>
      <div className="no-print">
        <Tabs<ReportTab> value={tab} onChange={(v) => go(v === 'archief' ? 'archief' : v === 'leverbaar' ? 'rapportage-leverbaar' : v === 'artikelen' ? 'rapportage-artikelen' : 'rapportage')} tabs={[{ value: 'facturen', label: tx("Factuuroverzicht") }, { value: 'artikelen', label: tx("Gefactureerde artikelen") }, { value: 'leverbaar', label: tx("Leverbaar") }, { value: 'archief', label: tx("Archief") }]} />
      </div>
      {tab === 'facturen' ? <InvoiceList key="f" /> : tab === 'artikelen' ? <ArticleList key="a" /> : tab === 'leverbaar' ? <Deliverable /> : <Archive />}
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

// Gefactureerde artikelen (besluit Rick 28 november 2026) ----------------------------------------------------------

type ArticleText = {
  title: string; period: (from: string, to: string) => string; empty: string; all: string; date: string; invoice: string; article: string; hdb: string
  description: string; qty: string; price: string; discount: string; base: string; total: string; sum: (lines: number, invoices: number) => string
  perArticle: string; perLine: string; sumArticles: (n: number) => string
}
const A: Record<Language, ArticleText> = {
  nl: { title: 'Gefactureerde artikelen', period: (a, b) => (a === b ? `Datum ${a}` : `Periode ${a} t/m ${b}`), empty: 'Geen gefactureerde artikelen in deze periode.', all: 'Alle bedrijven', date: 'Datum', invoice: 'Factuur', article: 'Artikelnummer', hdb: 'Art.nr. HDB', description: 'Omschrijving', qty: 'Aantal', price: 'Prijs', discount: 'Korting', base: 'Excl. IVA', total: 'Incl. IVA', sum: (l, i) => `Totaal (${l} ${l === 1 ? 'regel' : 'regels'}, ${i} ${i === 1 ? 'factuur' : 'facturen'})`, perArticle: 'Per artikel', perLine: 'Per factuurregel', sumArticles: (n) => `Totaal (${n} ${n === 1 ? 'artikel' : 'artikelen'})` },
  en: { title: 'Invoiced items', period: (a, b) => (a === b ? `Date ${a}` : `Period ${a} to ${b}`), empty: 'No invoiced items in this period.', all: 'All companies', date: 'Date', invoice: 'Invoice', article: 'Item number', hdb: 'HDB item no.', description: 'Description', qty: 'Qty', price: 'Price', discount: 'Discount', base: 'Excl. VAT', total: 'Incl. VAT', sum: (l, i) => `Total (${l} ${l === 1 ? 'line' : 'lines'}, ${i} ${i === 1 ? 'invoice' : 'invoices'})`, perArticle: 'By item', perLine: 'By invoice line', sumArticles: (n) => `Total (${n} ${n === 1 ? 'item' : 'items'})` },
  es: { title: 'Artículos facturados', period: (a, b) => (a === b ? `Fecha ${a}` : `Periodo del ${a} al ${b}`), empty: 'No hay artículos facturados en este periodo.', all: 'Todas las empresas', date: 'Fecha', invoice: 'Factura', article: 'Referencia', hdb: 'Ref. HDB', description: 'Descripción', qty: 'Cant.', price: 'Precio', discount: 'Dto.', base: 'Sin IVA', total: 'Con IVA', sum: (l, i) => `Total (${l} ${l === 1 ? 'línea' : 'líneas'}, ${i} ${i === 1 ? 'factura' : 'facturas'})`, perArticle: 'Por artículo', perLine: 'Por línea de factura', sumArticles: (n) => `Total (${n} ${n === 1 ? 'artículo' : 'artículos'})` },
}

/**
 * Rapportage > Gefactureerde artikelen: per dag, week, maand of van t/m alle regels van alle facturen (ook de kassa
 * en creditfacturen), met het eigen artikelnummer en bij HDB ook het nummer van HDB. Op het scherm een lijst in de
 * stijl van de site; Afdrukken of PDF maakt er een A4-document van.
 */
export function ArticleList() {
  const { s } = useApp()
  const today = todayISO()
  const [period, setPeriod] = useNavUi<ReportPeriod>('aperiod', 'dag')
  const [customFrom, setCustomFrom] = useNavUi('afrom', today)
  const [customTo, setCustomTo] = useNavUi('ato', today)
  const [who, setWho] = useNavUi<'alle' | Issuer>('awho', 'alle')
  const [view, setView] = useNavUi<'regels' | 'artikel'>('aview', 'regels')
  const [page, setPage] = useNavUi('apagina', 1)
  const listTop = useRef<HTMLElement>(null)
  const { from, to } = periodRange(period, today, customFrom, customTo)
  const report = invoicedArticles(s, from, to, who === 'alle' ? undefined : who)
  const company = s.settings[0]
  const screen = getLanguage()
  const docLanguage = listLanguage(company?.language_lists, screen)
  const hasHdb = report.rows.some((r) => r.hdb_sku)
  const count = view === 'regels' ? report.rows.length : report.perArticle.length
  const pages = Math.max(1, Math.ceil(count / PAGE_SIZE))
  const current = Math.min(page, pages)
  const goPage = (p: number) => { setPage(p); listTop.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }
  const slice = <T,>(xs: T[], paper: boolean) => (paper ? xs : xs.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE))
  const name = who === 'alle' ? null : who === 'hdb' ? issuerInfo(company, 'hdb').name : company?.company_name
  const options: [ReportPeriod, string][] = [['dag', tx("Vandaag")], ['week', tx("Deze week")], ['maand', tx("Deze maand")], ['vrij', tx("Van t/m")]]
  const periodText = (t: ArticleText) => t.period(from ? fmtDate(from) : '–', to ? fmtDate(to) : '–')

  const table = (t: ArticleText, paper: boolean) => {
    if (count === 0) return <Empty>{t.empty}</Empty>
    const cls = paper ? 'report-table report-doc' : 'report-table'
    if (view === 'artikel') return (
      <div className={paper ? 'table-wrap flush' : 'table-wrap'}><table className={cls}>
        <thead><tr><th>{t.article}</th>{hasHdb && <th>{t.hdb}</th>}<th>{t.description}</th><th className="num">{t.qty}</th><th className="num">{t.base}</th><th className="num">{t.total}</th></tr></thead>
        <tbody>
          {slice(report.perArticle, paper).map((a) => (
            <tr key={a.key}><td>{a.article_number}</td>{hasHdb && <td>{a.hdb_sku}</td>}<td className="report-customer">{a.description}</td><td className="num">{a.qty}</td><td className="num">{eur(a.base)}</td><td className="num">{eur(a.total)}</td></tr>
          ))}
          <tr className="report-total"><td colSpan={hasHdb ? 3 : 2}>{t.sumArticles(report.perArticle.length)}</td><td className="num">{report.qty}</td><td className="num">{eur(report.base)}</td><td className="num">{eur(report.total)}</td></tr>
        </tbody>
      </table></div>
    )
    return (
      <div className={paper ? 'table-wrap flush' : 'table-wrap'}><table className={cls}>
        <thead><tr><th>{t.date}</th><th>{t.invoice}</th><th>{t.article}</th>{hasHdb && <th>{t.hdb}</th>}<th>{t.description}</th><th className="num">{t.qty}</th><th className="num">{t.price}</th><th className="num">{t.discount}</th><th className="num">{t.total}</th></tr></thead>
        <tbody>
          {slice(report.rows, paper).map((r) => (
            <tr key={r.line.id}>
              <td>{fmtDate(r.invoice.invoice_date)}</td>
              <td>{paper ? r.invoice.number : <a className="rowlink" href={`#facturatie-${r.invoice.id}`}>{r.invoice.number}</a>}</td>
              <td>{r.article_number}</td>
              {hasHdb && <td>{r.hdb_sku}</td>}
              <td className="report-customer">{r.description}</td>
              <td className="num">{r.qty}</td>
              <td className="num">{eur(r.unit_price)}</td>
              <td className="num">{r.discount_pct ? `${r.discount_pct}%` : ''}</td>
              <td className="num">{eur(r.total)}</td>
            </tr>
          ))}
          <tr className="report-total"><td colSpan={hasHdb ? 5 : 4}>{t.sum(report.rows.length, report.invoices)}</td><td className="num">{report.qty}</td><td colSpan={2} className="num">{t.base} {eur(report.base)}</td><td className="num">{eur(report.total)}</td></tr>
        </tbody>
      </table></div>
    )
  }
  const ts = A[screen]
  const td = A[docLanguage]
  return (
    <div className="stack">
      <section className="panel no-print report-filter">
        <div className="chips">
          {options.map(([value, label]) => <button key={value} className={`chip${period === value ? ' on' : ''}`} aria-pressed={period === value} onClick={() => { setPeriod(value); setPage(1) }}>{label}</button>)}
        </div>
        <div className="chips" style={{ marginTop: 10 }}>
          {(['alle', 'bella', 'hdb'] as const).map((k) => <button key={k} className={`chip${who === k ? ' on' : ''}`} aria-pressed={who === k} onClick={() => { setWho(k); setPage(1) }}>{k === 'alle' ? tx("Alle bedrijven") : k === 'hdb' ? `HDB · ${issuerInfo(company, 'hdb').name}` : `Bella · ${company?.company_name ?? ''}`}</button>)}
        </div>
        <div className="chips" style={{ marginTop: 10 }}>
          {(['regels', 'artikel'] as const).map((k) => <button key={k} className={`chip${view === k ? ' on' : ''}`} aria-pressed={view === k} onClick={() => { setView(k); setPage(1) }}>{k === 'regels' ? tx("Per factuurregel") : tx("Per artikel")}</button>)}
        </div>
        {period === 'vrij' && <div className="report-dates">
          <TextField label={tx("Van")} type="date" value={customFrom} onChange={(v) => { setCustomFrom(v); setPage(1) }} />
          <TextField label={tx("T/m")} type="date" value={customTo} onChange={(v) => { setCustomTo(v); setPage(1) }} />
        </div>}
      </section>
      <section className="panel no-print" ref={listTop}>
        <div className="report-screen-head">
          <h2>{ts.title}</h2>
          <span className="small muted">{name ?? ts.all} · {periodText(ts)} · {view === 'regels' ? ts.perLine : ts.perArticle}</span>
        </div>
        {table(ts, false)}
        {count > PAGE_SIZE && <Pager page={current} size={PAGE_SIZE} total={count} onPage={goPage} />}
      </section>
      <BackToTop />
      <div className="print-only">
        <DocPaper language={docLanguage}>
          <div className="paper-top report-top">
            <div><h2>{name ?? td.all}</h2>{who !== 'alle' && <div className="small muted">CIF: {issuerInfo(company, who).tax_id}</div>}</div>
            <div style={{ textAlign: 'right' }}>
              <h1>{td.title}</h1>
              <div className="small muted">{periodText(td)} · {view === 'regels' ? td.perLine : td.perArticle}</div>
            </div>
          </div>
          {table(td, true)}
        </DocPaper>
      </div>
    </div>
  )
}
