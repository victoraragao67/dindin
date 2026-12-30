import { describe, expect, it } from 'vitest'
import { lerCartao, proximaDivisao, respostaDeValor, textoPrivacidade } from './cartao'
import type { DadosCasca } from './casca'
import { novoItem, type ItemFila } from './fila-local'

const ana = { id: 'ana', apelido: 'Ana' }, beto = { id: 'beto', apelido: 'Beto' }
const dados: DadosCasca = {
  eu: ana, parceiro: beto, parceiroAdmin: false, tema: 'light', pendentes: [], saldo: null, em: '2026-12-29T12:00:00Z',
  categorias: [{ id: 1, nome: 'Mercado', aliases: [], emoji: '🛒', ordem: 1 }],
}
const ler = (texto: string, extra: Partial<ItemFila> = {}) =>
  lerCartao(novoItem('a', texto, '2026-12-29', 'ana', 1, extra), dados)

describe('quando dá para rachar', () => {
  const r = (texto: string, extra: Partial<ItemFila> = {}, d: DadosCasca = { ...dados, aReceber: [] }) =>
    lerCartao(novoItem('a', texto, '2026-12-29', 'ana', 1, extra), d).racha
  it('o texto abre a conta; sem falar em amigos, só o botão', () => {
    expect(r('200 no mercado, jantar com 3 amigos')).toBe('aberto')
    expect(r('80 no mercado')).toBe('oferecer')
    expect(r('80 no mercado', { racha: {} })).toBe('aberto')
    expect(r('200 no mercado, jantar com 3 amigos', { racha: false })).toBe('oferecer')
    expect(r('80 no mercado, dividir com o Beto')).toBe('oferecer')
  })
  it('antes e depois do Certo; não enquanto registra', () => {
    const decisao = { tipo: 'descartar' as const }
    expect(r('80 no mercado', { decisao })).toBeNull()
    expect(r('80 no mercado', { decisao, feito: 'confirmada' })).toBe('oferecer')
    expect(r('80 no mercado', { feito: 'desfeita' })).toBeNull()
  })
  it('parcelado, sem valor, ou sem a 056: nada', () => {
    expect(r('300 no mercado em 3x com 2 amigos')).toBeNull()
    expect(r('mercado com amigos')).toBeNull()
    expect(r('80 no mercado', {}, { ...dados, aReceber: null })).toBeNull()
    expect(r('80 no mercado', {}, dados)).toBeNull()
  })
})

describe('o que falta', () => {
  it('um por vez, na ordem: valor, categoria, quem pagou, data', () => {
    expect(ler('dia 20 a Carla pagou').faltam).toEqual(['valor', 'categoria', 'pagador', 'data'])
    expect(ler('80 no mercado').faltam).toEqual([])
    expect(ler('80 no mercado dia 20')).toMatchObject({ faltam: ['data'], gasto: null })
    expect(ler('80 no mercado dia vinte').faltam).toEqual(['data'])
    expect(ler('80 no mercado, a Carla pagou').faltam).toEqual(['pagador'])
  })
  it('respondido, registra com a resposta', () => {
    expect(ler('80 no mercado dia 20', { ajuste: { data_compra: '2026-12-20' } }).gasto?.data_compra).toBe('2026-12-20')
    expect(ler('80 no mercado, a Carla pagou', { ajuste: { pagador_id: 'beto' } }).gasto?.pagador_apelido).toBe('Beto')
  })
  it('só meu, ou sem par: não pergunta quem pagou', () => {
    expect(ler('80 no mercado, a Carla pagou', { escopo: 'pessoal' }).faltam).toEqual([])
    expect(lerCartao(novoItem('a', '80 no mercado, a Carla pagou', '2026-12-29', 'ana', 1), { ...dados, parceiro: null }).faltam).toEqual([])
  })
  it('corrigir a categoria ensina; repetir a que estava, não', () => {
    const d = { ...dados, categorias: [...dados.categorias, { id: 2, nome: 'Pet', aliases: [], emoji: '🐶', ordem: 2 }] }
    const corrigiu = (id?: number) => lerCartao(novoItem('a', '80 no mercado', '2026-12-29', 'ana', 1, { ajuste: { categoria_id: id } }), d).corrigiu
    expect([corrigiu(), corrigiu(1), corrigiu(2)]).toEqual([false, false, true])
  })
})

describe('categoria escolhida no cartão', () => {
  it('só faltava ela: fica pronto para registrar, e vale sobre a leitura que chegar depois', () => {
    expect(ler('40 na joalheria').gasto).toBeNull()
    expect(ler('40 na joalheria', { ajuste: { categoria_id: 1 } }).gasto).toMatchObject({ valor_total_centavos: 4000, categoria_id: 1 })
    expect(ler('40 na joalheria', { ajuste: { categoria_id: 1 }, sugestao: { ...ler('40 na joalheria').lido, categoria_id: 9 } }).categoria?.id).toBe(1)
  })
  it('por extenso responde "Quanto foi?"', () => {
    expect(respostaDeValor('quarenta reais')?.ajuste).toEqual({ valor_centavos: 4000 })
    expect(respostaDeValor('foi quarenta e cinco e noventa')?.ajuste).toEqual({ valor_centavos: 4590 })
    expect(respostaDeValor('trezentos reais em três vezes')?.ajuste).toEqual({ valor_centavos: 30000, parcelas: 3 })
    expect(respostaDeValor('quarenta reais de padaria')).toBeNull()
  })
})

