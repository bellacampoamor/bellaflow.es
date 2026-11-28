// Automatisch uitloggen: een login is een vast aantal uren geldig, gerekend vanaf het inloggen zelf.
// Werken in Bella Flow verlengt dat niet; daarna moet je opnieuw inloggen.

export const SESSION_MAX_HOURS = 4
export const SESSION_MAX_MS = SESSION_MAX_HOURS * 60 * 60 * 1000

type SessionLike = {
  access_token?: string
  user?: { last_sign_in_at?: string | null } | null
}

/** Leest de JWT-payload zonder te controleren (dat doet de server); null als het geen JWT is. */
function jwtPayload(token: string): Record<string, unknown> | null {
  const part = token.split('.')[1]
  if (!part) return null
  try {
    const b64 = part.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(part.length / 4) * 4, '=')
    return JSON.parse(atob(b64)) as Record<string, unknown>
  } catch { return null }
}

/**
 * Moment van inloggen in ms. Eerst uit het token (`amr`: wanneer deze sessie met wachtwoord of link is gestart;
 * verandert niet bij het verversen van het token), anders `last_sign_in_at` van de gebruiker.
 */
export function signedInAt(session: SessionLike): number | null {
  const payload = session.access_token ? jwtPayload(session.access_token) : null
  const amr = payload?.amr
  if (Array.isArray(amr)) {
    const times = amr.map((x) => Number((x as { timestamp?: unknown })?.timestamp)).filter((t) => Number.isFinite(t) && t > 0)
    if (times.length) return Math.max(...times) * 1000
  }
  const last = session.user?.last_sign_in_at
  const t = last ? Date.parse(last) : NaN
  return Number.isFinite(t) ? t : null
}

/** Hoeveel ms de login nog geldig is (0 = verlopen). */
export function sessionMsLeft(loginAt: number, now: number, maxMs = SESSION_MAX_MS) {
  return Math.max(0, loginAt + maxMs - now)
}
