import { describe, expect, it } from 'vitest'
import { maioresMudancas, naJanela } from './fechamento'
import { acharConselhos, aindaDa, foiRecusado, mediana, mesCompleto, mesDoAjuste, semanasAteABase, temBase, type Base, type CategoriaDosMeses } from './regras'

const cat = (id: number, gasto: number[], teto: number | null, extra: Partial<CategoriaDosMeses> = {}): CategoriaDosMeses =>
  ({ id, nome: `C${id}`, gasto, tetos: gasto.map(() => teto), teto, ...extra })
const achar = (categorias: CategoriaDosMeses[], extra: Partial<Base> = {}) => acharConselhos({ completos: [true, true, true, true], categorias, pagos: [], ...extra })
const regras = (...a: Parameters<typeof achar>) => achar(...a).map(c => `${c.regra} ${c.alvo} ${c.sugerido ?? ''}`.trim())

describe('teto_irreal', () => {
  it('3 de 4 meses acima: mediana para cima, múltiplo de R$ 50', () => {
    expect(regras([cat(1, [95000, 98000, 97000, 80000], 90000)])).toEqual(['teto_irreal 1 100000'])
    expect(regras([cat(1, [95000, 98000, 90000, 80000], 90000)])).toEqual([])
    expect(regras([cat(1, [100000, 100000, 100000, 100000], 90000)])).toEqual(['teto_irreal 1 100000'])
    expect(mediana([1, 9, 3, 5])).toBe(4)
  })
  it('teto igual ao gasto não passou', () => expect(regras([cat(1, [90000, 90000, 90000, 90000], 90000)])).toEqual([]))
  it('já ajustado: não repete', () => expect(regras([cat(1, [95000, 98000, 97000, 80000], 90000, { teto: 100000 })])).toEqual([]))
})

describe('teto_folgado', () => {
  it('59%, 60% e 61%', () => {
    expect(regras([cat(1, [59000, 59000, 59000, 59000], 100000)])).toEqual(['teto_folgado 1 65000'])
    expect(regras([cat(1, [60000, 60000, 60000, 60000], 100000)])).toEqual([])
    expect(regras([cat(1, [59000, 59000, 61000, 59000], 100000)])).toEqual([])
  })
  it('mês com pouco registro não conta como economia', () =>
    expect(regras([cat(1, [59000, 59000, 10000, 59000], 100000)], { completos: [true, true, false, true] })).toEqual([]))
})

describe('categoria_subiu', () => {
  const so = (agora: number, antes: number) => regras([cat(1, [agora, antes, antes, antes], 1_000_000, { tetos: [null, null, null, null] })])
  it('25% e R$ 100, os dois', () => {
    expect(so(50000, 40000)).toEqual(['categoria_subiu 1'])
    expect(so(49999, 40000)).toEqual([])
    expect(so(39000, 30000)).toEqual([])
    expect(so(99900, 80000)).toEqual([])
    expect(so(100000, 80000)).toEqual(['categoria_subiu 1'])
  })
})

describe('um_paga_mais', () => {
  const dois = (a: number, b: number, a2 = a, b2 = b) => regras([], { pagos: [{ id: 'ana', apelido: 'Ana', valores: [a, a2] }, { id: 'beto', apelido: 'Beto', valores: [b, b2] }] })
  it('mais de 70% nos dois meses', () => {
    expect(dois(71, 29)).toEqual(['um_paga_mais ana'])
    expect(dois(70, 30)).toEqual([])
    expect(dois(71, 29, 70, 30)).toEqual([])
    expect(dois(0, 0)).toEqual([])
  })
})

describe('sem_teto', () => {
  it('só entre as 3 maiores, pela média de 3 meses', () => {
    const c = [cat(1, [40000, 40000, 40000, 40000], 50000), cat(2, [30000, 30000, 31000, 30000], null), cat(3, [20000, 20000, 20000, 20000], 25000), cat(4, [9000, 9000, 9000, 9000], null)]
    expect(regras(c)).toEqual(['sem_teto 2 30000'])
  })
})

it('prioridade na ordem da tabela, e dentro da regra o maior efeito', () => {
  expect(regras([cat(1, [95000, 98000, 97000, 80000], 90000), cat(2, [200000, 200000, 200000, 200000], 90000), cat(3, [100, 100, 100, 100], 100000)]).slice(0, 3))
    .toEqual(['teto_irreal 2 200000', 'teto_irreal 1 100000', 'teto_folgado 3 1000'])
})

describe('dados mínimos', () => {
  const dias = (mes: string, ds: number[]) => ds.map(d => `${mes}-${String(d).padStart(2, '0')}`)
  const quinze = Array.from({ length: 15 }, (_, i) => i * 2 + 1)
  it('15 gastos, e metade do mês parada não vale', () => {
    expect(mesCompleto(dias('2026-11', quinze), '2026-11-01')).toBe(true)
    expect(mesCompleto(dias('2026-11', quinze.slice(1)), '2026-11-01')).toBe(false)
    expect(mesCompleto(dias('2026-11', Array.from({ length: 20 }, (_, i) => (i % 10) + 1)), '2026-11-01')).toBe(false)
  })
  it('2 dos últimos 3; sem isso, nenhum conselho', () => {
    expect([temBase([true, false, true, false]), temBase([true, false, false, true])]).toEqual([true, false])
    expect(achar([cat(1, [95000, 98000, 97000, 80000], 90000)], { completos: [true, false, false, true] })).toEqual([])
    expect(achar([], { completos: [false, false, false, false] })).toEqual([])
  })
  it('semanas que faltam', () => {
    expect(semanasAteABase([false, false, false, false], '2026-12-30', false)).toBe(9)
    expect(semanasAteABase([true, false, false, false], '2026-12-30', true)).toBe(1)
    expect(semanasAteABase([true, false, false, false], '2026-12-30', false)).toBe(5)
    expect(aindaDa(dias('2026-12', [2, 5, 9, 20]), '2026-12-30')).toBe(true)
    expect(aindaDa(dias('2026-12', [2, 5, 9]), '2026-12-30')).toBe(false)
  })
})

it('recusado fica 3 meses sem voltar, só para a mesma regra e alvo', () => {
  const r = [{ regra: 'teto_irreal', alvo: '1', mes: '2026-10-01' }]
  const c = { regra: 'teto_irreal' as const, alvo: '1' }
  expect(['2026-10-01', '2027-01-01', '2027-02-01'].map(m => foiRecusado(c, r, m))).toEqual([true, true, false])
  expect(foiRecusado({ ...c, alvo: '2' }, r, '2026-11-01')).toBe(false)
})
it('mês do ajuste e janela do fechamento', () => {
  expect(['2026-12-15', '2026-12-16'].map(mesDoAjuste)).toEqual(['2026-12-01', '2027-01-01'])
  expect(['2027-01-05', '2027-01-06'].map(naJanela)).toEqual([true, false])
})
it('as três maiores mudanças', () => {
  const l = (categoria_id: number, centavos: number) => ({ categoria_id, nome: `C${categoria_id}`, centavos })
  expect(maioresMudancas([l(1, 100), l(2, 500), l(3, 50), l(5, 10)], [l(1, 100), l(2, 100), l(4, 300), l(5, 11)]).map(m => [m.nome, m.agora - m.antes])).toEqual([['C2', 400], ['C4', -300], ['C3', 50]])
})
