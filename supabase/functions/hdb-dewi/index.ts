// Stuurt contante kassabonnen van HDB naar DEWI (opdracht Rick 1 december 2026). DEWI maakt er een pdf van en mailt die
// naar de administratie. Werkt de wachtrij dewi_receipts af: { ids: [...], pending: true }.
// DEWI antwoordt altijd meteen met 200: verstuurd betekent alleen dat de bon is ontvangen.
//
// Instellen (Supabase > Edge Functions > Secrets), niets hiervan in de code of de repo:
//   DEWI_KASSABON_KEY   de sleutel voor de header x-hdb-key
//   DEWI_KASSABON_URL   (optioneel) ander adres dan het standaardadres hieronder
import { createClient } from 'npm:@supabase/supabase-js@2'

const DEFAULT_URL = 'https://homedecobali.app.n8n.cloud/webhook/hdb-kassabon-contant'
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  const url = Deno.env.get('SUPABASE_URL')!
  // Alleen een teamlid (actieve medewerker met login) mag dit starten; daarna werkt de functie met de servicesleutel.
  const asUser = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } })
  const { data: user } = await asUser.auth.getUser()
  if (!user?.user) return reply(401, { error: 'Niet ingelogd.' })
  const { data: member } = await asUser.rpc('is_team_member')
  if (!member) return reply(403, { error: 'Geen medewerker met toegang.' })

  const db = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
  const body = await req.json().catch(() => ({}))
  const ids: string[] = Array.isArray(body.ids) ? body.ids.filter((x: unknown) => typeof x === 'string') : []
  const key = Deno.env.get('DEWI_KASSABON_KEY')
  if (!key) {
    const error = 'De koppeling met DEWI is nog niet ingesteld (secret DEWI_KASSABON_KEY).'
    if (ids.length) await db.from('dewi_receipts').update({ status: 'mislukt', error }).in('id', ids).in('status', ['wachtrij', 'mislukt'])
    return reply(200, { results: ids.map((id) => ({ id, status: 'mislukt', error })) })
  }
  const target = Deno.env.get('DEWI_KASSABON_URL') || DEFAULT_URL

  // Pakken en op bezig zetten in één keer: een bon die al bezig of verstuurd is, gaat nooit nog een keer.
  const { data: rows, error: claimError } = await db.rpc('claim_dewi_receipts', { p_ids: ids, p_pending: !!body.pending })
  if (claimError) return reply(500, { error: claimError.message })

  const results = []
  // Na elkaar, in volgorde van de kassa.
  for (const row of (rows ?? []) as { id: string; invoice_number: string; payload: unknown }[]) {
    let error = ''
    try {
      const res = await fetch(target, {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'x-hdb-key': key },
        body: JSON.stringify(row.payload), signal: AbortSignal.timeout(20000),
      })
      if (!res.ok) error = `DEWI ${res.status}: ${(await res.text()).slice(0, 300)}`
    } catch (e) {
      error = `DEWI niet bereikbaar: ${e instanceof Error ? e.message : String(e)}`
    }
    const done = error ? { status: 'mislukt', error } : { status: 'verstuurd', error: '', sent_at: new Date().toISOString() }
    await db.from('dewi_receipts').update(done).eq('id', row.id)
    results.push({ id: row.id, number: row.invoice_number, ...done })
  }
  return reply(200, { results })
})
