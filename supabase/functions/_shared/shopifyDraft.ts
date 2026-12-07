// Kassaverkoop van HDB (Handmade Bali Treasures SL) als conceptorder (draft order) in de Shopify van HomeDecoBali
// (opdracht Rick 11 november 2026). Zuivere functies zonder Deno of browser, zodat de edge function hdb-shopify
// en de tests (vitest) dezelfde opbouw gebruiken.
//
// Wat erin gaat is wat tot nu toe met de hand in Shopify werd ingevoerd: de artikelen (gekoppeld aan de variant,
// zodat Shopify de voorraad bijhoudt), aantal, verkochte prijs, korting, de klant (als die bekend is) en een notitie
// met factuurnummer, verkooporder, verkoper en betaalwijze. Het ordernummer kent Shopify zelf toe.

export const SHOPIFY_API_VERSION = '2026-07'

export interface ShopifySaleLine {
  /** Eigen artikelnummer (HDB-ACC-...) of DIVERSEN. */
  article_number: string
  /** Artikelnummer van HDB (Shopify SKU), leeg als onbekend. */
  sku: string
  description: string
  qty: number
  /** Verkoopprijs per stuk incl. IVA, zoals aan de kassa. */
  unit_price: number
  discount_pct: number
  vat_rate: number
  /** Numerieke id of gid van de Shopify-variant; null = los artikel (custom line item) zonder voorraadkoppeling. */
  variant_id: string | null
}

export interface ShopifySaleCustomer {
  name: string; company: string; email: string; phone: string; tax_id: string
  address: string; postal_code: string; city: string; province: string; country: string
}

export interface ShopifySale {
  invoice_number: string
  invoice_date: string
  order_number: string
  salesperson: string
  /** Betaalwijzen met bedrag, zoals op de factuur geboekt. */
  payments: { method: string; amount: number }[]
  /** null = kassaverkoop zonder klantgegevens. */
  customer: ShopifySaleCustomer | null
  lines: ShopifySaleLine[]
  total: number
  currency?: string
}

// PIN in hoofdletters: zo staat de betaalmethode ook in Shopify (opdracht Rick 28 november 2026).
const METHOD: Record<string, string> = { pin: 'PIN', contant: 'Contant', overboeking: 'Overboeking', online: 'Online', verrekening: 'Verrekening' }
export const methodLabel = (m: string) => METHOD[m] ?? m

const money = (n: number) => (Math.round(n * 100) / 100).toFixed(2)
const eur = (n: number) => `€ ${money(n).replace('.', ',')}`

/** gid van een variant, ook als de id al een gid is. */
export const variantGid = (id: string) => (id.startsWith('gid://') ? id : `gid://shopify/ProductVariant/${id}`)

/** Landcode (ISO 3166-1 alpha-2) uit het land zoals het bij de klant staat. Onbekend = null (dan geen adres). */
export function countryCode(raw: string): string | null {
  const v = raw.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  if (!v) return 'ES'
  if (/^[a-z]{2}$/.test(v)) return v.toUpperCase()
  const map: [RegExp, string][] = [
    [/^(espana|spanje|spain|spanien|espagne)$/, 'ES'], [/^(nederland|netherlands|the netherlands|holland|paises bajos|holanda)$/, 'NL'],
    [/^(belgie|belgium|belgica|belgique|belgien)$/, 'BE'], [/^(duitsland|germany|alemania|deutschland)$/, 'DE'],
    [/^(frankrijk|france|francia)$/, 'FR'], [/^(verenigd koninkrijk|united kingdom|uk|great britain|engeland|england|reino unido)$/, 'GB'],
    [/^(ierland|ireland|irlanda)$/, 'IE'], [/^(portugal)$/, 'PT'], [/^(italie|italy|italia)$/, 'IT'],
    [/^(zweden|sweden|suecia)$/, 'SE'], [/^(noorwegen|norway|noruega)$/, 'NO'], [/^(denemarken|denmark|dinamarca)$/, 'DK'],
    [/^(finland|finlandia)$/, 'FI'], [/^(zwitserland|switzerland|suiza)$/, 'CH'], [/^(oostenrijk|austria)$/, 'AT'],
    [/^(luxemburg|luxembourg|luxemburgo)$/, 'LU'], [/^(polen|poland|polonia)$/, 'PL'],
  ]
  return map.find(([re]) => re.test(v))?.[1] ?? null
}

