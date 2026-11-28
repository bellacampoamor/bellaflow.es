import { describe, expect, it } from 'vitest'
import { SESSION_MAX_HOURS, SESSION_MAX_MS, sessionMsLeft, signedInAt } from '../src/domain/session'

const jwt = (payload: object) => {
  const b64 = (o: object) => btoa(JSON.stringify(o)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  return `${b64({ alg: 'HS256' })}.${b64(payload)}.handtekening`
}

describe('Automatisch uitloggen', () => {
  it('een login is 4 uur geldig', () => {
    expect(SESSION_MAX_HOURS).toBe(4)
    expect(SESSION_MAX_MS).toBe(4 * 3600 * 1000)
  })

  it('rekent vanaf het inloggen in het token, niet vanaf het verversen', () => {
    const login = Date.parse('2026-11-28T09:00:00Z') / 1000
    const token = jwt({ iat: login + 3000, amr: [{ method: 'password', timestamp: login }] })
    expect(signedInAt({ access_token: token, user: { last_sign_in_at: '2026-11-28T12:00:00Z' } })).toBe(login * 1000)
  })

  it('valt terug op last_sign_in_at zonder bruikbaar token', () => {
    expect(signedInAt({ access_token: 'geen-jwt', user: { last_sign_in_at: '2026-11-28T09:00:00Z' } })).toBe(Date.parse('2026-11-28T09:00:00Z'))
    expect(signedInAt({})).toBeNull()
  })

  it('is na precies 4 uur verlopen', () => {
    const t = Date.parse('2026-11-28T09:00:00Z')
    expect(sessionMsLeft(t, t + 60_000)).toBe(SESSION_MAX_MS - 60_000)
    expect(sessionMsLeft(t, t + SESSION_MAX_MS - 1)).toBe(1)
    expect(sessionMsLeft(t, t + SESSION_MAX_MS)).toBe(0)
    expect(sessionMsLeft(t, t + SESSION_MAX_MS + 999)).toBe(0)
  })
})
