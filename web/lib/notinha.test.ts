import { describe, expect, it } from 'vitest'
import { centavosDe, conferirSoma, paraCampo, porGrupo, quantidadeDe, textoQuantidade, type ItemNota } from './notinha'

const item = (grupo: string, valor_centavos: number): ItemNota =>
  ({ nome_original: 'x', nome_padrao: 'x', grupo, quantidade: 1, unidade: 'un', valor_centavos })

describe('notinha', () => {
  it('a soma pode divergir em até 2% do total pago', () => {
    expect(conferirSoma([item('a', 9800)], 10000)).toEqual({ soma: 9800, confere: true })
    expect(conferirSoma([item('a', 10201)], 10000).confere).toBe(false)
    expect(conferirSoma([item('a', 9799)], 10000).confere).toBe(false)
    expect(conferirSoma([], null).confere).toBe(false)
  })

  it('grupos do mais caro ao mais barato, com Outros no fim', () => {
    expect(porGrupo([item('Outros', 900), item('Padaria', 100), item('Carnes', 300), item('Padaria', 250)]).map(g => [g.grupo, g.soma, g.itens.length]))
      .toEqual([['Padaria', 350, 2], ['Carnes', 300, 1], ['Outros', 900, 1]])
  })

  it.each([
    ['47,90', 4790], ['47.9', 4790], ['47', 4700], ['1.234,56', 123456], ['R$ 1.234', 123400], ['0,05', 5],
    ['', null], ['abc', null], ['-5', null], ['1,2,3', null], ['47,905', null],
  ])('valor digitado %s', (t, v) => expect(centavosDe(t)).toBe(v))

  it('ida e volta do campo, e quantidade', () => {
    for (const c of [5, 4790, 123456]) expect(centavosDe(paraCampo(c))).toBe(c)
    expect(['1,2', '2', '0.350', '0', '', '1,2345', '-1'].map(quantidadeDe)).toEqual([1.2, 2, 0.35, null, null, null, null])
    expect(textoQuantidade({ quantidade: 1.2, unidade: 'kg' })).toBe('1,2 kg')
  })
})
