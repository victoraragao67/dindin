import { describe, expect, it } from 'vitest'
import { quemSeApresenta } from './apresentar'
import { PERSONAS, TELAS } from './registro'
import { rotear } from './rotear'
import { apresentacao, respostaDoPapo } from './textos'

const categorias = [{ id: 1, nome: 'Mercado', aliases: ['feira'] }, { id: 2, nome: 'Contas', aliases: ['luz'] }]
const TODOS = ['dindin', 'boleto', 'xepa', 'juizo']

describe('quem se apresenta', () => {
  it.each([
    ['Quem é a Xepa?', ['xepa']], ['quem e a xepa', ['xepa']], ['quem é o boleto?', ['boleto']], ['o que a xepa faz', ['xepa']],
    ['quem é o Juízo?', ['juizo']], ['o que o juizo faz?', ['juizo']], ['O que faz o Boleto?', ['boleto']], ['quem é DinDin', ['dindin']], ['e quem é a Xepa?', ['xepa']],
    ['quem é você', ['dindin']], ['Quem é você?', ['dindin']], ['quem e voce', ['dindin']], ['o que você faz', ['dindin']], ['me ajuda', ['dindin']], ['Ajuda!', ['dindin']],
    ['quem são vocês', TODOS], ['quem sao voces?', TODOS], ['quais agentes tem', TODOS], ['Quais agentes têm?', TODOS],
  ])('%s', (t, quem) => expect(quemSeApresenta(t)).toEqual(quem))

  it.each([['paguei o boleto de 90', 'registro'], ['gastei 20 na xepa', 'registro'], ['boleto 90', 'registro'], ['quem pagou o boleto?', 'pergunta']])(
    '%s não é apresentação', (t, destino) => {
      expect(quemSeApresenta(t)).toBeNull()
      expect(rotear(t, 'dindin', categorias)).toBe(destino)
    })
  it.each(['isso é falta de juízo', 'sem juízo', 'quem é a Bia?', 'me ajuda a achar o gasto de 90', 'quem é você para dizer 20 reais'])('%s', t => expect(quemSeApresenta(t)).toBeNull())
})

describe('textos', () => {
  it('sem par, fala só com a pessoa', () => {
    const um = TODOS.map(id => apresentacao(id as 'dindin', false))
    expect(um.map(a => a.texto).join(' ')).not.toMatch(/vocês|deve para quem/)
    expect(um.flatMap(a => a.exemplos).join(' ')).not.toMatch(/a gente/)
    expect(apresentacao('dindin', true).texto).toBe('Sou o DinDin. Anoto os gastos de vocês, faço as contas e digo quem deve para quem. Manda por texto, áudio ou foto.')
  })
  it('todo exemplo leva a algum lugar', () => {
    const destinos = TODOS.flatMap(id => [true, false].flatMap(c => apresentacao(id as 'dindin', c).exemplos)).map(e => rotear(e, 'dindin', categorias))
    expect(new Set(destinos)).toEqual(new Set(['pergunta', 'conta', 'falta_contas', 'lista', 'falta_lista']))
  })
  it.each([
    ['Oi', 'Oi! Pode mandar um gasto ou uma pergunta.'], ['bom dia', 'Bom dia! Pode mandar um gasto ou uma pergunta.'], ['Obrigado', 'De nada!'], ['muito obrigada!', 'De nada!'],
    ['valeu', 'De nada!'], ['ok', 'Certo.'], ['tchau', 'Até mais!'],
  ])('%s → %s', (t, r) => {
    expect(rotear(t, 'dindin', categorias)).toBe('papo')
    expect(respostaDoPapo(t)).toBe(r)
  })
})

it('três telas, e Preços fora dos botões', () => {
  expect(TELAS.map(t => t.nome)).toEqual(['Conversa', 'Contas', 'Mercado'])
  expect(Object.keys(PERSONAS)).toEqual(TODOS)
})
