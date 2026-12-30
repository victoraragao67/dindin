import { beforeEach, describe, expect, it, vi } from 'vitest'

type Vinculo = { casal_id: string; user_id: string; status: string }

let usuario: { id: string } | null
let vinculos: Vinculo[]
const apelidos: Record<string, string> = { ana: 'Ana', beto: 'Beto', caio: 'Caio' }

vi.mock('react', () => ({ cache: (fn: unknown) => fn }))
vi.mock('./get-user', () => ({ getUser: async () => usuario }))
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    from: () => {
      let linhas = vinculos
      const resposta = () => linhas.map(v => ({
        casal_id: v.casal_id,
        casais:   { id: v.casal_id, status: v.status },
        users:    { id: v.user_id, apelido: apelidos[v.user_id] },
      }))
      const q = {
        select: () => q,
        order:  () => q,
        eq:  (col: keyof Vinculo, val: string) => { linhas = linhas.filter(v => v[col] === val); return q },
        neq: (col: keyof Vinculo, val: string) => { linhas = linhas.filter(v => v[col] !== val); return q },
        maybeSingle: async () => ({ data: resposta()[0] ?? null }),
        then: (ok: (r: unknown) => unknown) => Promise.resolve({ data: resposta() }).then(ok),
      }
      return q
    },
  }),
}))

import { getCasal } from './get-casal'

const ana = (casal_id: string, status: string): Vinculo => ({ casal_id, status, user_id: 'ana' })

beforeEach(() => {
  usuario = { id: 'ana' }
  vinculos = []
})

describe('getCasal', () => {
  it('casal ativo: devolve os dois apelidos', async () => {
    vinculos = [ana('c1', 'active'), { casal_id: 'c1', status: 'active', user_id: 'beto' }]
    expect(await getCasal()).toEqual({
      casalId: 'c1', status: 'active',
      parceiro: { id: 'beto', apelido: 'Beto' }, meuApelido: 'Ana', apelidos: ['Ana', 'Beto'],
    })
  })

  it('encerrou um casal e abriu outro: escolhe o novo, em qualquer ordem', async () => {
    const par = { casal_id: 'novo', status: 'active', user_id: 'caio' }
    vinculos = [ana('antigo', 'inactive'), ana('novo', 'active'), par]
    expect(await getCasal()).toMatchObject({ casalId: 'novo', parceiro: { apelido: 'Caio' } })
    vinculos = [ana('novo', 'active'), par, ana('antigo', 'inactive')]
    expect(await getCasal()).toMatchObject({ casalId: 'novo' })
  })

  it('ativo vence pendente, e pendente vence bloqueado', async () => {
    vinculos = [ana('b', 'blocked'), ana('p', 'pending'), ana('a', 'active')]
    expect(await getCasal()).toMatchObject({ casalId: 'a', status: 'active' })
    vinculos = [ana('b', 'blocked'), ana('p', 'pending')]
    expect(await getCasal()).toMatchObject({ casalId: 'p', status: 'pending', parceiro: null, apelidos: null })
  })

  it('só bloqueado: devolve blocked, para chegar em /bloqueado', async () => {
    vinculos = [ana('i', 'inactive'), ana('b', 'blocked')]
    expect(await getCasal()).toMatchObject({ casalId: 'b', status: 'blocked' })
  })

  it('só casal encerrado, nenhum vínculo ou sem sessão: vazio', async () => {
    const vazio = { casalId: null, status: null }
    vinculos = [ana('i', 'inactive')]
    expect(await getCasal()).toMatchObject(vazio)
    vinculos = []
    expect(await getCasal()).toMatchObject(vazio)
    usuario = null
    vinculos = [ana('a', 'active')]
    expect(await getCasal()).toMatchObject(vazio)
  })
})
