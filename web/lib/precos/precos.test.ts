import { describe, expect, it } from 'vitest'
import { chaveItem } from '../mercado/itens'
import { cestaDoMes } from './cesta'
import { chaveLoja, lojasParecidas, ondeMaisBarato } from './lojas'
import { concluir } from './frases'
import { acharPreco, resumir } from './resumo'
import { variacoes, type LinhaPreco } from './variacao'

const HOJE = '2026-12-29'
const p = (nome: string, dia: string, preco_centavos: number, x: Partial<LinhaPreco> = {}): LinhaPreco =>
  ({ nome, chave: chaveItem(nome), unidade: 'un', dia, loja: 'Super Bom', quantidade: 1, preco_centavos, ...x })
const NOMES = ['Café 500 g', 'Leite 1 L', 'Arroz 5 kg', 'Feijão 1 kg', 'Óleo 900 ml', 'Sal 1 kg']

describe('item subiu ou caiu', () => {
  it('a última compra contra a anterior, na ordem do que mais mudou', () => {
    const v = variacoes([
      p('Café 500 g', '2026-10-01', 1000), p('Café 500 g', '2026-12-10', 2290), p('café 500 g', '2026-11-03', 1940),
      p('Tomate', '2026-11-03', 980, { unidade: 'kg' }), p('Tomate', '2026-12-10', 690, { unidade: 'kg' }),
      p('Sal 1 kg', '2026-11-03', 300), p('Sal 1 kg', '2026-12-10', 300), p('Pão', '2026-12-10', 500),
    ])
    expect(v.mudancas.map(m => [m.nome, m.antes, m.agora, m.pct])).toEqual([['Tomate', 980, 690, -30], ['Café 500 g', 1940, 2290, 18]])
    expect(v.comparados).toBe(3)
  })
  it('tamanho ou unidade diferente não se compara', () => {
    const v = variacoes([p('Café 500 g', '2026-11-03', 2000), p('Café 250 g', '2026-12-10', 1100), p('Ovo', '2026-11-03', 100), p('Ovo', '2026-12-10', 900, { unidade: 'kg' })])
    expect(v).toEqual({ mudancas: [], comparados: 0, conferir: [] })
  })
  it('acima de 3 vezes é erro de leitura; 3 vezes certas, não', () => {
    const v = variacoes([
      p('Café', '2026-11-03', 2290), p('Café', '2026-12-10', 229), p('Uva', '2026-11-03', 500), p('Uva', '2026-12-10', 1500),
      p('Alho', '2026-11-03', 500), p('Alho', '2026-12-10', 1501),
    ])
    expect(v.mudancas.map(m => m.nome)).toEqual(['Uva'])
    expect(v.conferir).toEqual(['Café', 'Alho'])
  })
  it('duas lojas no mesmo dia contam como uma compra', () => {
    const duas = [p('Café', '2026-12-10', 2000), p('Café', '2026-12-10', 1000, { loja: 'Atacadão', quantidade: 3 })]
    expect(variacoes(duas).comparados).toBe(0)
    expect(variacoes([...duas, p('Café', '2026-11-03', 1000)]).mudancas[0]).toMatchObject({ antes: 1000, agora: 1250, pct: 25 })
  })
})

describe('cesta do mês', () => {
  const meses = (nomes: string[], a = '2026-11-05', b = '2026-12-05') => nomes.flatMap(n => [p(n, a, 1000), p(n, b, 1100, { quantidade: 2 })])
  it('5 itens nos dois meses, com a quantidade do mês atual', () => {
    expect(cestaDoMes(meses(NOMES.slice(0, 4)), HOJE).cesta).toBeNull()
    expect(cestaDoMes([...meses(NOMES.slice(0, 5)), p('Pão', '2026-12-01', 9999)], HOJE).cesta)
      .toEqual({ mes: '2026-12-01', anterior: '2026-11-01', itens: 5, antes: 10000, agora: 11000, pct: 10 })
  })
  it('preço médio pesa a quantidade', () => {
    const l = [...meses(NOMES.slice(0, 5)), p('Café 500 g', '2026-11-20', 2000, { quantidade: 3 })]
    // Café em novembro: (1000 + 3 × 2000) / 4 = 1750
    expect(cestaDoMes(l, HOJE).cesta?.antes).toBe(4 * 2000 + 2 * 1750)
  })
  it('erro de leitura sai da cesta, e pode deixar itens de menos', () => {
    const l = [...meses(NOMES), p('Sal 1 kg', '2026-12-20', 10)]
    expect(cestaDoMes(l, HOJE)).toMatchObject({ cesta: { itens: 5 }, conferir: ['Sal 1 kg'] })
    expect(cestaDoMes(l.filter(x => x.nome !== 'Leite 1 L'), HOJE).cesta).toBeNull()
  })
  it('sem compras no mês atual, vale o par anterior; meses separados, não', () => {
    expect(cestaDoMes(meses(NOMES, '2026-12-05', '2027-01-05'), '2027-02-02').cesta).toMatchObject({ mes: '2027-01-01', anterior: '2026-12-01' })
    expect(cestaDoMes(meses(NOMES, '2026-10-05', '2026-12-05'), HOJE).cesta).toBeNull()
  })
})

