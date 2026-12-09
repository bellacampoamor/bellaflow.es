// Domeintypes. Veldnamen zijn gelijk aan de kolommen in supabase/migrations.

export interface Settings {
  id: string; company_name: string; tax_id: string; address: string; postal_code: string; city: string
  /** Open boekjaar (jaarafsluiting, besluit Rick 13 november 2026): het jaar in elk nieuw documentnummer. Leeg = jaar van de datum. */
  fiscal_year?: number | null
  /** Testperiode (13 november 2026): leeg = nog niet live; testgegevens wissen kan dan. Datum = live sinds. */
  live_since?: string | null
  /** Laatste keer testgegevens gewist, en door wie. */
  test_wiped_at?: string | null; test_wiped_by?: string
  province: string; phone: string; email: string; iban: string
  /** Handelsnaam (besluit Rick 10 november 2026): de naam op documenten en in klantmails. company_name is de juridische naam (razón social), voor de juridische regel en het CIF. Leeg = de juridische naam. */
  trade_name?: string
  payment_days: number; invoice_footer: string
  prefix_sales_order: string; prefix_purchase: string; prefix_receipt: string; prefix_delivery: string; prefix_invoice: string; prefix_transport: string; prefix_proforma: string
  /** Voorvoegsel van de eenvoudige facturen (kassa) van Bella, standaard FS-BELLA, en van HDB, standaard FS-HDB. */
  prefix_invoice_simplified?: string; prefix_invoice_simplified_hdb?: string
  /** Voorvoegsel van de kassabonnen die contant zijn betaald (besluit Rick 28 november 2026), elk een eigen reeks: Bella standaard FSE-BELLA, HDB standaard FSE-HDB. Met pin betaald blijft FS-BELLA / FS-HDB. */
  prefix_invoice_simplified_cash?: string; prefix_invoice_simplified_hdb_cash?: string
  /** Voorvoegsels van de creditfacturen (facturas rectificativas): gewoon FR, kassa Bella FRS-BELLA, kassa HDB FRS-HDB. Elk een eigen reeks. */
  prefix_invoice_credit?: string; prefix_invoice_credit_simplified?: string; prefix_invoice_credit_simplified_hdb?: string
  /** Afdruktaal van de eenvoudige factuur (kassa), standaard Spaans. */
  language_invoice_simplified?: DocumentLanguage
  /** Afdrukformaat van de eenvoudige factuur (kassa): A4 (standaard) of kassabon op een thermische printer van 80 mm. */
  print_invoice_simplified?: 'a4' | 'bon80'
  /** Merknamen die aan de kassa vindbaar zijn maar niet op bon, factuur of omschrijving komen (komma's of regels). Leeg = standaardlijst. */
  hidden_brands?: string
  /** Logo (linksboven) en beeldmerk (klein onderaan) op de eenvoudige factuur: data-URL of pad in public/. */
  logo_bella?: string; mark_bella?: string; logo_hdb?: string; mark_hdb?: string
  /** Tweede bedrijf aan de kassa: Handmade Bali Treasures SL (HomeDecoBali), buiten de boekhouding van Bella. */
  hdb_company_name?: string; hdb_trade_name?: string; hdb_tax_id?: string; hdb_address?: string; hdb_postal_code?: string; hdb_city?: string
  hdb_province?: string; hdb_country?: string; hdb_phone?: string; hdb_email?: string
  /** Kassaverkoop van HDB in Shopify (11 november 2026): true (standaard) = de conceptorder wordt meteen een bestelling, als betaald, met het ordernummer van Shopify; false = blijft conceptorder. */
  hdb_shopify_complete?: boolean
  /** Kassaverkopen van HDB naar Shopify sturen (aan/uit, 13 november 2026). Leeg = aan. */
  hdb_shopify_enabled?: boolean
  /** Naam van de winkel in Shopify (admin.shopify.com/store/<naam>), alleen voor de links naar de bestelling. */
  hdb_shopify_store?: string
  /** Automatisch mailen aan de klant, per document (besluit Rick 8 november 2026). Ontbreekt een waarde, dan geldt MAIL_DEFAULTS. */
  mail_sales_order?: boolean; mail_invoice?: boolean; mail_invoice_simplified?: boolean; mail_signed_note?: boolean
  delivery_note_mode: 'papier' | 'digitaal'; shop_email: string; language_purchase_order: Language; language_lists: ListLanguage; language_sales_order: DocumentLanguage; language_delivery_note: DocumentLanguage; language_invoice: DocumentLanguage
}
export interface Warehouse {
  id: string; code: string; name: string; kind: 'winkel' | 'magazijn' | 'extern'
  address: string; postal_code: string; city: string; phone: string; contact_name: string
  receives_goods: boolean; ships_goods: boolean; is_active: boolean
  latitude: number | null; longitude: number | null; is_route_origin: boolean
}
export interface Supplier {
  id: string; name: string; vat_number: string; contact_name: string; email: string; phone: string
  address: string; postal_code: string; city: string; country: string; lead_time_days: number; payment_terms: string
  notes: string; is_active: boolean
  /** Afkorting van drie hoofdletters, het begin van het eigen artikelnummer (LOL-...). */
  code?: string | null
  /** Toeslag in procenten op de prijs van de leverancier, voor transport en distributie naar Spanje. Onzichtbaar in de verkooporder. */
  price_surcharge_pct?: number
}
export type Language = 'es' | 'nl' | 'en'
export type DocumentLanguage = Language | 'klant'
/** Taal van lijsten (Rapportage): standaard de schermtaal, tenzij onder Instellingen een vaste taal gekozen is. */
export type ListLanguage = Language | 'scherm'
export interface Customer {
  id: string; kind: 'particulier' | 'zakelijk'; name: string; company: string; tax_id: string
  email: string; phone: string; language: Language; address: string; postal_code: string
  city: string; province: string; country: string; notes: string
}
// Medewerker (tabel salespeople). Rol: verkoper, administratie of beheerder. Database-toegang volgt later.
export type StaffRole = 'verkoper' | 'administratie' | 'beheerder'
export interface Salesperson { id: string; name: string; email: string; phone: string; is_active: boolean; role?: StaffRole; /** Inlogaccount (auth.users), gezet door de database. */ user_id?: string | null }
export interface Product {
  id: string; sku: string; name: string; collection: string; category: string; material: string
  color: string; dimensions: string; weight_kg: number; colli: number; purchase_price: number
  sale_price: number; vat_rate: number; supplier_id: string | null; min_stock: number; is_active: boolean; volume_m3: number
  /** Eigen artikelnummer van het catalogusartikel waar dit product uit komt. */
  catalog_article_number?: string | null
  /** Spaanse naam van de leverancier (HomeDecoBali), gevuld door de database (migratie 20261111090000). */
  name_es?: string | null
  /** Artikelnummer van HomeDecoBali zelf (bijv. LI26010081), gevuld door de database (migratie 20261128120000). */
  hdb_sku?: string | null
}
/** Artikel uit de dealershowroom van een leverancier, op variantniveau. Kolommen gelijk aan supplier_showroom_items. */
export interface SupplierShowroomItem {
  id: string; supplier_name: string; supplier_sku: string; name: string; ean: string; series: string
  /** Categorieën van de showroom, gescheiden door " | ". */
  categories: string
  price: number | null; currency: string; available_date: string | null; available_text: string
  image_url: string; product_url: string; scraped_at: string
  /** Gezet door de nachtelijke sync: false = niet meer in de showroom; listed false = alleen als element. */
  active?: boolean; listed?: boolean
  /** Eigenschappen die bij bestellen ingevuld moeten worden, zoals Stofkleur of Pootkleur (HA-CO). */
  properties?: string[]
  /** Artikelnummer van de leverancier waar dit een andere uitvoering van is (HA-CO: Parent). */
  parent_sku?: string
}
/** Details van een showroomartikel van de productpagina: specificaties en de elementen die erbij besteld kunnen worden. */
export interface ShowroomSpec { label: string; value: string }
export interface SupplierShowroomDetail {
  id: string; supplier_name: string; supplier_sku: string
  specifications: ShowroomSpec[]
  /** Artikelnummers onder "Elementen" op de productpagina, in de volgorde van de showroom. */
  elements: string[]
  scraped_at: string
}
/**
 * Artikel uit de catalogus van een leverancier met een eigen, vast artikelnummer: LLL-CCC-0000000000
 * (afkorting leverancier, afkorting categorie, tiencijferig volgnummer). Ook elementen hebben er een.
 * Staat niet in de Snapshot: met tienduizenden artikelen per leverancier zoekt de opslag zelf (zie Driver).
 */
