import { describe, expect, it } from 'vitest'
import { separarGastos, sinalDeEscopo, type Escopo } from './escopo'

const categorias = [
  { id: 1, nome: 'Mercado', aliases: ['feira'] },
  { id: 2, nome: 'Transporte', aliases: ['uber', '99'] },
]
const separar = (texto: string, seletor: Escopo = 'casal') =>
  separarGastos(texto, seletor, categorias, 'Bia').map(g => [g.texto, g.escopo, ...(g.duvida ? ['duvida'] : [])])

describe('sinalDeEscopo', () => {
  it.each<[string, Escopo | null]>([
    ['300 presente, só meu', 'pessoal'],
    ['60 na academia SO MINHA', 'pessoal'],
    ['40 gasto pessoal', 'pessoal'],
    ['50 de livro pra mim', 'pessoal'],
    ['50 de livro para mim', 'pessoal'],
    ['80 do nosso jantar', 'casal'],
    ['120 coisas da casa', 'casal'],
    ['90 de pizza, dividir', 'casal'],
    ['80 no mercado', null],
    ['40 personalizado', null],
    ['300 dividir em 3x', null],
    ['100 obra da casa da minha mãe', null],
    ['80 da casa, só meu', 'pessoal'],
  ])('%s → %s', (texto, esperado) => expect(sinalDeEscopo(texto)?.escopo ?? null).toBe(esperado))
})

describe('um gasto só', () => {
  it.each([
    '80 no mercado', '80 no mercado, eu paguei', '2 pizzas e 3 cocas por 90', 'água e luz 200',
    'mercado 30 e 50', '45,90 de uber', '280 em 3x no mercado', '20 no 99', 'comprei pão, leite e ovos por 45',
    '80 no mercado e 60', '1 mil e 200 de aluguel', '2 pizzas e 1 coca',
  ])('não separa: %s', texto => expect(separar(texto)).toEqual([[texto, 'casal']]))

  it('o texto vence o seletor; sem indicação, vale o seletor', () => {
    expect(separar('80 no mercado', 'pessoal')).toEqual([['80 no mercado', 'pessoal']])
    expect(separar('80 do nosso mercado', 'pessoal')).toEqual([['80 do nosso mercado', 'casal']])
    expect(separar('80 no mercado só meu')).toEqual([['80 no mercado só meu', 'pessoal']])
  })
})

describe('vários gastos', () => {
  it('cada um com seu escopo, e o texto de um não vai no outro', () => {
    expect(separar('80 no mercado e 60 na academia, esse é só meu')).toEqual([
      ['80 no mercado', 'casal'],
      ['60 na academia, esse é só meu', 'pessoal'],
    ])
    expect(separar('300 no presente, esse é só meu, e 80 no mercado')).toEqual([
      ['300 no presente, esse é só meu', 'pessoal'],
      ['80 no mercado', 'casal'],
    ])
    expect(separar('60 na academia só meu e 80 no mercado')).toEqual([
      ['60 na academia só meu', 'pessoal'],
      ['80 no mercado', 'casal'],
    ])
    expect(separar('80 no nosso mercado e 60 na academia só meu')).toEqual([
      ['80 no nosso mercado', 'casal'],
      ['60 na academia só meu', 'pessoal'],
    ])
  })

  it('separa por linha, ponto, vírgula e "mais"', () => {
    expect(separar('mercado 80\nuber 45,90')).toEqual([['mercado 80', 'casal'], ['uber 45,90', 'casal']])
    expect(separar('80 no mercado, 60 na academia mais 12,50 de uber.')).toHaveLength(3)
    expect(separar('80 mercado e 60 academia')).toHaveLength(2)
    expect(separar('20 no 99 e 30 no mercado')).toHaveLength(2)
  })

  it.each([
    'só meu: 60 na academia e 80 na farmácia',
    '80 no mercado e 60 na academia, só meu',
    '80 no mercado e 60 na academia só meu',
    '80 no mercado e 60 na academia, os dois são só meus',
    '80 no mercado e 60 na academia, a academia é só minha',
    '80 na loja, foi a surpresa do Beto, e 60 na academia, esse é só meu',
    '60 na loja só meu, 50 de estacionamento, foi a surpresa do Beto',
  ])('na dúvida, tudo pessoal: %s', texto => {
    const r = separar(texto)
    expect(r).toHaveLength(2)
    expect(r.every(([, escopo, d]) => escopo === 'pessoal' && d === 'duvida')).toBe(true)
  })

  it('sem conseguir separar, um pessoal torna a mensagem toda pessoal', () => {
    expect(separar('80 no mercado e 60 foi só meu')).toEqual([['80 no mercado e 60 foi só meu', 'pessoal', 'duvida']])
  })

  it('seletor vale para os que não dizem', () => {
    expect(separar('80 no mercado e 60 na academia', 'pessoal').map(g => g[1])).toEqual(['pessoal', 'pessoal'])
    expect(separar('80 da casa no mercado e 60 na academia', 'pessoal').map(g => g[1])).toEqual(['casal', 'pessoal'])
  })

  it('quem pagou e o dia do começo valem para todos', () => {
    expect(separar('Beto pagou 80 no mercado e 60 de uber').map(g => g[0]))
      .toEqual(['Beto pagou 80 no mercado', 'Beto pagou 60 de uber'])
    expect(separar('ontem 80 no mercado e eu paguei 60 de uber').map(g => g[0]))
      .toEqual(['ontem 80 no mercado', 'ontem eu paguei 60 de uber'])
  })

  it('mais de dez fica inteiro', () => {
    const texto = Array.from({ length: 11 }, (_, i) => `${20 + i} no mercado`).join(', ')
    expect(separar(texto)).toHaveLength(1)
  })
})

