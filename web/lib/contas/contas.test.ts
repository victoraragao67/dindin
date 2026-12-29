import { describe, expect, it } from 'vitest'
import { bemDiferente, iguaisSeguidas, montarMes, ordenar, tituloPendentes, type ContaPendente, type Modelo } from './agrupar'
import { separar, type Registro, type Situacao } from './estado'
import { contaDoTexto, interpretarResposta } from './resposta'

const conta = (descricao: string, vencimento = '2027-01-05', valor = 8000): ContaPendente => ({
  template_id: descricao, competencia: `${vencimento.slice(0, 7)}-01`, vencimento, descricao, pagador_id: 'ana',
  divisao: '50_50', split_pagador_pct: null, valor_sugerido_centavos: valor,
})
const agua = conta('Água')
const luz = conta('Luz + Gás')

/** "confirmar Água 9250" */
const ler = (texto: string, contas: ContaPendente[], aba = false) => {
  const r = interpretarResposta(texto, contas, aba)
  return !r ? null : r.tipo === 'qual' ? 'qual' : [r.tipo, r.conta.descricao, r.tipo === 'confirmar' ? r.valor : null].filter(x => x !== null).join(' ')
}

describe('resposta com uma conta', () => {
  it.each([
    ['pode', 'confirmar Água'], ['Sim', 'confirmar Água'], ['ok, pode registrar', 'confirmar Água'],
    ['veio 92,50', 'confirmar Água 9250'], ['Foi 92,50 este mês', 'confirmar Água 9250'],
    ['não, veio 92,50', 'confirmar Água 9250'], ['a água veio 92,50', 'confirmar Água 9250'],
    ['paguei a água', 'confirmar Água'], ['paguei 92,50 de água', 'confirmar Água 9250'],
    ['pergunte amanhã', 'amanha Água'], ['não teve este mês', 'pular Água'], ['não', 'nao Água'],
  ])('%s', (texto, r) => expect(ler(texto, [agua])).toBe(r))

  it.each([
    '80 no mercado', 'veio 92,50 de uber', 'paguei 50', '92,50', 'água 92,50', 'uber ontem', 'pode?', 'pode pôr café na lista',
    'posso gastar 200?', 'acabou a água', 'comprei água', 'água e luz 80 e 90', 'sim, 80 no mercado', 'foi',
  ])('não é resposta: %s', texto => expect(ler(texto, [agua])).toBeNull())

  it('na aba Contas, só o valor basta; outro assunto continua sendo gasto', () => {
    expect(ler('92,50', [agua], true)).toBe('confirmar Água 9250')
    expect(ler('água 92,50', [agua], true)).toBe('confirmar Água 9250')
    expect(ler('80 no mercado', [agua], true)).toBeNull()
  })
  it('sem conta esperando, nada é resposta', () => expect(ler('pode', [], true)).toBeNull())
})

describe('resposta com várias', () => {
  it.each([
    ['veio 92,50', 'qual'], ['pode', 'qual'], ['pode registrar todas', 'qual'], ['pode a água e a luz', 'qual'],
    ['a água veio 92,50', 'confirmar Água 9250'], ['o gás veio 92,50', 'confirmar Luz + Gás 9250'], ['a luz não teve', 'pular Luz + Gás'],
    ['80 no mercado', null],
  ])('%s → %s', (texto, r) => expect(ler(texto, [agua, luz])).toBe(r))

  it('duas com a mesma palavra: vale a mais citada; no empate, pergunta', () => {
    const duas = [conta('Luz casa'), conta('Luz loja')]
    expect(ler('a luz veio 90', duas)).toBe('qual')
    expect(ler('a luz loja veio 90', duas)).toBe('confirmar Luz loja 9000')
  })
  it('a mesma conta de dois meses: não adivinha o mês', () => {
    expect(ler('a água veio 90', [agua, conta('Água', '2026-12-05')])).toBe('qual')
  })
})

