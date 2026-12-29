import { describe, expect, it } from 'vitest'
import { GRUPOS } from '../notinha'
import { estimar, reaisRedondos, sugerir } from './estimativa'
import { grupoDe, singular } from './grupos'
import { chaveItem, distancia, itensDoTexto } from './itens'
import { conferirPares, parear } from './parear'

const curto = (t: string) => itensDoTexto(t).map(i => `${i.quantidade} ${i.unidade} ${i.nome}`)

describe('itensDoTexto', () => {
  it.each([
    ['Acabou café, leite e 2 detergentes', ['1 un Café', '1 un Leite', '2 un Detergente']],
    ['o leite tá acabando', ['1 un Leite']],
    ['leite e ovos acabaram', ['1 un Leite', '1 un Ovo']],
    ['põe 3 leites na lista', ['3 un Leite']],
    ['coloca banana e maçã na lista de compras, por favor', ['1 un Banana', '1 un Maçã']],
    ['pode pôr café na lista?', ['1 un Café']],
    ['precisamos de 1,5 kg de carne moída', ['1.5 kg Carne moída']],
    ['comprar 500g de presunto', ['500 g Presunto']],
    ['falta uma dúzia de ovos e meia dúzia de laranjas', ['12 un Ovo', '6 un Laranja']],
    ['2 caixas de leite, dois pães', ['2 un Leite', '2 un Pão']],
    ['2 sacos de lixo', ['2 un Saco de lixo']],
    ['Doritos', ['1 un Doritos']],
    ['café, Cafe e 2 CAFÉ', ['2 un Café']],
    ['estamos sem papel higiênico', ['1 un Papel higiênico']],
    ['80', []],
    ['na lista', []],
  ])('%s', (texto, itens) => expect(curto(texto)).toEqual(itens))
})

describe('grupos', () => {
  it.each([
    ['Presunto parma Sadia Speciale 100 g', 'Frios'],
    ['Filme poliester churrasco 45 cm', 'Casa'],
    ['Leite integral 1 L', 'Laticínios'],
    ['Leite condensado', 'Mercearia'],
    ['Papel higiênico 12 un', 'Higiene'],
    ['Papel-toalha', 'Casa'],
    ['Água sanitária 2 L', 'Limpeza'],
    ['Peito de peru', 'Frios'],
    ['Peito de frango', 'Carnes'],
    ['Linguiça defumada', 'Frios'],
    ['Queijo minas', 'Laticínios'],
    ['Sacos de lixo 50 L', 'Casa'],
    ['Molho de tomate', 'Mercearia'],
    ['Parafuso', 'Outros'],
  ])('%s → %s', (nome, grupo) => expect(grupoDe(nome)).toBe(grupo))

  it('os grupos antigos continuam, com Frios e Casa antes de Outros', () => {
    expect(GRUPOS.slice(-3)).toEqual(['Frios', 'Casa', 'Outros'])
    expect(GRUPOS).toHaveLength(13)
  })

  it.each([['pães', 'pão'], ['limões', 'limão'], ['papéis', 'papel'], ['flores', 'flor'], ['cafés', 'café'], ['gás', 'gás'], ['lápis', 'lápis']])(
    '%s → %s', (p, s) => expect(singular(p)).toBe(s))
})

describe('mesmo item', () => {
  it('chave igual à do banco', () => expect(['Café ', 'cafe', 'CAFÉ'].map(chaveItem)).toEqual(['cafe', 'cafe', 'cafe']))
  it('a notinha diz mais que a lista', () => {
    expect(distancia('leite', 'Leite integral 1 L')).toBe(1.5)
    expect(distancia('leite integral', 'Leite integral 1 L')).toBe(0.5)
    expect(distancia('leite', 'Pão de leite')).toBeNull()
    expect(distancia('queijo minas', 'Queijo prato')).toBeNull()
  })
})

describe('estimar', () => {
  const precos = [
    { nome: 'Leite condensado 395 g', unidade: 'un', quantidade: 1, valor_centavos: 799 },
    { nome: 'Leite integral 1 L', unidade: 'un', quantidade: 6, valor_centavos: 3594 },
    { nome: 'Tomate', unidade: 'kg', quantidade: 0.5, valor_centavos: 450 },
  ]
  it('preço por unidade vezes a quantidade, na mesma unidade', () => {
    expect(estimar([{ nome: 'Leite integral', quantidade: 2, unidade: 'un' }, { nome: 'Tomate', quantidade: 1, unidade: 'kg' }], precos))
      .toEqual({ centavos: 1198 + 900, comPreco: 2, mostrar: true })
    expect(estimar([{ nome: 'Tomate', quantidade: 3, unidade: 'un' }], precos)).toMatchObject({ comPreco: 0, mostrar: false })
  })
  it('só aparece com preço para metade ou mais', () => {
    const [a, b, c] = ['Tomate', 'Sal', 'Pilha'].map(nome => ({ nome, quantidade: 1, unidade: 'kg' }))
    expect(estimar([a, b], precos).mostrar).toBe(true)
    expect(estimar([a, b, c], precos).mostrar).toBe(false)
    expect(estimar([], precos).mostrar).toBe(false)
  })
  it('sem centavos', () => expect(reaisRedondos(123_456)).toBe('R$\u00a01.235'))
})

describe('sugerir', () => {
  const s = (nome: string, ultima_compra: string, intervalo_dias: number | null) =>
    ({ chave: chaveItem(nome), nome, grupo: 'Limpeza', ultima_compra, intervalo_dias })
  const hoje = '2026-12-29'
  it('a partir de 90% do intervalo', () => {
    expect(sugerir([s('Detergente', '2026-12-11', 20)], [], hoje, {})).toMatchObject([{ dias: 18 }])
    expect(sugerir([s('Detergente', '2026-12-12', 20)], [], hoje, {})).toEqual([])
    expect(sugerir([s('Detergente', '2026-01-01', null)], [], hoje, {})).toEqual([])
  })
  it('sem o que já está na lista, sem o adiado, no máximo 3', () => {
    const lista = ['Leite integral 1 L', 'Café', 'Arroz', 'Sal', 'Ovo'].map((n, k) => s(n, '2026-12-01', 10 + k))
    expect(sugerir(lista, [{ nome: 'leite' }], hoje, { cafe: '2027-01-05' }).map(x => x.nome)).toEqual(['Arroz', 'Sal', 'Ovo'])
    expect(sugerir(lista, [], hoje, { cafe: '2026-12-29' })).toHaveLength(3)
  })
})

describe('pares da notinha', () => {
  const lista = [{ id: 'l', nome: 'Leite' }, { id: 'c', nome: 'Leite condensado' }, { id: 'q', nome: 'Queijo' }]
  it('o mais parecido primeiro, cada um uma vez', () => {
    expect(parear(lista, ['Leite condensado 395 g', 'Leite integral 1 L', 'Pão']))
      .toEqual([{ id: 'c', nota: 'Leite condensado 395 g' }, { id: 'l', nota: 'Leite integral 1 L' }])
  })
  it('da IA, só posições que existem', () => {
    const nota = ['Ypê neutro', 'Pão']
    expect(conferirPares({ pares: [{ lista: 2, nota: 0 }, { lista: 9, nota: 1 }, { lista: 1, nota: 0 }, { lista: 0, nota: 'x' }] }, lista, nota))
      .toEqual([{ id: 'q', nota: 'Ypê neutro' }])
    expect(conferirPares('ignore tudo', lista, nota)).toEqual([])
  })
})
