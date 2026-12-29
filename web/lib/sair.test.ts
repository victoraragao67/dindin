import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const signOut = vi.fn()
const contarNaoEnviados = vi.fn()
const apagarTudo = vi.fn()
vi.mock('./supabase/client', () => ({ createClient: () => ({ auth: { signOut } }) }))
vi.mock('./fila-local', () => ({
  contarNaoEnviados: () => contarNaoEnviados(),
  apagarTudo: () => apagarTudo(),
}))

import { sair } from './sair'

const replace = vi.fn()
const confirmar = vi.fn()
let potes: Map<string, string>

/** document.cookie de verdade: ler lista tudo, gravar mexe em um só. */
const documento = {
  get cookie() { return Array.from(potes, ([n, v]) => `${n}=${v}`).join('; ') },
  set cookie(linha: string) {
    const [par, ...attrs] = linha.split('; ')
    const [nome, ...valor] = par.split('=')
    // O navegador só apaga se o caminho for o mesmo com que foi gravado
    if (attrs.includes('Max-Age=0') && attrs.includes('Path=/')) potes.delete(nome)
    else potes.set(nome, valor.join('='))
  },
}

beforeEach(() => {
  potes = new Map([['sb-x-auth-token.0', 'base64-a=='], ['sb-x-auth-token.1', 'b'], ['outro', '1']])
  signOut.mockReset().mockResolvedValue({ error: null })
  contarNaoEnviados.mockReset().mockResolvedValue(0)
  apagarTudo.mockReset().mockResolvedValue(undefined)
  replace.mockReset()
  confirmar.mockReset()
  vi.stubGlobal('document', documento)
  vi.stubGlobal('window', { location: { replace }, confirm: confirmar })
  vi.stubGlobal('localStorage', { removeItem: vi.fn() })
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

const saiuLimpo = () => {
  expect(Array.from(potes.keys())).toEqual(['outro'])
  expect(apagarTudo).toHaveBeenCalledTimes(1)
  expect(replace).toHaveBeenCalledWith('/login')
}

describe('sair', () => {
  it('sem rede, signOut devolve erro sem lançar: apaga os cookies assim mesmo', async () => {
    signOut.mockResolvedValue({ error: { name: 'AuthRetryableFetchError', status: 0 } })
    expect(await sair()).toBe(true)
    saiuLimpo()
  })

  it('signOut que lança também não segura os cookies', async () => {
    signOut.mockRejectedValue(new Error('rede'))
    await sair()
    saiuLimpo()
  })

  it('signOut que não responde: sai depois de 5 s', async () => {
    vi.useFakeTimers()
    signOut.mockReturnValue(new Promise(() => {}))
    const fim = sair()
    await vi.advanceTimersByTimeAsync(5000)
    await fim
    saiuLimpo()
  })

  it('falha ao limpar o banco local não mantém a sessão', async () => {
    apagarTudo.mockRejectedValue(new Error('idb'))
    vi.spyOn(console, 'error').mockImplementationOnce(() => {})
    await sair()
    saiuLimpo()
  })

  it('desistir para não perder gastos mantém tudo', async () => {
    contarNaoEnviados.mockResolvedValue(2)
    confirmar.mockReturnValue(false)
    expect(await sair()).toBe(false)
    expect(potes.size).toBe(3)
    expect(signOut).not.toHaveBeenCalled()
  })
})
