import { describe, expect, it } from 'vitest'
import { camposPendentes, completarComIA, porRegra, type Interpretacao } from './regra'

const eu = { id: 'a', apelido: 'Ana' }
const parceiro = { id: 'b', apelido: 'Beto' }
const categorias = [{ id: 1, nome: 'Mercado', aliases: ['feira'] }]
const ler = (texto: string) => porRegra({ texto, hoje: '2026-12-29', categorias, eu, parceiro })
const pendentes = (texto: string) => camposPendentes(texto, ler(texto), eu.id)

describe('camposPendentes', () => {
  it.each([
    ['80 no mercado', []],
    ['80 no mercado ontem', []],
    ['Beto pagou 80 no mercado', []],
    ['80 no dentista', ['categoria_id']],
    ['mercado', ['valor_centavos']],
    ['80 no mercado sexta', ['data_compra']],
    ['80 no mercado 12/12', ['data_compra']],
    ['ela pagou 80 no mercado', ['pagador_id']],
  ])('%s', (texto, esperado) => expect(pendentes(texto)).toEqual(esperado))

  it('depois da IA não pede de novo', () => {
    expect(camposPendentes('x', { ...ler('x'), interpretado_por: 'llm' }, eu.id)).toEqual([])
  })
})

describe('completarComIA', () => {
  const ia: Interpretacao = {
    valor_centavos: 999, categoria_id: 7, pagador_id: 'b', data_compra: '2026-12-01',
    descricao: 'da IA', interpretado_por: 'llm',
  }
  it('preenche só o que faltava', () => {
    const atual = ler('80 no dentista')
    expect(completarComIA(atual, ia, pendentes('80 no dentista'))).toEqual({
      ...atual, categoria_id: 7, interpretado_por: 'llm',
    })
  })
  it('sem campo pendente, nada muda', () => {
    const atual = ler('80 no mercado')
    expect(completarComIA(atual, ia, [])).toEqual({ ...atual, interpretado_por: 'llm' })
  })
})
