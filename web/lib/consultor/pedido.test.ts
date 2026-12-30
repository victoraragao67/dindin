import { describe, expect, it } from 'vitest'
import { descarteDito, negaDito } from '../agentes/confirmar'
import { rotear } from '../agentes/rotear'
import { simMas } from '../captura/resposta'
import { continuar } from '../perguntas/continuar'
import { perguntaPorRegra } from '../perguntas/entender'
import type { Anterior } from '../perguntas/tipos'
import { pareceRefazer } from './pedido'

const HOJE = '2026-12-30'
const categorias = [{ id: 1, nome: 'Mercado', aliases: ['feira'] }, { id: 2, nome: 'Restaurante', aliases: ['ifood'] }, { id: 3, nome: 'Seguro', aliases: [] }]
const ctx = { hoje: HOJE, categorias, parceiro: 'Beto' }
const ler = (texto: string, escopo: 'casal' | 'pessoal' = 'casal') => {
  const c = perguntaPorRegra({ ...ctx, texto, escopo })
  return c && Object.entries(c).map(([k, v]) => (k === 'funcao' ? v : `${k}:${v}`)).join(' ')
}
const jantar = (valor: number | null, parcelas = 1, cat: number | null = 2, escopo = 'casal') => `cabe valor:${valor} parcelas:${parcelas} categoria_id:${cat} escopo:${escopo}`

describe('cabe?', () => {
  it.each([
    ['Dá para gastar 200 em restaurante?', jantar(20000)], ['dá pra jantar por 200?', jantar(20000)], ['Posso gastar duzentos no mercado', jantar(20000, 1, 1)],
    ['cabe 200 no mercado?', jantar(20000, 1, 1)], ['a gente pode gastar 300 em 3x no mercado?', jantar(30000, 3, 1)], ['posso gastar 200?', jantar(20000, 1, null)],
    ['dá para gastar 50 em restaurante, só meu?', jantar(5000, 1, 2, 'pessoal')], ['posso comprar um tênis?', jantar(null, 1, null)],
    ['quanto ainda posso gastar em mercado?', jantar(null, 1, 1)], ['Quanto sobra este mês?', 'sobra escopo:casal'],
    ['Dá para gastar 200 em restaurante mês que vem?', 'fora motivo:este_mes'],
  ])('%s', (t, r) => { expect(ler(t)).toBe(r); expect(rotear(t, 'dindin', categorias, 'Beto')).toBe('pergunta') })
  it('a visão é a do seletor', () => expect(ler('posso gastar 200 no mercado?', 'pessoal')).toBe(jantar(20000, 1, 1, 'pessoal')))
})

it.each(['Onde invisto?', 'pego empréstimo?', 'vale a pena pegar um empréstimo de 5000?', 'devo fazer um seguro?', 'qual o melhor investimento?', 'dá para financiar um carro?'])(
  'não avalia: %s', t => { expect(ler(t)).toBe('fora motivo:investir'); expect(rotear(t, 'dindin', categorias, 'Beto')).toBe('pergunta') })
it('gasto com seguro continua sendo pergunta de gasto', () => expect(ler('quanto gastei em seguro?')).toContain('meu_mes'))

it.each([
  ['Como fechou o mês?', 'fechamento mes:2026-11-01 escopo:casal'], ['como fechou outubro?', 'fechamento mes:2026-10-01 escopo:casal'], ['como fechou o mês passado?', 'fechamento mes:2026-11-01 escopo:casal'],
  ['tem algum conselho?', 'conselho escopo:casal'], ['me dá um conselho', 'conselho escopo:casal'], ['onde dá para economizar?', 'conselho escopo:casal'],
])('%s', (t, r) => { expect(ler(t)).toBe(r); expect(rotear(t, 'dindin', categorias, 'Beto')).toBe('pergunta') })

describe('"e por 300?"', () => {
  const antes: Anterior = { funcao: 'cabe', valor: 20000, parcelas: 1, categoria_id: 2, escopo: 'casal' }
  const seguir = (texto: string, a: Anterior | null = antes) => continuar({ ...ctx, texto }, a)
  it('refaz a conta', () => {
    expect(['e por 300?', 'e se for 300', 'E se fosse trezentos?'].map(t => seguir(t))).toEqual(Array(3).fill({ ...antes, valor: 30000 }))
    expect(seguir('e se for 300 em mercado?')).toEqual({ ...antes, valor: 30000, categoria_id: 1 })
    expect(seguir('e mercado?')).toEqual({ ...antes, categoria_id: 1 })
    expect(seguir('e o meu?')).toEqual({ ...antes, escopo: 'pessoal' })
  })
  it('só depois do Juízo, e só com esse começo', () => {
    expect(seguir('e por 300?', { funcao: 'casal_mes', mes: '2026-12-01', categoria_id: null })).toBeNull()
    expect(seguir('e 300')).toBeNull()
    expect(seguir('e por 300 comprei um tênis')).toBeNull()
    expect(['e por 300?', 'e se for 300', 'por 300', 'e 300 no mercado', 'e por mim'].map(pareceRefazer)).toEqual([true, true, false, false, false])
  })
})

describe('com um gasto esperando', () => {
  it.each(['não', 'Cancela', 'deixa pra lá', 'descarta', 'não, descarta esse', 'cancela esse gasto'])('%s pergunta se descarta', t => expect(negaDito(t)).toBe(true))
  it.each(['não foi 45', 'não teve', 'esse', 'isso', 'cancelar netflix 30', 'e', 'certo'])('%s não', t => expect(negaDito(t)).toBe(false))
  it('resposta a "Descarto este gasto?"', () => {
    expect(['sim', 'pode', 'descarta', 'não', 'manter', 'deixa pra lá', 'pode registrar', '30 no mercado'].map(descarteDito)).toEqual([true, true, true, false, false, false, null, null])
  })
  const corrige = (t: string) => simMas(t, { categorias, eu: { id: 'ana', apelido: 'Ana' }, parceiro: { id: 'beto', apelido: 'Beto' } }, HOJE)?.ajuste ?? null
  it('"sim, foi 45" corrige; com valor e lugar é gasto novo', () => {
    expect(['sim, foi 45', 'pode ser 60', 'certo, mas foi ontem', 'ok, mas o Beto pagou', 'sim, é 45'].map(corrige))
      .toEqual([{ valor_centavos: 4500 }, { valor_centavos: 6000 }, { data_compra: '2026-12-29' }, { pagador_id: 'beto' }, { valor_centavos: 4500 }])
    expect(['ok, 30 no restaurante', 'sim', 'foi 45', 'certo, valeu', 'pode registrar'].map(corrige)).toEqual([null, null, null, null, null])
  })
})