describe('sinais que só sugerem pessoal', () => {
  it.each([
    '300 presente pra Bia', '120 de presentes', '90 numa surpresa', '50 é segredo', '50 jantar, ela não pode saber', '50 de flores não pode nem saber', '50 na loja, ninguém pode saber', '200 aula particular',
    '300 na loja, não conta pra ela', '300 na loja não fala pro Beto', '300 na loja, não mostra para o Beto',
    '300 na loja, não é pra contar nada pra ela',
    '300 no meu tênis', '80 roupa minha', '40 meu', '100 nos meus livros', '60 na minha academia no meu cartão',
    '300 dividir em 3x no meu tênis', '300 presente pra minha mãe',
  ])('pessoal com aviso: %s', texto => expect(separar(texto)).toEqual([[texto, 'pessoal', 'duvida']]))

  it.each([
    '80 no mercado do meu bolso', '80 no mercado no meu cartão', '80 no mercado, minha parte', '80 no mercado, minha vez',
    '80 na farmácia da minha mãe', '50 pro meu irmão', '90 jantar com meus pais', '70 com as minhas tias',
    '80 no mercado que não conta',
  ])('não é sinal: %s', texto => expect(separar(texto)).toEqual([[texto, 'casal']]))

  it.each([
    '300 no nosso presente', '90 no presente, dividir', '80 surpresa da casa', '100 no meu tênis, dividir', '80 roupa minha, da casa',
  ])('"nosso", "da casa" e "dividir" vencem: %s', texto => expect(separar(texto, 'pessoal')).toEqual([[texto, 'casal']]))

  it.each(['300 no nosso presente, só meu', '80 da casa pra mim', '80 da casa, pessoal'])(
    'mas não vencem o que é dito com todas as letras: %s',
    texto => expect(separar(texto)).toEqual([[texto, 'pessoal']]),
  )
})

describe('sinais sugeridos com vários gastos', () => {
  it.each([
    '80 no mercado nosso e 40 meu', '40 meu e 80 no mercado nosso', '80 no mercado nosso 40 meu', '80 da casa no mercado, 40 minha',
    '40 no mercado nosso e 40 meu', '80 no mercado e 40 meu',
  ])('sem separar, tudo pessoal: %s', texto => expect(separar(texto)).toEqual([[texto, 'pessoal', 'duvida']]))

  it('o que diz qual foi a compra vale só para ela', () => {
    expect(separar('80 no mercado e 300 no meu tênis')).toEqual([['80 no mercado', 'casal'], ['300 no meu tênis', 'pessoal', 'duvida']])
    expect(separar('presente 300 e mercado 80')).toEqual([['presente 300', 'pessoal', 'duvida'], ['mercado 80', 'casal']])
    expect(separar('80 no mercado e 60 na academia, esse é meu')[0]).toEqual(['80 no mercado', 'casal'])
    expect(separar('80 no mercado nosso e 60 de roupa minha')).toEqual([
      ['80 no mercado nosso', 'casal'], ['60 de roupa minha', 'pessoal', 'duvida'],
    ])
  })

  it.each([
    '80 no mercado e 300 na loja, não conta pra ela', '80 no mercado e 300 na loja não conta pra ela',
    'segredo: 300 na loja e 80 no mercado', '80 no mercado e 60 na academia, tudo meu', '80 no mercado e 60 na academia meu',
  ])('o que pode falar de todos torna tudo pessoal: %s', texto => {
    const r = separar(texto)
    expect(r).toHaveLength(2)
    expect(r.every(g => g[1] === 'pessoal' && g[2] === 'duvida')).toBe(true)
  })
})

describe('gasto para o parceiro (Bia)', () => {
  it.each([
    '300 joia pra Bia', '300 joia para a Bia', '300 joia pra bia', '50 pro aniversário da Bia', '80 no curso da Bia', '45,90 no uber da Bia',
  ])('pessoal com aviso: %s', texto => expect(separar(texto)).toEqual([[texto, 'pessoal', 'duvida']]))

  it.each([
    'Bia pagou 45,90 de uber', 'a Bia pagou 45,90 de uber', '45,90 de uber que a Bia pagou', '80 no mercado com a Bia',
    '80 na loja da Bianca', '300 joia pra Beta',
  ])('não muda: %s', texto => expect(separar(texto)).toEqual([[texto, 'casal']]))

  it('"nosso" vence no mesmo gasto', () => {
    expect(separar('300 no nosso jantar da Bia')).toEqual([['300 no nosso jantar da Bia', 'casal']])
  })

  it('com vários gastos', () => {
    expect(separar('300 joia pra Bia e 80 no mercado')).toEqual([['300 joia pra Bia', 'pessoal', 'duvida'], ['80 no mercado', 'casal']])
    // No fim, pode estar falando dos dois
    expect(separar('80 de flores e 300 joia pra Bia').map(g => g[1])).toEqual(['pessoal', 'pessoal'])
    expect(separar('80 no mercado e 300 na loja, a Bia não pode saber').map(g => g[1])).toEqual(['pessoal', 'pessoal'])
    expect(separar('Bia pagou 80 no mercado e 60 de uber').map(g => g[1])).toEqual(['casal', 'casal'])
  })

  it('apelido com acento ou símbolo, e sem parceiro', () => {
    expect(sinalDeEscopo('300 joia pra zé', 'Zé')).toEqual({ escopo: 'pessoal', duvida: true })
    expect(sinalDeEscopo('300 joia pra J.', 'J.')).toEqual({ escopo: 'pessoal', duvida: true })
    expect(sinalDeEscopo('300 joia pra Bia', null)).toBeNull()
    expect(sinalDeEscopo('300 joia pra ', '')).toBeNull()
  })
})
