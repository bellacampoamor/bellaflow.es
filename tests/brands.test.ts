import { describe, expect, it } from 'vitest'
import { DEFAULT_HIDDEN_BRANDS, hiddenBrands, hideBrands } from '../src/domain/brands'
import { receiptLines } from '../src/domain/receipt'

const B = hiddenBrands(null)

describe('verborgen merknamen', () => {
  it('haalt merknamen uit de naam, ook zonder accent of met andere hoofdletters', () => {
    expect(hideBrands('Pillowcover Chanel 40x40', B)).toBe('Pillowcover 40x40')
    expect(hideBrands('Funda de almohada Versace 40x40', B)).toBe('Funda de almohada 40x40')
    expect(hideBrands('Pillowcover HERMES 50x50', B)).toBe('Pillowcover 50x50')
    expect(hideBrands('Pillowcover Hermès 50x50', B)).toBe('Pillowcover 50x50')
    expect(hideBrands('Cushion Louis  Vuitton - 30x50', B)).toBe('Cushion 30x50')
    expect(hideBrands('Kussen (Gucci)', B)).toBe('Kussen')
    expect(hideBrands('Dolce & Gabbana pillow', B)).toBe('pillow')
  })

  it('laat gewone woorden staan', () => {
    expect(hideBrands('Diorama lamp Model Bela', B)).toBe('Diorama lamp Model Bela')
    expect(hideBrands('Embroidered Palm Cushion Cover Model Tatawa', B)).toBe('Embroidered Palm Cushion Cover Model Tatawa')
    expect(hideBrands('', B)).toBe('')
  })

  it('leest de lijst uit de instellingen, leeg = standaardlijst', () => {
    expect(hiddenBrands({ hidden_brands: '' })).toEqual(hiddenBrands({ hidden_brands: DEFAULT_HIDDEN_BRANDS }))
    expect(hiddenBrands({ hidden_brands: 'Acme, Foo\nBar' })).toEqual(['Acme', 'Foo', 'Bar'])
    expect(hideBrands('Pillowcover Acme 40x40', hiddenBrands({ hidden_brands: 'Acme' }))).toBe('Pillowcover 40x40')
  })

  it('zet geen merknaam op de kassabon, ook niet via de Spaanse naam van de leverancier', () => {
    const [row] = receiptLines([{ description: 'Pillowcover 40x40', product_name: 'Pillowcover 40x40', name_es: 'Funda de almohada Chanel 40x40', qty: 1, unit_price: 30, discount_pct: 0, vat_rate: 21, line_total: 30 }], (n) => String(n), 'es')
    expect(row.description).toBe('Funda de almohada 40x40')
    const [nl] = receiptLines([{ description: 'Pillowcover Gucci 50x50', qty: 1, unit_price: 30, discount_pct: 0, vat_rate: 21, line_total: 30 }], (n) => String(n), 'nl')
    expect(nl.description).toBe('Pillowcover 50x50')
  })
})