// Provincies van Spanje met de code die Shopify verwacht (ISO 3166-2:ES zonder "ES-"). Namen zonder accenten en in
// kleine letters, in het Spaans en de gangbare andere vormen (Valenciaans, Catalaans, Baskisch, Galicisch, Engels).
const ES_PROVINCES: [string, string[]][] = [
  ['C', ['a coruna', 'la coruna', 'coruna']], ['VI', ['alava', 'araba', 'araba/alava']], ['AB', ['albacete']],
  ['A', ['alicante', 'alacant', 'alicante/alacant']], ['AL', ['almeria']], ['O', ['asturias']], ['AV', ['avila']],
  ['BA', ['badajoz']], ['PM', ['baleares', 'illes balears', 'islas baleares', 'balears', 'balearic islands']], ['B', ['barcelona']],
  ['BU', ['burgos']], ['CC', ['caceres']], ['CA', ['cadiz']], ['S', ['cantabria']], ['CS', ['castellon', 'castello', 'castellon/castello']],
  ['CE', ['ceuta']], ['CR', ['ciudad real']], ['CO', ['cordoba']], ['CU', ['cuenca']], ['GI', ['girona', 'gerona']],
  ['GR', ['granada']], ['GU', ['guadalajara']], ['SS', ['guipuzcoa', 'gipuzkoa']], ['H', ['huelva']], ['HU', ['huesca']],
  ['J', ['jaen']], ['LO', ['la rioja', 'rioja']], ['GC', ['las palmas']], ['LE', ['leon']], ['L', ['lleida', 'lerida']],
  ['LU', ['lugo']], ['M', ['madrid']], ['MA', ['malaga']], ['ML', ['melilla']], ['MU', ['murcia', 'region de murcia']],
  ['NA', ['navarra', 'nafarroa']], ['OR', ['ourense', 'orense']], ['P', ['palencia']], ['PO', ['pontevedra']],
  ['SA', ['salamanca']], ['TF', ['santa cruz de tenerife', 'tenerife']], ['SG', ['segovia']], ['SE', ['sevilla', 'seville']],
  ['SO', ['soria']], ['T', ['tarragona']], ['TE', ['teruel']], ['TO', ['toledo']], ['V', ['valencia', 'valencia/valencia']],
  ['VA', ['valladolid']], ['BI', ['vizcaya', 'bizkaia', 'biscay']], ['ZA', ['zamora']], ['Z', ['zaragoza', 'saragossa']],
]
const plain = (s: string) => s.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ')

/**
 * Provinciecode voor Shopify (MailingAddressInput.provinceCode; de Admin API kent geen vrije provincienaam).
 * Spanje: naam of code (Alicante, Alacant, A, ES-A) wordt de code. Ander land: alleen een ingevulde code
 * (bijv. NH) gaat mee. Onbekend = null, dan blijft de provincie weg en de rest van het adres gaat wel mee.
 */
export function provinceCode(raw: string, country: string): string | null {
  const v = plain(raw)
  if (!v) return null
  const code = v.replace(/^[a-z]{2}-/, '').toUpperCase()
  if (country === 'ES') {
    if (ES_PROVINCES.some(([c]) => c === code)) return code
    return ES_PROVINCES.find(([, names]) => names.includes(v))?.[0] ?? null
  }
  return /^[A-Z0-9]{1,3}$/.test(code) ? code : null
}

/** Voornaam en achternaam: het laatste woord is de achternaam (Shopify vraagt ze apart). */
export function splitName(full: string): { firstName: string; lastName: string } {
  const parts = full.trim().split(/\s+/).filter(Boolean)
  if (parts.length <= 1) return { firstName: '', lastName: parts[0] ?? '' }
  return { firstName: parts.slice(0, -1).join(' '), lastName: parts[parts.length - 1] }
}

/** Tag met het factuurnummer: hiermee is een conceptorder in Shopify terug te vinden en dubbel aanmaken te voorkomen. */
export const invoiceTag = (invoiceNumber: string) => `Bella Flow ${invoiceNumber}`

