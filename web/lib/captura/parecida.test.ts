import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buscarParecida, escolherParecida, textoParecida, type Candidata } from './parecida'

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-29T15:00:00Z')) })
afterEach(() => { vi.useRealTimers() })

const g = { categoria_id: 1, data_compra: '2026-12-29' }
const cand = (x: Partial<Candidata> = {}): Candidata =>
  ({ ...g, criada_em: '2026-12-29T12:00:00Z', registrada: true, autor_id: 'beto', captura: null, ...x })

describe('escolherParecida', () => {
  it('mesma categoria com 1 dia, ou mesmo dia em outra; nunca as duas diferentes', () => {
    expect(escolherParecida(g, [cand()])).not.toBeNull()
    expect(escolherParecida(g, [cand({ data_compra: '2026-12-28' })])).not.toBeNull()
    expect(escolherParecida(g, [cand({ categoria_id: 2 })])).not.toBeNull()
    expect(escolherParecida(g, [cand({ categoria_id: 2, data_compra: '2026-12-28' })])).toBeNull()
    expect(escolherParecida(g, [])).toBeNull()
  })
  it('prefere a mais parecida', () => {
    const certa = cand()
    expect(escolherParecida(g, [cand({ categoria_id: 2 }), certa, cand({ registrada: false })])).toBe(certa)
  })
})

describe('buscarParecida', () => {
  const pedidos: { tabela: string; filtros: unknown[][] }[] = []
  const db = (linhas: Record<string, unknown[]>) => {
    pedidos.length = 0
    return {
      from(tabela: string) {
        const p = { tabela, filtros: [] as unknown[][] }
        pedidos.push(p)
        const q: Record<string, unknown> = { then: (ok: (v: unknown) => void) => ok({ data: linhas[tabela] ?? [], error: null }) }
        for (const m of ['select', 'eq', 'neq', 'gte', 'lte']) q[m] = (...a: unknown[]) => { p.filtros.push([m, ...a]); return q }
        return q
      },
    } as unknown as Parameters<typeof buscarParecida>[0]
  }
  const q = { casalId: 'c', eu: 'ana', capturaId: 'nova', valor_centavos: 8000, ...g, notinha: true }
  const base = { users: [{ id: 'ana', apelido: 'Ana' }, { id: 'beto', apelido: 'Beto' }], categories: [{ id: 1, nome: 'Mercado' }] }
  const gasto = (itens: unknown[]) => ({
    ...g, created_at: '2026-12-29T12:00:00Z', capturas: [{ id: 'velha', criado_por: 'beto', captura_itens: itens }],
  })

  it('nunca lê gasto pessoal; captura só do casal e só do outro', async () => {
    await buscarParecida(db(base), q)
    expect(pedidos.map(p => p.tabela)).toEqual(['expenses', 'capturas', 'users', 'categories', 'rachas'])
    expect(pedidos[4].filtros).toEqual(expect.arrayContaining([['eq', 'escopo', 'casal'], ['eq', 'casal_id', 'c']]))
    expect(pedidos[1].filtros).toEqual(expect.arrayContaining([['eq', 'escopo', 'casal'], ['neq', 'criado_por', 'ana'], ['eq', 'status', 'pendente']]))
    expect(pedidos[0].filtros).toEqual(expect.arrayContaining([
      ['eq', 'cancelado', false], ['eq', 'origem', 'pwa'], ['eq', 'valor_total_centavos', 8000],
      ['gte', 'data_compra', '2026-12-28'], ['lte', 'data_compra', '2026-12-30'], ['gte', 'created_at', '2026-12-26T15:00:00.000Z'],
    ]))
  })
  it('gasto rachado: compara a compra inteira, não a parte de casa', async () => {
    const rachado = { ...gasto([]), id: 'e1', cancelado: false }
    const rachas = [{ valor_total_centavos: 20000, expense_id: 'e1', expenses: rachado }]
    expect(await buscarParecida(db({ ...base, rachas }), { ...q, valor_centavos: 20000 })).toMatchObject({ autor: 'Beto', valor_centavos: 20000 })
    // Os R$ 80 que ficaram em casa não são a compra
    expect(await buscarParecida(db({ ...base, rachas, expenses: [rachado] }), q)).toBeNull()
    expect(await buscarParecida(db({ ...base, rachas: [{ ...rachas[0], expenses: { ...rachado, cancelado: true } }] }), { ...q, valor_centavos: 20000 })).toBeNull()
  })
  it('juntar só com notinha, e só se a outra não tem itens', async () => {
    expect(await buscarParecida(db({ ...base, expenses: [gasto([])] }), q)).toMatchObject({ autor: 'Beto', eu: false, alvo: 'velha' })
    expect(await buscarParecida(db({ ...base, expenses: [gasto([{ id: 'i' }])] }), q)).toMatchObject({ alvo: null })
    expect(await buscarParecida(db({ ...base, expenses: [gasto([])] }), { ...q, notinha: false })).toMatchObject({ alvo: null })
  })
})

describe('textoParecida', () => {
  const p = { autor: 'Beto', eu: false, valor_centavos: 8000, categoria: 'Mercado', data_compra: '2026-12-29', alvo: null }
  it.each([
    [{}, 'Beto já anotou R$\u00a080,00 em Mercado hoje. É a mesma compra?'],
    [{ eu: true, data_compra: '2026-12-28' }, 'Você já anotou R$\u00a080,00 em Mercado ontem. É a mesma compra?'],
    [{ autor: null, categoria: null, data_compra: '2026-12-27' }, 'Já está registrado: R$\u00a080,00, dia 27/12. É a mesma compra?'],
  ])('%o', (x, esperado) => expect(textoParecida({ ...p, ...x })).toBe(esperado))
})
