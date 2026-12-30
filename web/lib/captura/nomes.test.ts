import { describe, expect, it, vi } from 'vitest'
import { naUnidadeBase } from '../notinha'
import { aplicarNomes, lerNomes, nomesParaPrompt } from './nomes'

const i = (nome_original: string, nome_padrao: string, grupo = 'Mercearia') => ({ nome_original, nome_padrao, grupo })

describe('nome igual para o mesmo produto', () => {
  it('o último uso vale: a correção passa para as próximas', () => {
    const usados = { itens: [i('CAFE PIL 500', 'Café Pilão 500 g'), i('CAFE PIL 500', 'Café 500 g')], lojas: [] }
    expect(aplicarNomes([i('Cafe  pil 500', 'Café torrado', 'Outros'), i('LTE 1L', 'Leite 1 L')], usados).map(x => [x.nome_padrao, x.grupo]))
      .toEqual([['Café Pilão 500 g', 'Mercearia'], ['Leite 1 L', 'Mercearia']])
  })
  it('para o prompt: sem repetir, até 200', () => {
    const r = nomesParaPrompt({ itens: [i('a', 'Café'), i('b', 'cafe '), ...Array.from({ length: 300 }, (_, k) => i('x', `Item ${k}`))], lojas: ['Super Bom', 'SUPER BOM'] })
    expect(r.nomes).toHaveLength(200)
    expect(r.nomes.slice(0, 2)).toEqual(['Café', 'Item 0'])
    expect(r.lojas).toEqual(['Super Bom'])
  })
  it('nunca mistura os espaços: pessoal só de quem envia', async () => {
    const consulta = (escopo: 'casal' | 'pessoal') => {
      const eq = vi.fn(() => q)
      const q: Record<string, unknown> = { select: () => q, eq, in: () => q, order: () => q, limit: async () => ({ data: [{ loja: null, captura_itens: [i('a', 'Café')] }], error: null }) }
      return lerNomes({ from: () => q } as never, { casalId: 'c', usuario: 'ana', escopo }).then(r => ({ r, filtros: eq.mock.calls }))
    }
    expect((await consulta('pessoal')).filtros).toEqual([['casal_id', 'c'], ['escopo', 'pessoal'], ['criado_por', 'ana']])
    expect(await consulta('casal')).toEqual({ filtros: [['casal_id', 'c'], ['escopo', 'casal']], r: { itens: [i('a', 'Café')], lojas: [] } })
  })
})

it('g e ml viram kg e l', () => {
  expect([[300, 'g'], [500, 'ml'], [1.2, 'kg'], [2, 'un'], [0.2, 'g']].map(([quantidade, unidade]) => Object.values(naUnidadeBase({ quantidade: Number(quantidade), unidade: String(unidade) }))))
    .toEqual([[0.3, 'kg'], [0.5, 'l'], [1.2, 'kg'], [2, 'un'], [0.001, 'kg']])
})