/** De invoer voor draftOrderCreate (GraphQL Admin API). */
export function draftOrderInput(sale: ShopifySale) {
  const currencyCode = sale.currency ?? 'EUR'
  const lineItems = sale.lines.map((l) => {
    const discount = l.discount_pct > 0
      ? { appliedDiscount: { valueType: 'PERCENTAGE', value: Math.round(l.discount_pct * 100) / 100, title: 'Korting kassa', description: `${l.discount_pct}% korting aan de kassa` } }
      : {}
    if (l.variant_id) {
      // Gekoppeld aan de variant: Shopify houdt de voorraad bij. De prijs is de prijs aan de kassa, ook als die afwijkt.
      return { variantId: variantGid(l.variant_id), quantity: l.qty, priceOverride: { amount: money(l.unit_price), currencyCode }, ...discount }
    }
    // Los artikel (DIVERSEN of een artikel dat in Shopify niet gevonden is): titel, prijs en SKU zoals op de factuur.
    return {
      title: l.description || l.article_number, quantity: l.qty, originalUnitPriceWithCurrency: { amount: money(l.unit_price), currencyCode },
      sku: l.sku || (l.article_number === 'DIVERSEN' ? '' : l.article_number), taxable: l.vat_rate > 0, requiresShipping: false, ...discount,
    }
  })

  const pays = sale.payments.filter((p) => p.amount !== 0)
  const methods = [...new Set(pays.map((p) => methodLabel(p.method)))]
  const c = sale.customer
  const hasOrder = !!sale.order_number && sale.order_number !== sale.invoice_number
  const note = [
    'Kassaverkoop Bella Campoamor (Bella Flow)',
    `Factuur: ${sale.invoice_number} van ${sale.invoice_date.slice(0, 10).split('-').reverse().join('-')}`,
    // Kassaverkoop: geen verkooporder (besluit Rick 13 november 2026); oude verkopen hadden er nog een.
    hasOrder ? `Verkooporder: ${sale.order_number}` : '',
    sale.salesperson ? `Verkoper: ${sale.salesperson}` : '',
    pays.length ? `Betaald: ${pays.map((p) => `${methodLabel(p.method)} ${eur(p.amount)}`).join(', ')}` : '',
    `Totaal: ${eur(sale.total)}`,
    c?.tax_id ? `NIF / NIE / paspoort: ${c.tax_id}` : '',
  ].filter(Boolean).join('\n')

  const customAttributes = [
    { key: 'Factuur', value: sale.invoice_number },
    ...(hasOrder ? [{ key: 'Verkooporder', value: sale.order_number }] : []),
    ...(sale.salesperson ? [{ key: 'Verkoper', value: sale.salesperson }] : []),
    ...(methods.length ? [{ key: 'Betaalwijze', value: methods.join(', ') }] : []),
  ]
  const tags = ['Bella Flow', 'Kassa Bella Campoamor', invoiceTag(sale.invoice_number), ...methods]

  const input: Record<string, unknown> = { lineItems, note, tags, customAttributes, presentmentCurrencyCode: currencyCode }
  if (c) {
    if (c.email.trim()) input.email = c.email.trim()
    if (c.phone.trim()) input.phone = c.phone.trim()
    const cc = countryCode(c.country)
    if (cc && (c.address.trim() || c.city.trim())) {
      const pc = provinceCode(c.province ?? '', cc)
      const address = {
        ...splitName(c.name), company: c.company, address1: c.address, zip: c.postal_code, city: c.city, countryCode: cc,
        ...(pc ? { provinceCode: pc } : {}),
        ...(c.phone.trim() ? { phone: c.phone.trim() } : {}),
      }
      input.billingAddress = address
      input.shippingAddress = address
    }
  }
  return input
}

/**
 * Betalingen voor orderCreateManualPayment, zodat Shopify de betaalmethode toont (PIN, Contant, ...) in plaats van
 * "manual" (opdracht Rick 28 november 2026). Eén betaalwijze: zonder bedrag, Shopify boekt dan het openstaande bedrag.
 * Meer betaalwijzen: per betaalwijze met bedrag (Shopify staat een bedrag alleen toe op Shopify Plus; anders valt de
 * edge function terug op één betaling met de samengevoegde naam, zie combinedPayment).
 */