export interface CatalogArticle {
  id: string; article_number: string; supplier_id: string; supplier_sku: string; ean: string; name: string
  category_code: string; series: string; price: number | null; currency: string; image_url: string
  source: 'showroom' | 'webshop' | 'haco' | 'hdb' | 'suns'; active: boolean; created_at: string
  /** Alle foto's van het artikel, de eerste is image_url (HA-CO: eerst uit het bestelportaal, daarna uit de webwinkel). */
  images?: string[]
  /** Variant van een verzamelartikel (HA-CO: model uit de webwinkel), anders leeg. */
  variant_of?: string | null
  /**
   * Voorraad die de leverancier opgeeft. Bij HomeDecoBali is dat de voorraad in het magazijn van Bella, en daarmee de
   * beschikbare voorraad aan de kassa (besluit Rick 18 november 2026). Leeg = onbekend.
   */
  supplier_stock?: number | null
}
/** Koppeling artikel en element (subartikel), op de eigen id's. */
export interface CatalogArticleElement { parent_id: string; element_id: string; position: number }
export interface ArticleHit extends CatalogArticle {
  element_count: number
  /** Aantal actieve varianten; groter dan 0 = verzamelartikel, je kiest eerst een variant. */
  variant_count?: number
  /** Naam van het verzamelartikel waar deze variant bij hoort. */
  parent_name?: string | null
}
/** Een regel in de lijst van Catalogi: artikel met de voorraad die de leverancier opgeeft (bij HDB: de voorraad in Magazijn Campoamor). */
export interface CatalogListItem extends ArticleHit { supplier_stock: number | null; supplier_stock_at: string | null }
export interface CatalogListQuery {
  supplierId: string; q?: string; category?: string; offset: number; limit: number
  /** Ook de categorieën met aantallen (voor het filter); alleen nodig bij de eerste pagina. */
  withCategories?: boolean
}
export interface CatalogListPage { rows: CatalogListItem[]; total: number; categories?: { code: string; n: number }[] }
export interface ArticleQuery {
  q: string
  /** Alleen deze leveranciers; null of weglaten is alle catalogi. */
  supplierIds?: string[] | null
  limit?: number
}
export type OrderType = 'direct' | 'bestelling'
export type Fulfilment = 'meenemen' | 'verzenden' | 'bezorgen'
export interface SalesOrder {
  /** Proforma: tijdelijk nummer (PRO-), klant mag ontbreken. Het VO-nummer komt pas bij bevestigen. */
  id: string; number: string; customer_id: string | null; order_date: string
  channel: 'winkel' | 'online' | 'telefoon' | 'beurs'; salesperson_id: string; customer_reference: string
  order_type: OrderType; fulfilment: Fulfilment; requested_date: string | null; promised_date: string | null
  delivery_name: string; delivery_phone: string; delivery_address: string; delivery_postal_code: string
  delivery_city: string; delivery_latitude: number | null; delivery_longitude: number | null; floor: string; has_elevator: boolean; needs_assembly: boolean
  remove_old_furniture: boolean; delivery_notes: string; notes: string; status: 'proforma' | 'open' | 'cancelled'
}
export interface SalesOrderLine {
  id: string; sales_order_id: string; product_id: string; description: string; options: string
  qty: number; unit_price: number; discount_pct: number; vat_rate: number
  source: 'voorraad' | 'bestelling'; warehouse_id: string | null; take_now: boolean
}
export interface OrderEvent {
  id: string; sales_order_id: string; kind: string; message: string; old_date: string | null
  new_date: string | null; customer_notified: boolean; created_at: string
}
export type PurchaseLabel = 'showroom' | 'magazijn' | 'verkoop'
export interface PurchaseOrder {
  id: string; number: string; supplier_id: string; order_date: string; supplier_reference: string
  notes: string; status: 'proforma' | 'open' | 'cancelled'; label: PurchaseLabel
}
export interface PurchaseOrderLine {
  id: string; purchase_order_id: string; product_id: string; qty: number; unit_cost: number
  sales_order_line_id: string | null
}
export interface Transport {
  id: string; number: string; departure_date: string; arrival_date: string; carrier: string; reference: string
  capacity_m3: number; status: 'planned' | 'departed' | 'arrived' | 'cancelled'; notes: string
}
export interface InboundShipment {
  id: string; purchase_order_id: string; sequence: number; expected_date: string; original_date: string
  warehouse_id: string; carrier: string; status: 'expected' | 'partial' | 'received' | 'closed'; notes: string; transport_id: string | null
  /** Datum waarop de regel klaarstaat in Nederland (bij de leverancier of het verzamelpunt). Pas dan kan hij op een transport. */
  nl_received_at?: string | null
}
export interface InboundShipmentLine { id: string; shipment_id: string; purchase_order_line_id: string; qty: number }
export interface GoodsReceipt {
  id: string; number: string; shipment_id: string | null; transport_id: string | null; received_date: string; delivery_note: string
  received_by: string; notes: string
}
export interface GoodsReceiptLine {
  id: string; receipt_id: string; shipment_line_id: string; product_id: string; warehouse_id: string
  qty_received: number; qty_damaged: number; location_bin: string
}
export interface StockMovement {
  id: string; product_id: string; warehouse_id: string; qty: number
  kind: 'ontvangst' | 'levering' | 'overboeking' | 'correctie' | 'retour'; ref_id: string; note: string; moved_at: string
}
export interface Delivery {
  id: string; number: string; sales_order_id: string; sequence: number
  method: 'meenemen' | 'vervoerder' | 'eigen_team'; planned_date: string; carrier: string
  status: 'planned' | 'ready' | 'in_transit' | 'delivered' | 'cancelled'; delivered_at: string | null
  signed_by: string; notes: string; ready_at: string | null; approved_by: string; note_printed_at: string | null
  signed_note_received: boolean; route_position: number | null; proforma_number: string | null
  signature_data: string | null; signed_at: string | null
}
export type EmailStatus = 'pending' | 'sent' | 'failed' | 'no_recipient' | 'demo'
export interface OutgoingEmail {
  id: string; kind: 'getekende_afleverbon' | 'factuur' | 'inkooporders' | 'verkooporder'; delivery_id: string | null; invoice_id?: string | null; sales_order_id?: string | null; to_email: string; bcc_email: string
  subject: string; body_text: string; status: EmailStatus; error: string; created_at: string; sent_at: string | null
}
export interface EmailAttachment { name: string; base64: string }
/** Log per inkooporder: elke keer dat hij echt verstuurd is (JSON per dag per mail naar de leverancier). */
export interface PurchaseOrderDispatch {
  id: string; purchase_order_id: string; email_id: string | null; channel: 'json_mail'
  /** De dag waarvan de inkooporders zijn verstuurd. */
  dispatch_date: string; file_name: string; to_email: string; created_at: string
}
export interface DeliveryLine {
  id: string; delivery_id: string; sales_order_line_id: string; warehouse_id: string; qty: number
}
export interface Invoice {
  id: string; number: string; sales_order_id: string; customer_id: string
  kind: 'deelfactuur' | 'eindfactuur' | 'volledig' | 'creditfactuur'; invoice_date: string; due_date: string
  base_amount: number; vat_amount: number; total: number; deposit_settled: number; language: Language
  /** Factura simplificada (kassa), met een eigen nummerreeks. */
  simplified?: boolean
  /** Uitgevend bedrijf van een eenvoudige factuur: Bella (standaard) of HDB. */
  issuer?: 'bella' | 'hdb'
  /** Creditfactuur (factura rectificativa): de factuur die gecorrigeerd wordt, en de reden. Bedragen zijn negatief. */
  credit_of?: string | null; credit_reason?: string
  /** Tijdstip van aanmaken, gezet door de database (niet in de browserversie). */
  created_at?: string
}
export interface InvoiceLine {
  id: string; invoice_id: string; delivery_line_id: string | null; article_number: string; description: string; qty: number
  unit_price: number; discount_pct: number; vat_rate: number; line_total: number
  /** Op een creditfactuur: de regel van de oorspronkelijke factuur die (deels) gecrediteerd wordt. */
  credits_line_id?: string | null
}
export interface Payment {
  id: string; sales_order_id: string; invoice_id: string | null; kind: 'vooruitbetaling' | 'betaling'
  /** verrekening: creditfactuur verrekend met wat nog openstond op de oorspronkelijke factuur. Een negatief bedrag is een terugbetaling. */
  method: 'pin' | 'contant' | 'overboeking' | 'online' | 'verrekening'; amount: number; paid_at: string; reference: string
}
export interface NumberSeries { id: string; last_number: number }
/** Dagafsluiting en kasopmaak van de kassa, per bedrijf en per dag. Na afsluiten niet meer te wijzigen. */
/** Laatst gebruikte nummer van één reeks bij een jaarafsluiting. */
export interface YearClosingNumber { series: string; label: string; last_number: number; last_document: string }

