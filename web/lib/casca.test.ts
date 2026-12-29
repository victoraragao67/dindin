import { describe, expect, it } from 'vitest'
import { mediana, somarAbertura } from './abertura'
import { tempoDesde } from './casca'

describe('tempoDesde', () => {
  const agora = Date.parse('2026-12-29T12:00:00Z')
  it.each([
    ['2026-12-29T11:59:30Z', 'agora'],
    ['2026-12-29T12:05:00Z', 'agora'],   // relógio do aparelho atrasado
    ['2026-12-29T11:55:00Z', 'há 5 min'],
    ['2026-12-29T10:00:00Z', 'há 2 h'],
    ['2026-12-28T11:00:00Z', 'há 1 dia'],
    ['2026-12-26T12:00:00Z', 'há 3 dias'],
  ])('%s → %s', (iso, esperado) => expect(tempoDesde(iso, agora)).toBe(esperado))
})

describe('abertura', () => {
  it('mediana par e ímpar', () => {
    expect(mediana([900, 100, 300])).toBe(300)
    expect(mediana([100, 200, 300, 901])).toBe(250)
  })
  it('acumula no dia e fecha ao virar', () => {
    const um = somarAbertura(null, '2026-12-28', 400)
    expect(um.fechado).toBeNull()
    const dois = somarAbertura(um.atual, '2026-12-28', 600)
    expect(dois).toEqual({ atual: { dia: '2026-12-28', ms: [400, 600] }, fechado: null })
    expect(somarAbertura(dois.atual, '2026-12-29', 350)).toEqual({
      atual: { dia: '2026-12-29', ms: [350] },
      fechado: { dia: '2026-12-28', mediana: 500, n: 2 },
    })
  })
})