export function manualPayments(sale: ShopifySale): { name: string; amount: number | null }[] {
  const byMethod = new Map<string, number>()
  for (const p of sale.payments) if (p.amount > 0) byMethod.set(methodLabel(p.method), (byMethod.get(methodLabel(p.method)) ?? 0) + p.amount)
  const list = [...byMethod].map(([name, amount]) => ({ name, amount: Math.round(amount * 100) / 100 }))
  if (list.length === 1) return [{ name: list[0].name, amount: null }]
  return list
}

/** Terugval bij meerdere betaalwijzen zonder Shopify Plus: één betaling voor het geheel, bijv. "PIN + Contant". */
export const combinedPayment = (payments: { name: string }[]) => ({ name: payments.map((p) => p.name).join(' + '), amount: null })

export const moneyInput = (amount: number, currencyCode = 'EUR') => ({ amount: money(amount), currencyCode })

/** Shopify verwerkt een net omgezette conceptorder nog even: dan "Order is temporarily unavailable to be modified." */
export const isOrderBusy = (message: string) => /temporarily unavailable|being (processed|modified)/i.test(message)

/** Wachttijden (ms) tussen pogingen zolang de bestelling nog bezig is; samen ruim 20 seconden. */
export const BUSY_RETRY_DELAYS = [1500, 2500, 4000, 5000, 8000]

/**
 * Voert `attempt` uit en probeert opnieuw zolang Shopify meldt dat de bestelling nog bezig is (#HDB26-1885,
 * 1 december 2026). `attempt` geeft de foutmelding terug ('' = gelukt) of gooit een fout. Andere fouten: meteen terug.
 */
export async function retryWhileBusy(
  attempt: () => Promise<string>,
  sleep: (ms: number) => Promise<unknown> = (ms) => new Promise((r) => setTimeout(r, ms)),
  delays: number[] = BUSY_RETRY_DELAYS,
): Promise<string> {
  for (let i = 0; ; i++) {
    let err: string
    try { err = await attempt() } catch (e) { err = e instanceof Error ? e.message : String(e) }
    if (!err || !isOrderBusy(err) || i >= delays.length) return err
    await sleep(delays[i])
  }
}

/** Foutmeldingen van Shopify (userErrors) als één regel tekst. */
export function userErrorText(errors: { field?: string[] | null; message: string }[] | null | undefined) {
  return (errors ?? []).map((e) => (e.field?.length ? `${e.field.join('.')}: ${e.message}` : e.message)).join('; ')
}

export const DRAFT_ORDER_CREATE = `mutation draftOrderCreate($input: DraftOrderInput!) {
  draftOrderCreate(input: $input) { draftOrder { id name } userErrors { field message } }
}`
export const DRAFT_ORDER_COMPLETE = `mutation draftOrderComplete($id: ID!, $paymentPending: Boolean) {
  draftOrderComplete(id: $id, paymentPending: $paymentPending) { draftOrder { id name status order { id name } } userErrors { field message } }
}`
export const ORDER_MANUAL_PAYMENT = `mutation orderCreateManualPayment($id: ID!, $amount: MoneyInput, $paymentMethodName: String) {
  orderCreateManualPayment(id: $id, amount: $amount, paymentMethodName: $paymentMethodName) { order { id displayFinancialStatus } userErrors { field message } }
}`
export const ORDER_PAYMENT_STATUS = `query orderPaymentStatus($id: ID!) {
  order(id: $id) { id displayFinancialStatus canMarkAsPaid }
}`
export const ORDER_MARK_AS_PAID = `mutation orderMarkAsPaid($input: OrderMarkAsPaidInput!) {
  orderMarkAsPaid(input: $input) { order { id displayFinancialStatus } userErrors { field message } }
}`
export const DRAFT_ORDER_BY_TAG = `query draftOrderByTag($q: String!) {
  draftOrders(first: 1, query: $q) { nodes { id name status order { id name } } }
}`

// Afhandelen (besluit Rick 7 december 2026, vervangt "HDB handelt zelf af" van 11 november 2026): een kassaverkoop met pin
// staat in Shopify direct op Afgehandeld. Een bestelling kan meerdere fulfillment orders hebben (een los artikel komt apart,
// #HDB26-1886) en op verschillende locaties staan: per fulfillment order één fulfillmentCreate, zonder tracking en zonder
// bericht aan de klant. Rechten van de app: read_ en write_merchant_managed_fulfillment_orders.