/** Jaarafsluiting: het boekjaar gaat één verder, elke reeks begint weer bij 0001. Terugdraaien zet het boekjaar terug. */
export interface YearClosing {
  id: string; year: number; closed_at: string; closed_by: string; last_numbers: YearClosingNumber[]
  rolled_back_at: string | null; rolled_back_by: string
}

export interface CashClosing {
  id: string; issuer: 'bella' | 'hdb'; business_date: string; salesperson_id: string
  /** Wisselgeld bij de start: wat bij de vorige afsluiting in de kas bleef. */
  opening_float: number
  /** Volgens het systeem op die dag ontvangen: contant, pin, overig (overboeking, online). */
  cash_sales: number; card_sales: number; other_sales: number
  /** Eenvoudige facturen van die dag: aantal, eerste en laatste nummer, totalen. */
  invoice_count: number; first_invoice: string; last_invoice: string; base_amount: number; vat_amount: number; total: number
  /** Telling per coupure ("50": 3, "0.2": 4). */
  counts: Record<string, number>
  expected_cash: number; counted_cash: number; difference: number
  /** Pintotaal volgens de pinautomaat; leeg = niet ingevuld. */
  card_terminal: number | null
  deposited: number; kept_in_drawer: number; note: string; created_at: string
}
/**
 * Kassaverkoop van HDB als conceptorder in de Shopify van HomeDecoBali (opdracht Rick 11 november 2026): wachtrij en resultaat,
 * één rij per eenvoudige factuur van HDB. De edge function hdb-shopify vult de Shopify-velden.
 */
