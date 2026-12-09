// Artikel zoeken in de verkooporder: alle catalogi tegelijk, of alleen de gekozen catalogi.
import { useEffect, useMemo, useRef, useState, type Ref } from 'react'
import { Check, Plus } from 'lucide-react'
import type { ArticleHit, CatalogArticle, CatalogListItem, Product } from '../data/types'
import { categoryName, priceWithSurcharge } from '../domain/articles'
import { isHdbArticle } from '../domain/pos'
import { hiddenBrands, hideBrands } from '../domain/brands'
import { onHandMap, reservedMap, stockKey } from '../domain/calc'
import { catalogArticleCounts, catalogArticleElements, catalogArticlesBySku, catalogArticleVariants, searchCatalogArticles } from '../domain/services'
import { useApp } from './app-context'
import { CatalogPhoto, Empty, eur, Modal, Pill } from './kit'
import { tx } from '../i18n'

/** Bij een product ook het catalogusartikel waar het uit komt (met de voorraad van de leverancier), als dat bekend is. */
export type ArticlePick = { kind: 'product'; product: Product; article?: CatalogArticle } | { kind: 'article'; article: CatalogArticle }

/** In welke catalogi gezocht wordt: standaard alle; de keuze blijft bewaard in deze browser. */
export interface SearchSources { off: string[] }
const KEY = 'bella-flow-zoeken-in'
export function useSearchSources() {
  const [v, setV] = useState<SearchSources>(() => {
    try { const x = JSON.parse(localStorage.getItem(KEY) ?? ''); if (x && Array.isArray(x.off)) return { off: x.off } } catch { /* standaard */ }
    return { off: [] }
  })
  const set = (next: SearchSources) => { setV(next); try { localStorage.setItem(KEY, JSON.stringify(next)) } catch { /* alleen deze sessie */ } }
  return [v, set] as const
}

/** Korte naam op de knop: de afkorting van drie letters uit Instellingen; zonder afkorting de naam. */
const short = (x: { name: string; code?: string | null }) => x.code?.trim() || x.name