export const ORDER_FULFILLMENT_ORDERS = `query orderFulfillmentOrders($id: ID!) {
  order(id: $id) { id fulfillmentOrders(first: 50) { nodes { id status assignedLocation { name } } } }
}`
export const FULFILLMENT_CREATE = `mutation fulfillmentCreate($fulfillment: FulfillmentInput!) {
  fulfillmentCreate(fulfillment: $fulfillment) { fulfillment { id status } userErrors { field message } }
}`

export interface ShopifyFulfillmentOrder { id: string; status: string; assignedLocation?: { name: string | null } | null }

/** Alleen wat nog open staat; afgehandeld, gesloten of geannuleerd blijft staan, zodat opnieuw versturen geen fout geeft. */
export const FULFILLABLE_STATUSES = ['OPEN', 'IN_PROGRESS']
export const toFulfil = (nodes: ShopifyFulfillmentOrder[]) => nodes.filter((n) => FULFILLABLE_STATUSES.includes(n.status))

/** Invoer voor fulfillmentCreate: de hele fulfillment order (zonder regels = alles), geen tracking, geen bericht aan de klant. */
export const fulfillmentInput = (fulfillmentOrderId: string) => ({ lineItemsByFulfillmentOrder: [{ fulfillmentOrderId }], notifyCustomer: false })

/** Net na het omzetten heeft Shopify de fulfillment orders soms nog niet aangemaakt; deze melding telt als "nog bezig". */
export const FULFILLMENT_NOT_READY = 'Fulfillment orders are temporarily unavailable (nog niet aangemaakt door Shopify).'

type GraphqlCall = <T>(query: string, variables: Record<string, unknown>) => Promise<T>

/**
 * Handelt alles af wat op de bestelling open staat. Geeft de fouten terug (leeg = gelukt of niets meer open); gooit niet,
 * zodat de kassaverkoop nooit blokkeert. Wacht met retryWhileBusy zolang de bestelling bezig is of de fulfillment orders
 * er nog niet zijn.
 */
export async function fulfillOrder(
  call: GraphqlCall, orderId: string,
  sleep?: (ms: number) => Promise<unknown>, delays?: number[],
): Promise<{ fulfilled: number; errors: string[] }> {
  let open: ShopifyFulfillmentOrder[] = []
  const loadErr = await retryWhileBusy(async () => {
    const r = await call<{ order: { fulfillmentOrders: { nodes: ShopifyFulfillmentOrder[] } } | null }>(ORDER_FULFILLMENT_ORDERS, { id: orderId })
    const nodes = r.order?.fulfillmentOrders.nodes ?? []
    if (!nodes.length) return FULFILLMENT_NOT_READY
    open = toFulfil(nodes)
    return ''
  }, sleep, delays)
  if (loadErr) return { fulfilled: 0, errors: [loadErr] }

  const errors: string[] = []
  let fulfilled = 0
  for (const fo of open) {
    const err = await retryWhileBusy(async () => {
      const r = await call<{ fulfillmentCreate: { fulfillment: { id: string } | null; userErrors: { field?: string[] | null; message: string }[] } }>(
        FULFILLMENT_CREATE, { fulfillment: fulfillmentInput(fo.id) },
      )
      return r.fulfillmentCreate.fulfillment ? '' : userErrorText(r.fulfillmentCreate.userErrors) || 'onbekende reden'
    }, sleep, delays)
    if (err) errors.push(fo.assignedLocation?.name ? `${fo.assignedLocation.name}: ${err}` : err)
    else fulfilled++
  }
  return { fulfilled, errors }
}

// Betaling vastleggen met terugval (opdracht Rick 7 december 2026). De handmatige betaalmethode "PIN" is uit de
// Shopify-instellingen van HDB verwijderd (webklanten zagen hem in de checkout) en komt niet terug. Weigert Shopify de
// betaalnaam, dan zet orderMarkAsPaid de bestelling toch op Betaald (betaalmethode "manual"); de kassaverkoop blokkeert nooit.
// Tags, customAttributes (Betaalwijze = PIN) en notitie blijven zoals ze zijn: daaraan herkent HDB de pinverkopen.

