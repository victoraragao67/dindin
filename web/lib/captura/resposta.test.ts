import { describe, expect, it } from 'vitest'
import { diaDito } from '../contas/resposta'
import { correcaoDita, provaveis, respostaDoCartao } from './resposta'
import type { Campo } from '../cartao'

const eu = { id: 'ana', apelido: 'Ana' }, parceiro = { id: 'bia', apelido: 'Bia' }
const categorias = [
  { id: 1, nome: 'Mercado', aliases: ['super'] }, { id: 2, nome: 'Restaurante', aliases: ['ifood'] },
  { id: 3, nome: 'Casa e contas', aliases: [] }, { id: 4, nome: 'Pets', aliases: [] },
]
// Terça-feira
const HOJE = '2026-12-29'
const ler = (campo: Campo | Campo[], texto: string, ctx = { categorias, eu, parceiro: parceiro as typeof parceiro | null }) =>
  respostaDoCartao([campo].flat(), texto, ctx, HOJE)?.ajuste ?? null

describe('resposta ao que o cartão pergunta', () => {
  it.each([
    ['mercado', 1], ['Mercado.', 1], ['foi mercado', 1], ['é no mercado', 1], ['super', 1], ['padaria', 1], ['pizza', 2],
    ['casa e contas', 3], ['pet', 4], ['pet shop', 4],
  ])('categoria: %s', (t, id) => expect(ler('categoria', t)).toEqual({ categoria_id: id }))
  it.each(['80 no mercado', 'mercado ontem', 'comprei pão no mercado', 'joalheria', 'não sei', 'mercado?', 'racha com 3 amigos', ''])(
    'categoria, não é resposta: %s', t => expect(ler('categoria', t)).toBeNull())

  it.each([
    ['foi a Bia', 'bia'], ['Bia', 'bia'], ['a bia pagou', 'bia'], ['ela', 'bia'], ['eu', 'ana'], ['fui eu', 'ana'], ['eu paguei', 'ana'], ['Ana', 'ana'],
  ])('quem pagou: %s', (t, id) => expect(ler('pagador', t)).toEqual({ pagador_id: id }))
  it.each(['eu e a Bia', 'foi', 'presente pra Bia hoje', 'o Caio', 'a Bia pagou 40'])('quem pagou, não é resposta: %s', t => expect(ler('pagador', t)).toBeNull())

  it.each([
    ['hoje', HOJE], ['ontem', '2026-12-28'], ['foi ontem', '2026-12-28'], ['anteontem', '2026-12-27'], ['segunda', '2026-12-28'], ['terça passada', '2026-12-22'],
    ['sexta-feira', '2026-12-25'], ['dia 20', '2026-12-20'], ['dia vinte', '2026-12-20'], ['20', '2026-12-20'], ['dia 30', '2026-11-30'], ['dia 31', '2026-10-31'],
    ['20/12', '2026-12-20'], ['30/12', '2025-12-30'], ['5/1/2026', '2026-01-05'], ['05/01/26', '2026-01-05'],
  ])('data: %s', (t, d) => expect(ler('data', t)).toEqual({ data_compra: d }))
  it.each(['amanhã', '31/02', 'dia 45', '20/12/2030', 'mercado ontem', 'semana passada'])('data, não é resposta: %s', t => expect(ler('data', t)).toBeNull())

  it('valor vem antes; o que falta depois também pode ser dito', () => {
    expect(ler(['valor', 'categoria'], '40')).toEqual({ valor_centavos: 4000 })
    expect(ler(['valor', 'categoria'], 'quarenta reais')).toEqual({ valor_centavos: 4000 })
    expect(ler(['valor', 'categoria'], 'mercado')).toEqual({ categoria_id: 1 })
    expect(ler([], 'mercado')).toBeNull()
  })
  it('sem par, "ela" não é ninguém', () => expect(ler('pagador', 'ela', { categorias, eu, parceiro: null })).toBeNull())
})

it('as mais usadas na frente, sem perder nenhuma', () => {
  expect(provaveis(categorias, [4, 2]).map(c => c.id)).toEqual([4, 2, 1, 3])
  expect(provaveis(categorias).map(c => c.id)).toEqual([1, 2, 3, 4])
})

it.each([['5', 5], ['dia 5', 5], ['todo dia dez', 10], ['vence dia 31', 28], ['dia 0', null], ['dia 5 de março', null], ['80 no mercado', null]])(
  'dia da conta: %s', (t, d) => expect(diaDito(t)).toBe(d))

describe('corrigir falando', () => {
  const corrigir = (t: string) => correcaoDita(t, { categorias, eu, parceiro }, HOJE)?.ajuste ?? null
  it.each([
    ['na verdade foi 45', { valor_centavos: 4500 }], ['não, foi 45,90', { valor_centavos: 4590 }], ['foi quarenta e cinco reais', { valor_centavos: 4500 }], ['era 45', { valor_centavos: 4500 }], ['é 45', { valor_centavos: 4500 }],
    ['foi ontem', { data_compra: '2026-12-28' }], ['foi 20/12', { data_compra: '2026-12-20' }], ['é restaurante', { categoria_id: 2 }], ['e restaurante', { categoria_id: 2 }],
    ['a Bia pagou', { pagador_id: 'bia' }], ['fui eu', { pagador_id: 'ana' }], ['na verdade a Bia pagou', { pagador_id: 'bia' }],
  ])('%s', (t, a) => expect(corrigir(t)).toEqual(a))
  it.each(['45', 'mercado', 'paguei 45', 'e 30', 'e 30 no uber', 'foi 45 no mercado', 'e restaurante?', 'foi bom', 'na verdade', 'a Bia pagou 40'])('outra mensagem: %s', t => expect(corrigir(t)).toBeNull())
})
