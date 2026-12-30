import { expect, it } from 'vitest'
import { entrada, NADA_VISTO, type Fato } from './entradas'

const HOJE = '2026-12-30'
const mercado: Fato = { escopo: 'casal', categoria: 'Mercado', notinha: false, variacoes: [] }
const cafe = { nome: 'Café', unidade: 'un', centavos: 350 }
const notinha: Fato = { ...mercado, notinha: true, variacoes: [{ nome: 'Leite', unidade: 'l', centavos: 60 }, cafe] }
const ver = (fatos: Fato[], naLista = 4, vistas = NADA_VISTO) => entrada(fatos, { naLista, hoje: HOJE, vistas })

it('gasto do casal no mercado, com item na lista', () => {
  expect(ver([mercado])?.texto).toBe('Ainda tem 4 coisas na lista. Comprou alguma?')
  expect(ver([mercado], 1)?.texto).toBe('Ainda tem 1 coisa na lista. Comprou alguma?')
  expect(ver([mercado], 0)).toBeNull()
  expect(ver([{ ...mercado, categoria: 'Pet' }])).toBeNull()
})
it('notinha: só o que mais subiu', () => {
  expect(ver([notinha])?.texto.replace(/\u00a0/g, ' ')).toBe('Café subiu R$ 3,50 desde a última compra.')
  expect(ver([{ ...notinha, variacoes: [{ ...cafe, centavos: -350 }] }])).toBeNull()
  expect(ver([{ ...notinha, variacoes: [{ ...cafe, conferir: true }] }])).toBeNull()
  expect(ver([{ ...notinha, variacoes: [] }])).toBeNull()
})
it('"Só meu" nunca gera entrada', () => {
  expect(ver([{ ...mercado, escopo: 'pessoal' }, { ...notinha, escopo: 'pessoal' }])).toBeNull()
})
it('uma por mensagem; a mesma, uma vez por dia; "Agora não" cala o tipo até o dia seguinte', () => {
  expect(ver([mercado, notinha])?.tipo).toBe('subiu')
  expect(ver([mercado], 4, { vistas: { lista: HOJE }, caladas: {} })).toBeNull()
  expect(ver([mercado], 4, { vistas: {}, caladas: { lista: HOJE } })).toBeNull()
  expect(ver([mercado], 4, { vistas: { lista: '2026-12-29' }, caladas: { lista: '2026-12-29' } })?.tipo).toBe('lista')
  expect(ver([mercado, notinha], 4, { vistas: { 'subiu:cafe': HOJE }, caladas: {} })?.tipo).toBe('lista')
})