export type ShopifyPushStatus = 'wachtrij' | 'bezig' | 'aangemaakt' | 'mislukt' | 'demo'
/** verkoop/retour: bestelling en refund in Shopify; voorraad/voorraad_retour: contant aan de kassa, alleen de voorraad in Shopify. */
export type ShopifyKind = 'verkoop' | 'retour' | 'voorraad' | 'voorraad_retour'

export interface HdbShopifyOrder {
  id: string; invoice_id: string; status: ShopifyPushStatus
  /** Zie shopifyKindOf in src/domain/shopify.ts. Ontbreekt = verkoop. */
  kind?: ShopifyKind
  /** Retour: de refund in Shopify. */
  shopify_refund_id?: string
  /** Voorraad (contant): de voorraadaanpassing (inventory adjustment group) in Shopify. */
  shopify_adjustment_id?: string
  /** Meteen omzetten naar een bestelling (als betaald) met een Shopify-ordernummer, of conceptorder laten. */
  complete_order: boolean
  shopify_draft_id: string; shopify_draft_name: string; shopify_order_id: string; shopify_order_name: string
  error: string; attempts: number; claimed_at: string | null; created_at: string; sent_at: string | null
}

/**
 * Contante kassabon van HDB naar DEWI (opdracht Rick 1 december 2026): wachtrij en resultaat, één rij per bon.
 * payload is de JSON die DEWI krijgt (zie src/domain/dewi.ts); de edge function hdb-dewi verstuurt hem.
 */
