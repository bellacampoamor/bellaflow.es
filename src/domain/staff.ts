// Medewerkers en hun rol. Technisch blijft de tabel salespeople heten; op het scherm heten ze Medewerkers.
// De rol bepaalt later de toegang in de database; nu is het alleen een gegeven bij de medewerker.
import type { Salesperson, StaffRole } from '../data/types'

export const STAFF_ROLES: StaffRole[] = ['verkoper', 'administratie', 'beheerder']
export const ROLE_LABEL: Record<StaffRole, string> = { verkoper: 'Verkoper', administratie: 'Administratie', beheerder: 'Beheerder' }

/** Rol van een medewerker; bestaande medewerkers zonder rol zijn Verkoper. */
export function roleOf(p: Pick<Salesperson, 'role'>): StaffRole {
  return p.role && STAFF_ROLES.includes(p.role) ? p.role : 'verkoper'
}

export function isStaffRole(v: unknown): v is StaffRole {
  return typeof v === 'string' && (STAFF_ROLES as string[]).includes(v)
}

/** Wie er is ingelogd. Zonder login (demo in de browser) is er geen Login en mag iedereen kiezen. */
export interface Login { userId: string; email: string; role: string | null }

/**
 * Medewerkers waaruit gekozen kan worden op de Kassa, de Scan-app en de Etiketten-app (besluit Rick 18 november 2026).
 * Een beheerder kiest vrij. Een verkoper of administratie staat vast op zichzelf en kan geen andere naam kiezen.
 * Gevonden op de koppeling met het inlogaccount (user_id), anders op e-mailadres.
 * Met adminPicks: false staat ook een beheerder vast op zichzelf (Kassa, besluit Rick 28 november 2026).
 */
export function staffChoice(people: Salesperson[], login: Login | null | undefined, opts: { adminPicks?: boolean } = {}): { people: Salesperson[]; locked: boolean; self: Salesperson | undefined } {
  if (!login) return { people, locked: false, self: undefined }
  const mail = login.email.trim().toLowerCase()
  const self = people.find((p) => p.user_id && p.user_id === login.userId) ?? (mail ? people.find((p) => p.email.trim().toLowerCase() === mail) : undefined)
  if (login.role === 'beheerder' && opts.adminPicks !== false) return { people, locked: false, self }
  return { people: self ? [self] : [], locked: true, self }
}

/**
 * Rechten per rol (besluit Rick 28 november 2026). Overzicht, Kassa, Verkoop (ook Facturatie), Inkoop,
 * Voorraad, Catalogi en de dagafsluiting zijn voor iedereen. Daarnaast:
 * - rapportage: Rapportage (ook Archief en Leverbaar) — Administratie en Beheerder
 * - kassaoverzicht: Beheer > Kassa > Factuuroverzicht kassa — Administratie en Beheerder
 * - voorraadcorrectie: voorraad corrigeren (verhuizen mag iedereen) — Administratie en Beheerder
 * - instellingen: Instellingen, met jaarafsluiting en testgegevens wissen — alleen Beheerder
 * Zonder login (demo in de browser) mag alles. Een onbekende rol krijgt de rechten van een Verkoper.
 */
export type Right = 'rapportage' | 'kassaoverzicht' | 'voorraadcorrectie' | 'instellingen'
export const ROLE_RIGHTS: Record<StaffRole, Right[]> = {
  verkoper: [],
  administratie: ['rapportage', 'kassaoverzicht', 'voorraadcorrectie'],
  beheerder: ['rapportage', 'kassaoverzicht', 'voorraadcorrectie', 'instellingen'],
}

export function can(login: Login | null | undefined, right: Right): boolean {
  if (!login) return true
  const role: StaffRole = isStaffRole(login.role) ? login.role : 'verkoper'
  return ROLE_RIGHTS[role].includes(right)
}

/** Mag de ingelogde medewerker Instellingen openen? Alleen een beheerder (besluit Rick 18 november 2026). */
export function canOpenSettings(login: Login | null | undefined): boolean {
  return can(login, 'instellingen')
}