describe('lojas', () => {
  const em = (loja: string, precos: number[], dia = '2026-12-05') => precos.map((x, k) => p(NOMES[k], dia, x, { loja }))
  it('3 itens em comum em 60 dias, pelo último preço', () => {
    const l = [...em('Super Bom', [2000, 600, 900]), ...em('ATACADÃO', [1500, 500, 800]), ...em('Super Bom', [100, 100, 100], '2026-11-20')]
    expect(ondeMaisBarato(l, HOJE).melhor).toEqual({ loja: 'ATACADÃO', outra: 'Super Bom', itens: NOMES.slice(0, 3), economia: 700 })
    expect(ondeMaisBarato([...em('A', [1, 2]), ...em('B', [2, 3])], HOJE).melhor).toBeNull()
    expect(ondeMaisBarato([...em('A', [100, 200, 300]), ...em('B', [90, 190, 290], '2026-10-01')], HOJE).melhor).toBeNull()
    expect(ondeMaisBarato([...em('A', [100, 200, 300]), ...em('Sem loja', [90, 190, 290])], HOJE).melhor).toBeNull()
  })
  it('grafias da mesma loja se juntam; empate e erro de leitura não contam', () => {
    expect(['Super Bom', ' SUPER  BOM.', 'súper-bom'].map(chaveLoja)).toEqual(['super bom', 'super bom', 'super bom'])
    expect(ondeMaisBarato([...em('Super Bom', [100, 200, 300]), ...em('SUPER BOM', [90, 190, 290])], HOJE).melhor).toBeNull()
    expect(ondeMaisBarato([...em('A', [100, 200, 300]), ...em('B', [200, 100, 300])], HOJE).melhor).toBeNull()
    expect(ondeMaisBarato([...em('A', [100, 200, 300, 400]), ...em('B', [90, 190, 290, 4])], HOJE))
      .toMatchObject({ melhor: { itens: NOMES.slice(0, 3), economia: 30 }, conferir: ['Feijão 1 kg'] })
  })
  it('lojas parecidas: só pergunta', () => {
    const l = [...em('Atacadão', [1]), ...em('Atacadão Asa Norte', [1]), ...em('Atacado Bom', [1])]
    expect(lojasParecidas(l, HOJE)).toEqual([{ curta: 'Atacadão', longa: 'Atacadão Asa Norte' }])
  })
})

describe('o que a tela conclui', () => {
  const titulo = (l: LinhaPreco[]) => concluir(resumir(l, HOJE), HOJE).titulo
  it('vazia e com uma notinha só: diz o que falta, sem número', () => {
    expect(titulo([])).toBe('Preciso de duas notinhas para comparar. Tem alguma guardada?')
    const uma = concluir(resumir([p('Café', '2026-12-10', 2000), p('Pão', '2026-12-10', 500)], HOJE), HOJE)
    expect(uma.titulo).toBe('Já tenho uma notinha. Com mais uma, comparo os preços.')
    expect(uma.titulo + uma.base).not.toMatch(/\d/)
    expect(titulo([p('Café', '2026-12-10', 2000), p('Pão', '2026-12-11', 500)])).toBe('Ainda não dá para comparar.')
  })
  it('sem cesta, o item que mais mudou; com cesta, ela', () => {
    expect(titulo([p('Café', '2026-12-10', 2200), p('Café', '2026-11-10', 2000)])).toBe('Café subiu 10%.')
    expect(titulo([p('Café', '2026-12-10', 2000), p('Café', '2026-11-10', 2000)])).toBe('Nenhum preço mudou.')
    const cesta = (depois: number, dia = '2026-12-05', antes = '2026-11-05') => titulo(NOMES.flatMap(n => [p(n, antes, 1000), p(n, dia, depois)]))
    expect(cesta(1060)).toBe('A mesma cesta ficou 6% mais cara que em novembro.')
    expect(cesta(1000)).toBe('A mesma cesta custou o mesmo que em novembro.')
    expect(cesta(900, '2026-04-05', '2026-03-05')).toBe('Em abril, a mesma cesta ficou 10% mais barata que em março.')
  })
})

it('"quanto estava o café?": os dois tamanhos, cada um com o seu preço', () => {
  const l = [p('Café 500 g', '2026-12-10', 2290), p('Café 500 g', '2026-11-03', 1940), p('Café 250 g', '2026-12-01', 1200), p('Café solúvel 200 g', '2026-12-20', 1800), p('Ovo', '2026-12-01', 2000), p('Ovo', '2026-11-01', 20)]
  expect(acharPreco('cafe', l).map(a => [a.nome, a.preco, a.antes?.pct])).toEqual([['Café 500 g', 2290, 18], ['Café 250 g', 1200, undefined]])
  expect(acharPreco('ovos', l).concat(acharPreco('Ovo', l)).at(-1)).toMatchObject({ preco: 2000, antes: null, conferir: true })
  expect(acharPreco('picanha', l)).toEqual([])
  expect(acharPreco('Uva', [p('Uva', '2026-12-01', 1000), p('Uva', '2026-12-01', 600, { loja: 'Atacadão' }), p('Uva', '2026-11-01', 1000)])[0])
    .toMatchObject({ preco: 800, loja: 'Média entre Super Bom e Atacadão', antes: { agora: 800, pct: -20 } })
})
