// Stand van een contante kassabon van HDB bij DEWI (opdracht Rick 1 december 2026): verstuurd, wacht of mislukt, met
// een knop om hem alsnog of opnieuw te sturen. Een verstuurde bon kan niet nog eens (anders mailt DEWI hem dubbel).
import type { MouseEvent } from 'react'
import { RefreshCw } from 'lucide-react'
import { queueForDewi } from '../domain/services'
import { DEWI_STATE, dewiReceiptOf, goesToDewi } from '../domain/dewi'
import type { Invoice } from '../data/types'
import { tx } from '../i18n'
import { useApp } from './app-context'
import { Pill } from './kit'

const resultText = (r: string | null) => r === 'demo' ? tx("Testversie: niet naar DEWI gestuurd.") : r === 'mislukt' ? tx("DEWI mislukt. Zie de melding.") : tx("Naar DEWI gestuurd.")

export function DewiStatus({ inv }: { inv: Invoice }) {
  const { s, run, toast } = useApp()
  if (!goesToDewi(s, inv)) return null
  const row = dewiReceiptOf(s, inv.id)
  const send = async (e: MouseEvent) => {
    e.preventDefault(); e.stopPropagation()
    let r: string | null = null
    if (await run(async (db) => { r = await queueForDewi(db, inv.id) })) toast(resultText(r), r === 'mislukt')
  }
  if (!row) return <span className="shopify-status"><Pill tone="warn">{tx("Nog niet naar DEWI")}</Pill> <button className="linklike small" onClick={send}><RefreshCw size={13} /> {tx("Naar DEWI")}</button></span>
  const [label, tone] = DEWI_STATE[row.status]
  return (
    <span className="shopify-status">
      <Pill tone={tone}>{tx(label)}</Pill>
      {(row.status === 'mislukt' || row.status === 'wachtrij' || row.status === 'demo') && <> <button className="linklike small" onClick={send}><RefreshCw size={13} /> {tx("Opnieuw versturen")}</button></>}
      {row.error && <span className="small muted"> {row.error}</span>}
    </span>
  )
}