/** Knoppen boven de productregels: in welke catalogi gezocht wordt. */
export function SearchSourceChips({ value, onChange }: { value: SearchSources; onChange: (v: SearchSources) => void }) {
  const { s, db } = useApp()
  const [counts, setCounts] = useState<{ supplier_id: string; n: number }[]>([])
  useEffect(() => { catalogArticleCounts(db).then(setCounts).catch(() => setCounts([])) }, [db])
  // Elke actieve leverancier krijgt een knop; zonder ingelezen catalogus staat die uit, met "geen catalogus".
  const withCatalog = s.suppliers.filter((x) => x.is_active).map((supplier) => ({ supplier_id: supplier.id, supplier, n: counts.find((c) => c.supplier_id === supplier.id)?.n ?? 0 }))
  const toggle = (id: string) => onChange({ ...value, off: value.off.includes(id) ? value.off.filter((x) => x !== id) : [...value.off, id] })
  const all = value.off.length === 0
  return (
    <div className="chips" role="group" aria-label={tx("Zoeken in")}>
      <span className="muted small" style={{ alignSelf: 'center' }}>{tx("Zoeken in")}:</span>
      <button type="button" className={`chip src-chip ${all ? 'on' : ''}`} aria-pressed={all} onClick={() => onChange({ off: [] })}>
        <span className="src-tick" aria-hidden>{all && <Check size={13} strokeWidth={3} />}</span>{tx("Alles")}
      </button>
      {withCatalog.map((c) => c.n === 0 ? (
        <button key={c.supplier_id} type="button" className="chip src-chip" disabled title={`${c.supplier.name}: ${tx("Nog geen catalogus ingelezen voor deze leverancier (Catalogi, Catalogus inlezen).")}`}>
          {short(c.supplier)}<span className="src-none">{tx("geen catalogus")}</span>
        </button>
      ) : (() => {
        const on = !value.off.includes(c.supplier_id)
        return (
          <button key={c.supplier_id} type="button" className={`chip src-chip ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => toggle(c.supplier_id)} title={`${c.supplier.name}: ${on ? tx("wordt doorzocht") : tx("wordt niet doorzocht")}`}>
            <span className="src-tick" aria-hidden>{on && <Check size={13} strokeWidth={3} />}</span>{short(c.supplier)}<span className="src-count">{c.n.toLocaleString('nl-NL')}</span>
          </button>
        )
      })())}
    </div>
  )
}

/** Voorraad van HomeDecoBali (ligt in het magazijn van Bella): de beschikbare voorraad aan de kassa (besluit Rick 18 november 2026). */
export function StockPill({ n }: { n: number }) {
  return n > 0 ? <Pill tone="good">{tx("{0} op voorraad", n)}</Pill> : <Pill tone="warn">{tx("Niet op voorraad")}</Pill>
}

/** Beschikbare voorraad bij een catalogusartikel: HomeDecoBali uit de voorraad van de leverancier, anders de vrije voorraad van het product. */
export function ArticleStock({ a, product, free }: { a: ArticleHit; product?: Product; free: (pid: string) => number }) {
  const { s } = useApp()
  if (isHdbArticle(a, s.suppliers) && a.supplier_stock !== null && a.supplier_stock !== undefined) return <StockPill n={a.supplier_stock} />
  return product ? <small>{tx("{0} vrij", free(product.id))}</small> : null
}

const money = (n: number | null, currency: string) => (n === null ? '–' : currency === 'EUR' ? eur(n) : `${n.toFixed(2)} ${currency}`)

/** Vrije voorraad van een product over alle locaties. */
export function useFree() {
  const { s } = useApp()
  return useMemo(() => {
    const hand = onHandMap(s), res = reservedMap(s)
    return (pid: string) => s.warehouses.reduce((n, w) => n + (hand.get(stockKey(pid, w.id)) ?? 0) - (res.get(stockKey(pid, w.id)) ?? 0), 0)
  }, [s])
}

type Row = { key: string; pick: ArticlePick; hit?: ArticleHit; product?: Product }

/**
 * Scanmodus (kassa): één veld voor scannen en zoeken. Enter zoekt eerst de code exact (etiket, artikelnummer, EAN);
 * wordt die niet gevonden, dan kies je uit de lijst met treffers op nummer, naam en omschrijving.
 */
export interface ScanMode {
  /** Exact zoeken op code; true als er een regel is toegevoegd. */
  onCode: (code: string) => Promise<boolean>
  /** Geen exacte code en geen treffers in de lijst. */
  onNotFound: (code: string) => void
  inputRef?: Ref<HTMLInputElement>
  placeholder: string
}

/** Zoekveld voor één productregel: artikelen uit de catalogi, met eigen en leveranciersartikelnummer. */
export function ArticleSearch({ id, label, sources, onPick, scan }: { id?: string; label: string; sources: SearchSources; onPick: (p: ArticlePick) => void; scan?: ScanMode }) {
  const { s, db } = useApp()
  const free = useFree()
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(false)
  const [hl, setHl] = useState(0)
  const [hits, setHits] = useState<ArticleHit[]>([])
  const [busy, setBusy] = useState(false)
  const [pos, setPos] = useState<{ left: number; top: number; width: number } | null>(null)
  const ref = useRef<HTMLDivElement>(null)
  const seq = useRef(0)
  const [choose, setChoose] = useState<ArticleHit | null>(null)
  // Scanmodus: Enter pakt de gemarkeerde treffer alleen als je met pijltjes of muis een treffer hebt aangewezen.
  const [moved, setMoved] = useState(false)

  const supplierIds = useMemo(() => s.suppliers.map((x) => x.id).filter((x) => !sources.off.includes(x)), [s.suppliers, sources.off])
  // Aan de kassa (scanmodus) vind je een artikel op merknaam, maar staat de merknaam niet in de treffer (opdracht Rick 9 december 2026).
  const brands = useMemo(() => hiddenBrands(s.settings[0]), [s.settings])
  const show = (t: string | null | undefined) => (scan ? hideBrands(t, brands) || '' : t ?? '')
  const byNumber = useMemo(() => new Map(s.products.filter((p) => p.catalog_article_number).map((p) => [p.catalog_article_number!, p])), [s.products])

  // Catalogi: de opslag zoekt, met een korte pauze na het typen zodat niet elke toets een zoekopdracht wordt.
  useEffect(() => {
    const t = q.trim()
    if (t.length < 2 || supplierIds.length === 0) { setHits([]); setBusy(false); return }
    const n = ++seq.current
    setBusy(true)
    const timer = setTimeout(() => {
      searchCatalogArticles(db, { q: t, supplierIds: sources.off.length ? supplierIds : null, limit: 30 })
        .then((r) => { if (n === seq.current) setHits(r) })
        .catch(() => { if (n === seq.current) setHits([]) })
        .finally(() => { if (n === seq.current) setBusy(false) })
    }, 180)
    return () => clearTimeout(timer)
  }, [q, db, supplierIds, sources.off.length])

  // Alleen artikelen uit de catalogi: dat zijn de producten. Staat het artikel al als product vast, dan met verkoopprijs en voorraad.
  const rows: Row[] = [
    ...hits.map((a) => {
      const p = byNumber.get(a.article_number)
      return { key: `a${a.id}`, pick: (p ? { kind: 'product', product: p, article: a } : { kind: 'article', article: a }) as ArticlePick, hit: a, product: p }
    }),
  ]

  useEffect(() => {
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [])
  useEffect(() => {
    if (!open) return
    const place = () => { const r = ref.current?.getBoundingClientRect(); if (r) setPos({ left: r.left, top: r.bottom + 3, width: Math.max(r.width, 460) }) }
    place()
    window.addEventListener('scroll', place, true); window.addEventListener('resize', place)
    return () => { window.removeEventListener('scroll', place, true); window.removeEventListener('resize', place) }
  }, [open])
  // Een verzamelartikel bestel je niet zelf: eerst de variant kiezen.
  const pick = (r: Row) => {
    if (r.hit && (r.hit.variant_count ?? 0) > 0) { setChoose(r.hit); setOpen(false); return }
    onPick(r.pick); setQ(''); setOpen(false)
  }
  const pickVariant = (a: CatalogArticle) => {
    const p = byNumber.get(a.article_number)
    onPick(p ? { kind: 'product', product: p, article: a } : { kind: 'article', article: a }); setChoose(null); setQ('')
  }
  const supplierName = (id: string) => s.suppliers.find((x) => x.id === id)?.name ?? ''

  // Scanmodus, Enter: aangewezen treffer, anders exacte code, anders de enige treffer, anders de lijst laten kiezen.
  const enterScan = async (m: ScanMode) => {
    const t = q.trim()
    if (!t) return
    if (moved && rows[hl]) return pick(rows[hl])
    if (await m.onCode(t)) { setQ(''); setOpen(false); return }
    if (rows.length === 1) return pick(rows[0])
    if (rows.length === 0 && !busy) m.onNotFound(t)
    else setOpen(true)
  }
  const listOpen = open && pos && (!scan || q.trim().length > 0)

  return (
    <div className="combo" ref={ref}>
      <input
        id={id} ref={scan?.inputRef} value={open || scan ? q : label} placeholder={scan?.placeholder ?? (label || tx("Zoek op artikelnummer, artikelnummer leverancier, EAN of naam"))} autoComplete="off" spellCheck={false} role="combobox" aria-expanded={!!listOpen}
        aria-label={scan?.placeholder}
        onFocus={() => { setOpen(true); setHl(0); setMoved(false) }}
        onChange={(e) => { setQ(e.target.value); setOpen(true); setHl(0); setMoved(false) }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setMoved(true); setHl((h) => (scan && !moved ? 0 : Math.min(h + 1, rows.length - 1))) }
          if (e.key === 'ArrowUp') { e.preventDefault(); setMoved(true); setHl((h) => Math.max(h - 1, 0)) }
          if (e.key === 'Enter') { e.preventDefault(); if (scan) void enterScan(scan); else if (rows[hl]) pick(rows[hl]) }
          if (e.key === 'Escape') setOpen(false)
        }}
      />
      {listOpen && (
        <div className="combo-list article-list" role="listbox" style={{ left: pos.left, top: pos.top, width: pos.width, maxHeight: 420 }}>
          {q.trim().length < 2 ? <div className="muted small" style={{ padding: '8px 11px' }}>{tx("Typ minstens twee tekens. Zoekt in eigen artikelnummer, artikelnummer leverancier, EAN, naam en serie.")}</div>
            : rows.length === 0 ? <div className="muted small" style={{ padding: '8px 11px' }}>{busy ? tx("Zoeken…") : tx("Geen artikelen gevonden.")}</div>
            : rows.map((r, i) => {
              const a = r.hit, p = r.product
              return (
                <button key={r.key} type="button" role="option" aria-selected={i === hl} className={`article-row ${i === hl && (moved || !scan) ? 'hl' : ''}`} onMouseEnter={() => { setHl(i); setMoved(true) }} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(r)}>
                  <CatalogPhoto url={a?.image_url} alt={show(a?.name ?? p?.name)} className="thumb" />
                  <span className="article-main">
                    <span className="article-nrs"><span className="strong">{a?.article_number ?? p?.sku}</span>{a && <span className="muted"> · {a.supplier_sku}</span>}</span>
                    <span>{show(a?.name ?? p?.name)}</span>
                    {a?.parent_name && <small>{tx("Variant van {0}", show(a.parent_name))}</small>}
                    <small>{a ? `${supplierName(a.supplier_id)} · ${categoryName(a.category_code)}${a.series ? ` · ${a.series}` : ''}` : ''}</small>
                  </span>
                  <span className="article-side">
                    <span className="strong">{p ? eur(p.sale_price) : money(priceWithSurcharge(a?.price ?? null, s.suppliers.find((x) => x.id === a?.supplier_id)), a?.currency ?? 'EUR')}</span>
                    {a ? <ArticleStock a={a} product={p} free={free} /> : p ? <small>{tx("{0} vrij", free(p.id))}</small> : null}
                    {a && a.element_count > 0 && <small>{tx("+{0} elementen", a.element_count)}</small>}
                    {a && (a.variant_count ?? 0) > 0 && <Pill tone="info">{tx("{0} varianten", a.variant_count)}</Pill>}
                    {p && a && <Pill tone="info">{tx("In assortiment")}</Pill>}
                  </span>
                </button>
              )
            })}
          {busy && rows.length > 0 && <div className="muted small" style={{ padding: '6px 11px' }}>{tx("Zoeken…")}</div>}
        </div>
      )}
      {choose && <VariantsModal article={choose} onPick={pickVariant} onClose={() => setChoose(null)} show={scan ? show : undefined} />}
    </div>
  )
}

/** De varianten van een verzamelartikel (bij HA-CO de modellen uit de webwinkel), om er één te kiezen. */
export function VariantsModal({ article, onPick, onClose, show = (t) => t ?? '' }: { article: CatalogArticle; onPick: (a: CatalogArticle) => void; onClose: () => void; show?: (t: string | null | undefined) => string }) {
  const { db, s } = useApp()
  const [list, setList] = useState<CatalogListItem[] | null>(null)
  const [q, setQ] = useState('')
  useEffect(() => { catalogArticleVariants(db, article.id).then(setList).catch(() => setList([])) }, [db, article.id])
  const sup = s.suppliers.find((x) => x.id === article.supplier_id)
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const shown = (list ?? []).filter((x) => words.every((w) => `${x.name} ${x.article_number} ${x.supplier_sku}`.toLowerCase().includes(w)))
  return (
    <Modal wide title={tx("Kies een variant van {0}", show(article.name))} onClose={onClose} footer={<button className="btn" onClick={onClose}>{tx("Annuleren")}</button>}>
      <p className="muted small" style={{ marginTop: 0 }}><span className="strong">{article.article_number}</span> · {article.supplier_sku} · {sup?.name ?? ''}</p>
      {list && list.length > 8 && <input autoFocus style={{ marginBottom: 10 }} aria-label={tx("Variant zoeken")} placeholder={tx("Zoek een variant op naam of nummer")} value={q} onChange={(e) => setQ(e.target.value)} />}
      {list === null ? <Empty>{tx("Laden…")}</Empty> : shown.length === 0 ? <Empty>{tx("Geen varianten gevonden.")}</Empty> : (
        <div className="table-wrap flush"><table>
          <thead><tr><th></th><th>{tx("Artikelnummer")}</th><th>{tx("Variant")}</th><th className="num">{tx("Prijs")}</th></tr></thead>
          <tbody>{shown.map((x) => (
            <tr key={x.id} className="click" onClick={() => onPick(x)}>
              <td style={{ width: 64 }}><CatalogPhoto url={x.image_url} alt={show(x.name)} className="thumb" /></td>
              <td style={{ whiteSpace: 'nowrap' }}><span className="strong">{x.article_number}</span><div className="muted small">{x.supplier_sku}</div></td>
              <td>{show(x.name)}<div className="muted small">{categoryName(x.category_code)}</div></td>
              <td className="num" style={{ whiteSpace: 'nowrap' }}>{money(s.products.find((p) => p.catalog_article_number === x.article_number)?.sale_price ?? priceWithSurcharge(x.price, sup), x.currency)}</td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
    </Modal>
  )
}

/** De elementen van een artikel, om er direct een regel van te maken. */
export function ElementsModal({ article, onAdd, onClose }: { article: CatalogArticle; onAdd: (a: CatalogArticle) => void; onClose: () => void }) {
  const { db, s } = useApp()
  const [list, setList] = useState<ArticleHit[] | null>(null)
  const [added, setAdded] = useState<string[]>([])
  useEffect(() => { catalogArticleElements(db, article.id).then(setList).catch(() => setList([])) }, [db, article.id])
  const sup = s.suppliers.find((x) => x.id === article.supplier_id)?.name ?? ''
  return (
    <Modal wide title={tx("Elementen van {0}", article.name)} onClose={onClose} footer={<button className="btn primary" onClick={onClose}>{tx("Sluiten")}</button>}>
      <p className="muted small" style={{ marginTop: 0 }}><span className="strong">{article.article_number}</span> · {article.supplier_sku} · {sup}</p>
      {list === null ? <Empty>{tx("Laden…")}</Empty> : list.length === 0 ? <Empty>{tx("Dit artikel heeft geen elementen.")}</Empty> : (
        <div className="table-wrap flush"><table>
          <thead><tr><th></th><th>{tx("Artikelnummer")}</th><th>{tx("Artikel")}</th><th className="num">{tx("Prijs")}</th><th></th></tr></thead>
          <tbody>{list.map((x) => (
            <tr key={x.id}>
              <td style={{ width: 64 }}><CatalogPhoto url={x.image_url} alt={x.name} className="thumb" /></td>
              <td style={{ whiteSpace: 'nowrap' }}><span className="strong">{x.article_number}</span><div className="muted small">{x.supplier_sku}</div></td>
              <td>{x.name}<div className="muted small">{categoryName(x.category_code)}</div></td>
              <td className="num" style={{ whiteSpace: 'nowrap' }}>{money(s.products.find((p) => p.catalog_article_number === x.article_number)?.sale_price ?? priceWithSurcharge(x.price, s.suppliers.find((y) => y.id === x.supplier_id)), x.currency)}</td>
              <td style={{ textAlign: 'right' }}><button type="button" className="btn sm" onClick={() => { onAdd(x); setAdded((v) => [...v, x.id]) }}><Plus size={14} />{added.includes(x.id) ? tx("Nog een") : tx("Toevoegen")}</button></td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
    </Modal>
  )
}

/** Eigen artikelnummers bij artikelnummers van de leverancier, voor een lijst of artikelkaart in Catalogi. */
export function useArticleNumbers(supplierId: string | undefined, skus: string[]) {
  const { db, s } = useApp()
  const [m, setM] = useState<Map<string, CatalogArticle>>(new Map())
  const key = skus.join('|')
  useEffect(() => {
    if (!supplierId || !skus.length) return
    let live = true
    catalogArticlesBySku(db, supplierId, skus).then((r) => { if (live) setM((cur) => new Map([...cur, ...r.map((a) => [a.supplier_sku.toLowerCase(), a] as const)])) }).catch(() => {})
    return () => { live = false }
  }, [db, supplierId, key]) // eslint-disable-line
  const article = (sku: string) => m.get(sku.trim().toLowerCase())
  /** Het product onder Instellingen dat uit dit catalogusartikel komt. */
  const product = (sku: string) => { const a = article(sku); return a ? s.products.find((p) => p.catalog_article_number === a.article_number) : undefined }
  return { article, product }
}

/** Eigen artikelnummer eerst, daaronder dat van de leverancier. */
export function ArticleNumbers({ own, supplier, extra }: { own?: string; supplier: string; extra?: string }) {
  return (
    <>
      <span className="strong">{own ?? supplier}</span>
      {own && <div className="muted small">{supplier}</div>}
      {extra && extra !== supplier && <div className="muted small">{extra}</div>}
    </>
  )
}

/** De vastgelegde elementen van een artikel (catalog_article_elements). null zolang ze laden of als het artikel nog geen eigen nummer heeft. */
export function useStoredElements(article: CatalogArticle | undefined) {
  const { db } = useApp()
  const [list, setList] = useState<ArticleHit[] | null>(null)
  useEffect(() => {
    if (!article) return
    let live = true
    catalogArticleElements(db, article.id).then((r) => { if (live) setList(r) }).catch(() => {})
    return () => { live = false }
  }, [db, article?.id]) // eslint-disable-line
  return article ? list : null
}
