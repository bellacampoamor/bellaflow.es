import type { Settings } from '../data/types'

/**
 * Verborgen merknamen (opdracht Rick 9 december 2026).
 *
 * Sommige artikelen (vooral kussenslopen van HomeDecoBali) hebben een merknaam in de naam, zoals "Pillowcover Chanel 40x40".
 * Aan de kassa moet je op die merknaam kunnen zoeken, maar de merknaam mag niet op de kassabon, de factuur of in de
 * omschrijving van de kassaregel staan. Het zoeken gebeurt op de naam zoals de leverancier hem geeft (search_text in de
 * database); alleen wat getoond of opgeslagen wordt, gaat door hideBrands.
 *
 * De lijst staat onder Instellingen > Factuur en documenten > Kassa: afdrukken (settings.hidden_brands, gescheiden door
 * komma's of nieuwe regels). Leeg of nooit opgeslagen: deze standaardlijst.
 */
export const DEFAULT_HIDDEN_BRANDS = [
  'Hermès', 'Chanel', 'Gucci', 'Versace', 'Dior', 'Prada', 'Louis Vuitton', 'Fendi', 'Burberry', 'Givenchy', 'Balenciaga',
  'Yves Saint Laurent', 'Saint Laurent', 'YSL', 'Cartier', 'Bvlgari', 'Bulgari', 'Armani', 'Moschino', 'Valentino',
  'Dolce & Gabbana', 'Dolce&Gabbana', 'D&G', 'Celine', 'Bottega Veneta', 'Goyard', 'Balmain', 'Kenzo', 'Lacoste',
  'Ralph Lauren', 'Tommy Hilfiger', 'Michael Kors', 'Rolex', 'Tiffany', 'Moncler', 'Off-White', 'Supreme',
].join(', ')

/** De merknamen uit de instellingen, of de standaardlijst. */
export function hiddenBrands(co: Pick<Settings, 'hidden_brands'> | undefined | null): string[] {
  const raw = co?.hidden_brands?.trim() ? co.hidden_brands : DEFAULT_HIDDEN_BRANDS
  return [...new Set(raw.split(/[,;\n]/).map((x) => x.trim()).filter(Boolean))]
}

// Letters met en zonder accent gelden als gelijk: Hermes vindt ook Hermès, Celine ook Céline.
const VARIANTS: Record<string, string> = {
  a: 'aàáâãäå', e: 'eèéêë', i: 'iìíîï', o: 'oòóôõö', u: 'uùúûü', c: 'cç', n: 'nñ', y: 'yýÿ',
}
const esc = (ch: string) => ch.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')
const base = (ch: string) => ch.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

function pattern(brand: string) {
  return [...brand.normalize('NFC')].map((ch) => {
    if (/\s/.test(ch)) return '\\s*'
    const b = base(ch)
    const v = VARIANTS[b]
    return v ? `[${v}${v.toUpperCase()}]` : esc(ch)
  }).join('')
}

const cache = new Map<string, RegExp | null>()
function regexFor(brands: string[]): RegExp | null {
  const key = brands.join('\u0001')
  if (cache.has(key)) return cache.get(key)!
  const parts = [...brands].sort((a, b) => b.length - a.length).map(pattern).filter(Boolean)
  // Alleen hele woorden: "Dior" wel, "Diorama" niet. Een merk tussen haakjes of aanhalingstekens gaat er mee uit.
  const re = parts.length ? new RegExp(`(?<![\\p{L}\\p{N}])(?:${parts.join('|')})(?![\\p{L}\\p{N}])`, 'giu') : null
  cache.set(key, re)
  return re
}

/** De tekst zonder de verborgen merknamen, met opgeruimde spaties en losse leestekens. */
export function hideBrands(text: string | null | undefined, brands: string[]): string {
  const t = (text ?? '').normalize('NFC')
  const re = regexFor(brands)
  if (!t || !re) return t
  re.lastIndex = 0
  if (!re.test(t)) return t
  re.lastIndex = 0
  return t.replace(re, ' ')
    .replace(/(["'“”‘’(\[])\s*(["'“”‘’)\]])/g, ' ') // lege haakjes of aanhalingstekens
    .replace(/\s+([,.;:)\]])/g, '$1')
    .replace(/([(\[])\s+/g, '$1')
    .replace(/(\s[-–—/&+]\s*)+(?=\s|$)/g, ' ') // losse koppeltekens of & die overblijven
    .replace(/^[\s\-–—/&+,.;:]+|[\s\-–—/&+,;:]+$/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim()
}

/** Merknamen verbergen volgens de instellingen. */
export const withoutBrands = (text: string | null | undefined, co: Pick<Settings, 'hidden_brands'> | undefined | null) =>
  hideBrands(text, hiddenBrands(co))