describe('contaDoTexto', () => {
  const categorias = [{ id: 1, nome: 'Casa', aliases: ['agua', 'luz', 'aluguel'] }, { id: 2, nome: 'Lazer', aliases: ['spotify'] }]
  const ler = (t: string) => {
    const { nome, dia, diaPedido, valor, categoria_id, parceiroPaga } = contaDoTexto(t, categorias, 'Beto')
    return [nome, dia, diaPedido, valor, categoria_id, parceiroPaga]
  }
  it.each([
    ['água vence dia 5, uns 80 reais', ['Água', 5, null, 8000, 1, false]],
    ['A conta de luz vence todo dia 10, R$ 120,50', ['Luz', 10, null, 12050, 1, false]],
    ['aluguel de 1.500 todo dia 5, Beto paga', ['Aluguel', 5, null, 150000, 1, true]],
    ['Spotify dia 12 de cada mês 40,90', ['Spotify', 12, null, 4090, 2, false]],
    ['internet vence dia 31', ['Internet', 28, 31, null, null, false]],
    ['condomínio vence dia 31, uns 450 reais, Beto paga', ['Condomínio', 28, 31, 45000, null, true]],
    ['cadastrar Netflix todo mês', ['Netflix', null, null, null, null, false]],
    ['', ['', null, null, null, null, false]],
  ])('%s', (t, r) => expect(ler(t)).toEqual(r))
})

describe('valor e ordem', () => {
  it('mais de 50% diferente, para cima ou para baixo', () => {
    expect([12000, 12001, 4000, 3999, 8000].map(v => bemDiferente(v, 8000))).toEqual([false, true, false, true, false])
  })
  it('iguais seguidas, da mais nova para trás', () => {
    expect([[], [5], [5, 5, 5], [5, 5, 5, 5], [5, 5, 4, 5], [4, 5, 5]].map(iguaisSeguidas)).toEqual([0, 1, 3, 4, 2, 1])
  })
  it('a mais atrasada primeiro, e o título com a data certa', () => {
    const contas = ordenar([conta('Água', '2027-01-01'), conta('Luz', '2026-12-28')])
    expect(contas.map(c => c.descricao)).toEqual(['Luz', 'Água'])
    expect(tituloPendentes(contas, '2027-01-01')).toBe('2 contas esperando resposta. Posso registrar?')
    expect(tituloPendentes([contas[1]], '2027-01-01')).toBe('Água vence hoje. Posso registrar R$\u00a080?')
    expect(tituloPendentes([contas[0]], '2027-01-01')).toBe('Luz venceu em 28 de dezembro. Posso registrar R$\u00a080?')
  })
})

it('montarMes: próximas, registrado e a vencer', () => {
  const m = (id: string, dia_do_mes: number, modo: Modelo['modo'], extra: Partial<Modelo> = {}): Modelo =>
    ({ id, descricao: id, dia_do_mes, valor_centavos: 1000, modo, perguntar_desde: '2027-01-01', ...extra })
  const r = montarMes({
    hoje: '2027-01-10',
    modelos: [
      m('paga', 5, 'automatico'), m('esperando', 5, 'perguntar'), m('amanha', 6, 'perguntar'), m('pulada', 20, 'perguntar'),
      m('vem', 20, 'perguntar'), m('sozinha', 10, 'automatico'), m('mudou', 9, 'perguntar', { perguntar_desde: '2027-01-10' }),
    ],
    registradas: [{ template_id: 'paga', valor_centavos: 990 }, { template_id: null, valor_centavos: 10 }],
    excecoes: [
      { template_id: 'pulada', pulada: true, perguntar_em: null },
      { template_id: 'amanha', pulada: false, perguntar_em: '2027-01-11' },
    ],
  })
  expect(r.proximas.map(p => [p.id, p.adiadaPara])).toEqual([['amanha', '2027-01-11'], ['sozinha', null], ['vem', null]])
  expect([r.registrado, r.aVencer]).toEqual([1000, 3000])
})

it('separar: respondida hoje sai das abertas; no dia seguinte vale o servidor', () => {
  const reg = (c: ContaPendente, situacao: Situacao): [string, Registro] =>
    [`${c.template_id}|${c.competencia}`, { conta: c, dia: '2027-01-05', situacao }]
  const mapa = new Map([reg(agua, { fase: 'adiada' }), reg(luz, { fase: 'erro', erro: 'x' })])
  const nomes = (hoje: string) => {
    const { abertas, feitas } = separar([agua, luz], mapa, hoje)
    return [abertas.map(c => c.descricao), feitas.map(r => r.conta.descricao)]
  }
  expect(nomes('2027-01-05')).toEqual([['Luz + Gás'], ['Água']])
  expect(nomes('2027-01-06')).toEqual([['Água', 'Luz + Gás'], []])
})
