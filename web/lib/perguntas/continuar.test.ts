import { beforeEach, describe, expect, it, vi } from 'vitest'

const ia = vi.hoisted(() => ({ gerarJson: vi.fn() }))
vi.mock('../llm/gemini', () => ia)

import { continuar } from './continuar'
import { escolherConsulta } from './escolher'
import { explicacaoServe } from './explicar'
import { fraseComparada } from './frases'
import type { Anterior } from './tipos'

const HOJE = '2026-12-30'
const categorias = [{ id: 1, nome: 'Mercado', aliases: ['super'] }, { id: 2, nome: 'Restaurante', aliases: ['ifood'] }]
const casal: Anterior = { funcao: 'casal_mes', mes: '2026-12-01', categoria_id: 1 }
const ultimos: Anterior = { funcao: 'ultimos', n: 5, escopo: 'meus', categoria_id: null }
const vai = (texto: string, anterior: Anterior | null = casal) => continuar({ texto, hoje: HOJE, categorias, parceiro: 'Beto' }, anterior)

describe('continuar', () => {
  it.each([
    ['e em novembro?', { ...casal, mes: '2026-11-01', comparar: '2026-12-01' }], ['E novembro', { ...casal, mes: '2026-11-01', comparar: '2026-12-01' }],
    ['e no mês passado?', { ...casal, mes: '2026-11-01', comparar: '2026-12-01' }], ['e este mes?', casal],
    ['e restaurante?', { ...casal, categoria_id: 2 }], ['e em restaurantes?', { ...casal, categoria_id: 2 }], ['e no ifood?', { ...casal, categoria_id: 2 }],
    ['e no total?', { ...casal, categoria_id: null }],
    ['e só eu?', { ...casal, funcao: 'meu_mes' }], ['e so eu', { ...casal, funcao: 'meu_mes' }],
    ['e o Beto?', { funcao: 'fora', motivo: 'pessoa' }], ['e ela?', { funcao: 'fora', motivo: 'pessoa' }],
    ['e em janeiro de 2027?', { funcao: 'fora', motivo: 'periodo' }],
    ['e 30 no uber', null], ['mostra mais', null], ['e a farmácia?', null], ['quanto gastamos?', null], ['', null],
  ])('casal, dezembro, Mercado; %s', (t, r) => expect(vai(t)).toEqual(r))

  it('meu mês: "e a gente?" volta para o casal', () => expect(vai('e a gente?', { ...casal, funcao: 'meu_mes' })).toEqual(casal))
  it('mostra mais', () => {
    expect(vai('mostra mais', ultimos)).toEqual({ ...ultimos, n: 10 })
    expect(vai('Mostra mais!', { ...ultimos, n: 10 })).toEqual({ ...ultimos, n: 20 })
    expect(vai('mais', { ...ultimos, n: 20 })).toEqual({ ...ultimos, n: 20 })
    expect(vai('e em novembro?', ultimos)).toEqual({ funcao: 'de_que', mes: '2026-11-01' })
  })
  it('sem assunto: "Novembro de quê?"', () => {
    expect(vai('e em novembro?', null)).toEqual({ funcao: 'de_que', mes: '2026-11-01' })
    expect(vai('e restaurante?', null)).toBeNull()
  })
  it('itens da notinha só trocam o mês', () => {
    expect(vai('e em novembro?', { funcao: 'itens_mercado', mes: '2026-12-01' })).toEqual({ funcao: 'itens_mercado', mes: '2026-11-01' })
    expect(vai('e só eu?', { funcao: 'itens_mercado', mes: '2026-12-01' })).toBeNull()
  })
})

describe('diferença, sempre pelo código', () => {
  const frase = (...a: Parameters<typeof fraseComparada>) => fraseComparada(...a).replace(/\u00a0/g, ' ')
  it.each([
    ['2026-11-01', 71000, { mes: '2026-12-01', total: 84000 }, 'Dezembro, até hoje, está R$ 130 acima.'],
    ['2026-10-01', 71000, { mes: '2026-11-01', total: 60000 }, 'Novembro ficou R$ 110 abaixo.'],
    ['2026-12-01', 84000, { mes: '2026-11-01', total: 71000 }, 'Até hoje, R$ 130 a mais que em novembro.'],
    ['2026-10-01', 500, { mes: '2026-11-01', total: 500 }, 'Novembro ficou igual.'],
  ])('%s, %i', (mes, total, antes, r) => expect(frase(mes, total, antes, HOJE)).toBe(r))
})

describe('explicar', () => {
  it.each(['Anote cada compra na hora e confira o saldo no fim do mês.', 'Escreva o gasto e toque em Certo. Uma foto da notinha também serve.'])('serve: %s', t => expect(explicacaoServe(t)).toBe(true))
  it.each([
    'Guarde 10% do salário.', 'Separem vinte por cento.', 'Usem R$ de sobra.', 'Dividam por dois.', 'Veja em www.exemplo.com', 'Leia exemplo.com', 'Façam um investimento.', 'Investir ajuda.',
    'Evite empréstimos.', 'Um seguro ajuda.', 'Vocês gastam demais com comida.', 'a'.repeat(241), '', null,
  ])('descarta: %s', t => expect(explicacaoServe(t)).toBe(false))
})

describe('IA', () => {
  beforeEach(() => ia.gerarJson.mockReset())
  const escolher = (t: string, a: Anterior | null = null) => escolherConsulta(t, HOJE, categorias, 'Beto', a)
  it('a regra continua sem chamar a IA', async () => {
    expect(await escolher('e em novembro?', casal)).toMatchObject({ mes: '2026-11-01' })
    expect(ia.gerarJson).not.toHaveBeenCalled()
  })
  it('recebe a frase e os filtros, nunca valores', async () => {
    ia.gerarJson.mockResolvedValue({ funcao: 'casal_mes', categoria_id: 2 })
    expect(await escolher('e com comida fora de casa?', { ...casal, mes: '2026-11-01' })).toEqual({ funcao: 'casal_mes', mes: '2026-11-01', categoria_id: 2 })
    expect(JSON.parse(ia.gerarJson.mock.calls[0][1])).toEqual({ pergunta: 'e com comida fora de casa?', anterior: { ...casal, mes: '2026-11-01' } })
  })
  it('categoria de outro casal não passa', async () => {
    ia.gerarJson.mockResolvedValue(null)
    await escolher('e com comida?', { ...casal, categoria_id: 999 })
    expect(ia.gerarJson.mock.calls[0][1]).toBe('{"pergunta":"e com comida?"}')
  })
  it('explicação ruim vira a lista do que dá para responder', async () => {
    ia.gerarJson.mockResolvedValueOnce({ funcao: 'explicar', explicacao: ' Anote na hora. ' }).mockResolvedValueOnce({ funcao: 'explicar', explicacao: 'Guardem 300 reais.' }).mockResolvedValueOnce({ funcao: 'explicar' })
    expect(await escolher('como organizar as contas a dois?')).toEqual({ funcao: 'explicar', texto: 'Anote na hora.' })
    expect(await escolher('como organizar as contas a dois?')).toEqual({ funcao: 'fora', motivo: 'assunto' })
    expect(await escolher('como organizar as contas a dois?')).toEqual({ funcao: 'fora', motivo: 'assunto' })
  })
})