export type DewiStatus = 'wachtrij' | 'bezig' | 'verstuurd' | 'mislukt' | 'demo'
export interface DewiReceipt {
  id: string; invoice_id: string; invoice_number: string; type: 'factura' | 'credit'
  payload: import('../domain/dewi').DewiPayload
  status: DewiStatus; error: string; attempts: number; claimed_at: string | null; created_at: string; sent_at: string | null
}

export interface Snapshot {
  settings: Settings[]; warehouses: Warehouse[]; suppliers: Supplier[]; customers: Customer[]; salespeople: Salesperson[]; products: Product[]; supplier_showroom_items: SupplierShowroomItem[]; supplier_showroom_details: SupplierShowroomDetail[]
  sales_orders: SalesOrder[]; sales_order_lines: SalesOrderLine[]; order_events: OrderEvent[]
  purchase_orders: PurchaseOrder[]; purchase_order_lines: PurchaseOrderLine[]
  transports: Transport[]; inbound_shipments: InboundShipment[]; inbound_shipment_lines: InboundShipmentLine[]
  goods_receipts: GoodsReceipt[]; goods_receipt_lines: GoodsReceiptLine[]; stock_movements: StockMovement[]
  deliveries: Delivery[]; delivery_lines: DeliveryLine[]; invoices: Invoice[]; invoice_lines: InvoiceLine[]
  payments: Payment[]; number_series: NumberSeries[]; email_outbox: OutgoingEmail[]
  purchase_order_dispatches: PurchaseOrderDispatch[]; cash_closings: CashClosing[]
  hdb_shopify_orders: HdbShopifyOrder[]; year_closings: YearClosing[]; dewi_receipts: DewiReceipt[]
}
export type TableName = keyof Snapshot

// Volgorde respecteert de foreign keys; gebruikt voor laden en voor seed.sql.
export const TABLES: TableName[] = [
  'settings', 'warehouses', 'suppliers', 'customers', 'salespeople', 'products', 'supplier_showroom_items', 'supplier_showroom_details', 'sales_orders', 'sales_order_lines',
  'order_events', 'purchase_orders', 'purchase_order_lines', 'transports', 'inbound_shipments', 'inbound_shipment_lines',
  'goods_receipts', 'goods_receipt_lines', 'stock_movements', 'deliveries', 'delivery_lines', 'invoices',
  'invoice_lines', 'payments', 'number_series', 'email_outbox', 'purchase_order_dispatches', 'cash_closings', 'hdb_shopify_orders', 'year_closings', 'dewi_receipts',
]

/** Tabellen van een nieuwe migratie: ontbreken ze nog in de database, dan laadt de app gewoon (lege lijst). */
export const OPTIONAL_TABLES = new Set<TableName>(['year_closings', 'dewi_receipts'])