export type PaymentOutcome =
  /** Betaling met de naam van de betaalwijze geboekt. */
  | 'betaald'
  /** Fout gemeld, maar de bestelling bleek al betaald (bijv. antwoord kwam niet aan). */
  | 'al_betaald'
  /** Betaalnaam geweigerd; orderMarkAsPaid heeft de bestelling op Betaald gezet. */
  | 'terugval'
  /** Beide mislukt: de bestelling staat als nog te betalen. */
  | 'mislukt'

/**
 * Legt de betaling vast op een net omgezette bestelling. Eerst orderCreateManualPayment met de naam van de betaalwijze
 * (bij meerdere: per betaalwijze, anders één met de samengevoegde naam). Mislukt dat, dan de status lezen: al betaald =
 * klaar; anders, als het kan, orderMarkAsPaid (volledig openstaand bedrag). Elke poging leest eerst opnieuw de status,
 * zodat er nooit dubbel wordt geboekt. Gooit niet; `note` is de melding voor de wachtrij ('' = geen melding).
 */
export async function recordPayment(
  call: GraphqlCall, order: { id: string; name: string }, payments: { name: string; amount: number | null }[], currencyCode = 'EUR',
  sleep?: (ms: number) => Promise<unknown>, delays?: number[],
): Promise<{ outcome: PaymentOutcome; note: string }> {
  const pay = (p: { name: string; amount: number | null }) => retryWhileBusy(async () => {
    const r = await call<{ orderCreateManualPayment: { userErrors: { field?: string[] | null; message: string }[] } }>(ORDER_MANUAL_PAYMENT, {
      id: order.id, paymentMethodName: p.name, ...(p.amount !== null ? { amount: moneyInput(p.amount, currencyCode) } : {}),
    })
    return userErrorText(r.orderCreateManualPayment.userErrors)
  }, sleep, delays)

  let failed = ''
  const name = payments.map((p) => p.name).join(' + ')
  try {
    let err = await pay(payments[0])
    // Bedrag per betaalwijze kan alleen op Shopify Plus: dan één betaling met de samengevoegde naam.
    if (err && payments.length > 1) err = await pay(combinedPayment(payments))
    else for (const p of payments.slice(1)) { if (err) break; err = await pay(p) }
    failed = err
  } catch (e) { failed = e instanceof Error ? e.message : String(e) }
  if (!failed) return { outcome: 'betaald', note: '' }

  // Terugval. Per poging eerst de status: betaald = klaar (door ons of al eerder), anders markeren als betaald.
  let marked = false
  let paid = false
  const fallback = await retryWhileBusy(async () => {
    const s = await call<{ order: { id: string; displayFinancialStatus: string | null; canMarkAsPaid: boolean } | null }>(ORDER_PAYMENT_STATUS, { id: order.id })
    if (!s.order) return 'bestelling niet gevonden'
    if (s.order.displayFinancialStatus === 'PAID') { paid = true; return '' }
    if (!s.order.canMarkAsPaid) return `kan niet als betaald worden gemarkeerd (status ${s.order.displayFinancialStatus ?? 'onbekend'})`
    marked = true
    const r = await call<{ orderMarkAsPaid: { order: { id: string; displayFinancialStatus: string | null } | null; userErrors: { field?: string[] | null; message: string }[] } }>(
      ORDER_MARK_AS_PAID, { input: { id: order.id } },
    )
    const err = userErrorText(r.orderMarkAsPaid.userErrors)
    if (!err && r.orderMarkAsPaid.order) { paid = true; return '' }
    return err || 'onbekende reden'
  }, sleep, delays)

  if (paid && !marked) return { outcome: 'al_betaald', note: '' }
  if (paid) return { outcome: 'terugval', note: `Bestelling ${order.name} staat op Betaald, maar Shopify weigerde de betaalnaam ${name} (${failed}); betaalmethode staat als manual.` }
  return {
    outcome: 'mislukt',
    note: `Bestelling ${order.name} staat in Shopify als nog te betalen: betaling vastleggen lukte niet (${failed}; markeren als betaald: ${fallback}). Markeer hem in Shopify zelf als betaald.`,
  }
}