describe('lerCartao', () => {
  it('registra o que está na tela', () => {
    expect(ler('80 no mercado').gasto).toEqual({
      valor_total_centavos: 8000, categoria_id: 1, pagador_apelido: 'Ana', parcelas: 1, divisao: '50_50',
      split_pagador_pct: null, data_compra: '2026-12-29', descricao: '80 no mercado',
    })
  })
  it.each([
    [{ pagador_id: 'beto' }, 'Beto', '50_50'],
    [{ deQuem: 'ana' }, 'Ana', 'so_pagador'],
    [{ deQuem: 'beto' }, 'Ana', 'so_outro'],
    // "Só Beto" continua do Beto quando troca quem pagou
    [{ deQuem: 'beto', pagador_id: 'beto' }, 'Beto', 'so_pagador'],
  ] as const)('%o', (ajuste, pagador_apelido, divisao) => {
    expect(ler('80 no mercado', { ajuste }).gasto).toMatchObject({ pagador_apelido, divisao })
  })
  it('valor respondido completa; parcelado e valor alto pedem conferência, não formulário', () => {
    expect(ler('mercado').gasto).toBeNull()
    expect(ler('mercado', { ajuste: { valor_centavos: 4500 } }).gasto?.valor_total_centavos).toBe(4500)
    expect(ler('300 em 3x no mercado')).toMatchObject({ conferir: '3x de R$\u00a0100,00', gasto: { parcelas: 3, valor_total_centavos: 30000 } })
    expect(ler('100 em 3x no mercado').conferir).toBe('3x de R$\u00a033,33, a última de R$\u00a033,34')
    expect(ler('8000 no mercado')).toMatchObject({ conferir: 'R$\u00a08.000,00. É isso mesmo?', gasto: { valor_total_centavos: 800000 } })
    expect(ler('9000 em 3x no mercado').conferir).toBe('3x de R$\u00a03.000,00. R$\u00a09.000,00. É isso mesmo?')
    expect(ler('80 no mercado').conferir).toBeNull()
    expect(ler('8000').conferir).toBeNull()
    expect(ler('80 no dentista').gasto).toBeNull()
  })
})

it('divisão alterna 50/50 → só eu → só o outro', () => {
  expect(proximaDivisao(null, ana, beto)).toBe('ana')
  expect(proximaDivisao(ana, ana, beto)).toBe('beto')
  expect(proximaDivisao(beto, ana, beto)).toBeNull()
})

describe('respostaDeValor', () => {
  it.each([
    ['45', { valor_centavos: 4500 }, null],
    ['foi 45,90', { valor_centavos: 4590 }, null],
    ['R$ 30 reais', { valor_centavos: 3000 }, null],
    ['300 em 3x', { valor_centavos: 30000, parcelas: 3 }, null],
    ['45, só meu', { valor_centavos: 4500 }, { escopo: 'pessoal', duvida: false }],
    ['45, meu', { valor_centavos: 4500 }, { escopo: 'pessoal', duvida: true }],
  ])('%s', (texto, ajuste, sinal) => expect(respostaDeValor(texto)).toEqual({ ajuste, sinal }))
  it.each(['60 na academia', 'na farmácia', '30 e 50', 'ok'])('não é resposta: %s', t => expect(respostaDeValor(t)).toBeNull())
})

it('só promete "não vê" para quem não alcança o banco', () => {
  expect(textoPrivacidade(dados)).toBe('Beto não vê')
  expect(textoPrivacidade({ ...dados, parceiroAdmin: true })).toBe('Não aparece para Beto no app')
  expect(textoPrivacidade({ parceiro: null, parceiroAdmin: true })).toBe('Só você vê no app')
})

describe('aprendizado no cartão', () => {
  const categorias = [...dados.categorias, { id: 8, nome: 'Pet', aliases: [], emoji: '🐶', ordem: 2 }]
  const com = (pessoal: boolean) => ({ ...dados, categorias, aprendizados: [{ termo: 'cobasi', categoria_id: 8, pessoal }] })
  const cat = (escopo: 'casal' | 'pessoal', pessoal: boolean, extra: Partial<ItemFila> = {}) =>
    lerCartao(novoItem('a', '90 na Cobasi', '2026-12-29', 'ana', 1, { escopo, ...extra }), com(pessoal)).categoria?.nome ?? null
  const sugestao = { valor_centavos: 9000, categoria_id: 8, pagador_id: 'ana', data_compra: '2026-12-29', descricao: null, interpretado_por: 'regra' as const }

  it('vale sem internet', () => expect(cat('casal', false)).toBe('Pet'))
  it('o pessoal só vale em gasto pessoal, e sai ao trocar para do casal', () => {
    expect(cat('pessoal', true)).toBe('Pet')
    expect(cat('casal', true)).toBeNull()
    expect(cat('casal', true, { sugestao })).toBeNull()
    expect(cat('casal', false, { sugestao })).toBe('Pet')
  })
})
