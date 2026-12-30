import { beforeEach, describe, expect, it, vi } from 'vitest'

// Ações de app/onboarding/actions.ts, com banco e e-mail simulados.

let status: string | null
let recentes: unknown[]
let erroMembro: { message: string } | null
let trocaResposta: { data: unknown; error: unknown }
const apagados: string[] = []
const inseridos: string[] = []

const rpc = vi.fn(async () => trocaResposta)
const signInWithOtp = vi.fn(async (): Promise<{ error: unknown }> => ({ error: null }))

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('next/navigation', () => ({ redirect: (url: string) => { throw new Error(`redirect:${url}`) } }))
vi.mock('@/lib/supabase/get-user', () => ({
  getUser: async () => ({ id: 'ana', email: 'ana@exemplo.com', user_metadata: {} }),
}))
vi.mock('@/lib/supabase/get-casal', () => ({
  getCasal: async () => ({ casalId: status && 'c1', status }),
}))
vi.mock('@/lib/supabase/server', () => ({
  createClient: () => {
    const q = { select: () => q, eq: () => q, gt: () => q, limit: async () => ({ data: recentes }) }
    return { rpc, auth: { signInWithOtp }, from: () => q }
  },
}))
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    from: (tabela: string) => ({
      insert: () => {
        inseridos.push(tabela)
        return tabela === 'casais'
          ? { select: () => ({ single: async () => ({ data: { id: 'novo' }, error: null }) }) }
          : Promise.resolve({ error: erroMembro })
      },
      delete: () => ({ eq: async (_: string, id: string) => { apagados.push(id) } }),
    }),
  }),
}))

import { cancelarConvite, criarCasal, trocarConvite } from '../app/onboarding/actions'

const troca = (novo: boolean) => ({ data: { ok: true, token: 'AB3C7D', novo }, error: null })

beforeEach(() => {
  status = null
  recentes = []
  erroMembro = null
  trocaResposta = troca(true)
  apagados.length = 0
  inseridos.length = 0
  rpc.mockClear()
  signInWithOtp.mockReset().mockResolvedValue({ error: null })
  vi.spyOn(console, 'error').mockReset()
})

describe('trocarConvite', () => {
  it('convite novo: envia o e-mail para o endereço normalizado', async () => {
    expect(await trocarConvite(' Beto@Exemplo.com ')).toEqual({ ok: true, emailEnviado: true })
    expect(rpc).toHaveBeenCalledWith('trocar_convite', { p_email: 'beto@exemplo.com' })
    expect(signInWithOtp).toHaveBeenCalledWith(expect.objectContaining({ email: 'beto@exemplo.com' }))
  })

  it('mesmo convite: só envia se a pessoa pedir', async () => {
    trocaResposta = troca(false)
    expect(await trocarConvite('beto@exemplo.com')).toEqual({ ok: true, emailEnviado: null })
    expect(signInWithOtp).not.toHaveBeenCalled()
    expect(await trocarConvite('beto@exemplo.com', true)).toEqual({ ok: true, emailEnviado: true })
  })

  it('falha no envio aparece, e o e-mail não vai para o log', async () => {
    signInWithOtp.mockResolvedValue({ error: { code: 'over_email_send_rate_limit', message: 'beto@exemplo.com' } })
    expect(await trocarConvite('beto@exemplo.com')).toEqual({ ok: true, emailEnviado: false })
    signInWithOtp.mockRejectedValue(new Error('beto@exemplo.com'))
    expect(await trocarConvite('beto@exemplo.com')).toEqual({ ok: true, emailEnviado: false })
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain('beto')
  })

  it('recusa do banco: devolve a mensagem e não envia', async () => {
    trocaResposta = { data: { ok: false, error: 'Muitas trocas hoje. Tente de novo amanhã.' }, error: null }
    expect(await trocarConvite('beto@exemplo.com')).toEqual({ ok: false, error: 'Muitas trocas hoje. Tente de novo amanhã.' })
    expect(signInWithOtp).not.toHaveBeenCalled()
  })
})

describe('criarCasal', () => {
  it('com casal pendente, troca o convite em vez de criar outro casal', async () => {
    status = 'pending'
    await expect(criarCasal('beto@exemplo.com')).rejects.toThrow('redirect:/onboarding/aguardando')
    expect(rpc).toHaveBeenCalledTimes(1)
    expect(inseridos).toEqual([])
  })

  it('sem casal, cria, vincula e convida', async () => {
    await expect(criarCasal('beto@exemplo.com')).rejects.toThrow(/aguardando$/)
    expect(inseridos).toEqual(['casais', 'casal_membros'])
    expect(apagados).toEqual([])
  })

  it('e-mail que não saiu chega à tela de espera como falha', async () => {
    signInWithOtp.mockResolvedValue({ error: { code: 'x' } })
    await expect(criarCasal('beto@exemplo.com')).rejects.toThrow('redirect:/onboarding/aguardando?envio=falhou')
  })

  it('vínculo ou convite que falha apaga o casal recém-criado', async () => {
    erroMembro = { message: 'x' }
    expect(await criarCasal('beto@exemplo.com')).toMatchObject({ ok: false })
    expect(apagados).toEqual(['novo'])
    expect(rpc).not.toHaveBeenCalled()

    erroMembro = null
    trocaResposta = { data: null, error: { message: 'x' } }
    expect(await criarCasal('beto@exemplo.com')).toMatchObject({ ok: false })
    expect(apagados).toEqual(['novo', 'novo'])
  })

  it('casal bloqueado não cria outro', async () => {
    status = 'blocked'
    await expect(criarCasal('beto@exemplo.com')).rejects.toThrow('redirect:/bloqueado')
    expect(inseridos).toEqual([])
  })
})

describe('cancelarConvite', () => {
  it('volta à escolha, ou diz por que não deu', async () => {
    trocaResposta = { data: { ok: true }, error: null }
    await expect(cancelarConvite()).rejects.toThrow('redirect:/onboarding')
    trocaResposta = { data: { ok: false, error: 'Este convite já foi resolvido.' }, error: null }
    expect(await cancelarConvite()).toEqual({ ok: false, error: 'Este convite já foi resolvido.' })
  })
})
