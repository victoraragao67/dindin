import type { SupabaseClient } from '@supabase/supabase-js'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { idDaParte, processarCaptura, refinarCaptura } from './processar'

const mockGerarJson = vi.fn()
vi.mock('../llm/gemini', () => ({ gerarJson: (...a: unknown[]) => mockGerarJson(...a) }))

type Linha = Record<string, unknown>
const ID = '11111111-1111-4111-8111-111111111111'
const base = {
  id: ID, casal_id: 'c', criado_por: 'ana', canal: 'app' as const, escopo: 'pessoal' as const,
  texto_original: '80 mercado 60 academia', data_compra: '2026-12-29',
  valor_centavos: null, categoria_id: null, pagador_id: 'ana', descricao: null, interpretado_por: 'nenhum' as const,
}

/** Só o que processar.ts usa do client: select com eq/in, update e upsert. */
function banco(linha: Linha) {
  const capturas: Linha[] = [linha]
  const tabelas: Record<string, Linha[]> = {
    capturas,
    categories: [{ id: 1, nome: 'Mercado', aliases: [], casal_id: 'c', ativo: true }],
    casal_membros: [{ casal_id: 'c', users: { id: 'ana', apelido: 'Ana' } }, { casal_id: 'c', users: { id: 'beto', apelido: 'Beto' } }],
  }
  const from = (t: string) => {
    let linhas = tabelas[t] ?? [], mudanca: Linha | null = null
    const q = {
      select: () => q, order: () => q, or: () => q, limit: () => q,
      update: (m: Linha) => { mudanca = m; return q },
      upsert: async (novas: Linha[]) => {
        for (const n of novas) if (!capturas.some(c => c.id === n.id)) capturas.push({ status: 'pendente', ...n })
        return { error: null }
      },
      eq: (k: string, v: unknown) => { linhas = linhas.filter(l => l[k] === v); return q },
      in: (k: string, v: unknown[]) => { linhas = linhas.filter(l => v.includes(l[k])); return q },
      then: (ok: (r: unknown) => void) => {
        if (mudanca) linhas.forEach(l => Object.assign(l, mudanca))
        ok({ data: linhas, error: null })
      },
    }
    return q
  }
  return { db: { from } as unknown as SupabaseClient, capturas }
}

const gastoIA = (trecho: string, valor_reais: number) =>
  ({ trecho, valor_reais, categoria_id: null, pagador: 'eu', data_compra: null, descricao: null })

beforeEach(() => {
  mockGerarJson.mockReset().mockResolvedValue({ gastos: [gastoIA('80 mercado', 80), gastoIA('60 academia', 60)] })
})

describe('separação pela IA', () => {
  it('as partes de uma captura pessoal nascem pessoais', async () => {
    const { db, capturas } = banco({ ...base, status: 'pendente' })
    expect(await refinarCaptura(db, base)).toHaveLength(2)
    expect(capturas.map(c => [c.texto_original, c.escopo, c.valor_centavos, c.criado_por])).toEqual([
      ['80 mercado', 'pessoal', 8000, 'ana'],
      ['60 academia', 'pessoal', 6000, 'ana'],
    ])
  })

  it('a IA não muda o escopo, mesmo que responda um', async () => {
    mockGerarJson.mockResolvedValue({ gastos: [{ ...gastoIA('x', 80), escopo: 'casal' }] })
    const { db, capturas } = banco({ ...base, status: 'pendente', texto_original: '80 no dentista' })
    await processarCaptura(db, { ...base, texto_original: '80 no dentista' })
    expect(capturas[0]).toMatchObject({ escopo: 'pessoal', valor_centavos: 8000 })
  })

  it('repetir não duplica', async () => {
    const { db, capturas } = banco({ ...base, status: 'pendente' })
    await refinarCaptura(db, base)
    await refinarCaptura(db, base)
    expect(capturas).toHaveLength(2)
  })

  it.each([
    ['resolvida', { status: 'descartada' }],
    ['com o escopo trocado', { status: 'pendente', escopo: 'casal' }],
  ])('captura %s no meio: nenhuma parte sobra pendente', async (_, mudou) => {
    const { db, capturas } = banco({ ...base, ...mudou })
    expect(await refinarCaptura(db, base)).toBeNull()
    expect(capturas[0].texto_original).toBe(base.texto_original)
    expect(capturas[1].status).toBe('descartada')
  })

  it('valor já respondido: a mensagem fica inteira', async () => {
    const respondida = { ...base, valor_centavos: 14000 }
    const { db, capturas } = banco({ ...respondida, status: 'pendente' })
    await refinarCaptura(db, respondida)
    expect(capturas).toHaveLength(1)
    expect(capturas[0].valor_centavos).toBe(14000)
  })
})

it('id da parte é UUID e estável', () => {
  expect(idDaParte(ID, 1)).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/)
  expect(idDaParte(ID, 1)).toBe(idDaParte(ID, 1))
  expect(idDaParte(ID, 1)).not.toBe(idDaParte(ID, 2))
})
