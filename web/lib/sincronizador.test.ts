import { describe, expect, it, vi } from 'vitest'
import { criarSincronizador } from './sincronizador'

function montar(extra: Partial<Parameters<typeof criarSincronizador>[0]> = {}) {
  const passos: string[] = []
  const p = {
    temDados: () => true,
    buscar: vi.fn(async () => { passos.push('buscar'); return true }),
    subir: vi.fn(async () => { passos.push('subir'); return false }),
    aoFim: vi.fn(async () => {}),
    ...extra,
  }
  return { ...p, passos, sincronizar: criarSincronizador(p) }
}

/** Promessa que o teste resolve quando quiser. */
function porta() {
  let abrir!: () => void
  const espera = new Promise<void>(ok => { abrir = ok })
  return { abrir, espera }
}

describe('criarSincronizador', () => {
  it('sem confirmação, não busca os dados à toa', async () => {
    const s = montar()
    await s.sincronizar(false)
    expect(s.passos).toEqual(['subir'])
  })

  it('gasto confirmado: busca o saldo de novo, uma vez', async () => {
    const subir = vi.fn().mockResolvedValueOnce(true).mockResolvedValue(false)
    const s = montar({ subir })
    await s.sincronizar(false)
    expect(s.buscar).toHaveBeenCalledTimes(1)
    expect(s.aoFim).toHaveBeenCalledWith(false)
  })

  it('comDados pedido durante a subida não se perde', async () => {
    const p = porta()
    const subir = vi.fn(async () => false).mockImplementationOnce(async () => { await p.espera; return false })
    const s = montar({ subir })
    const fim = s.sincronizar(false)
    void s.sincronizar(true)
    void s.sincronizar(false)
    expect(s.buscar).not.toHaveBeenCalled()
    p.abrir()
    await fim
    expect(s.buscar).toHaveBeenCalledTimes(1)
  })

  it('comDados pedido durante uma busca gera outra busca', async () => {
    const p = porta()
    const buscar = vi.fn(async () => true).mockImplementationOnce(async () => { await p.espera; return true })
    const s = montar({ buscar })
    const fim = s.sincronizar(true)
    void s.sincronizar(true)
    p.abrir()
    await fim
    expect(buscar).toHaveBeenCalledTimes(2)
  })

  it('busca que falhou depois de confirmar fica pendente para a próxima', async () => {
    const buscar = vi.fn().mockResolvedValueOnce(false).mockResolvedValue(true)
    const subir = vi.fn().mockResolvedValueOnce(true).mockResolvedValue(false)
    const s = montar({ buscar, subir })
    await s.sincronizar(false)
    expect(s.aoFim).toHaveBeenLastCalledWith(true)
    await s.sincronizar(false)
    expect(buscar).toHaveBeenCalledTimes(2)
    expect(s.aoFim).toHaveBeenLastCalledWith(false)
  })

  it('pedido feito enquanto termina também roda', async () => {
    const p = porta()
    const aoFim = vi.fn(async () => {}).mockImplementationOnce(() => p.espera)
    const s = montar({ aoFim })
    const fim = s.sincronizar(false)
    await vi.waitFor(() => expect(aoFim).toHaveBeenCalled())
    void s.sincronizar(true)
    p.abrir()
    await fim
    expect(s.buscar).toHaveBeenCalledTimes(1)
  })

  it('um erro não trava as próximas', async () => {
    const subir = vi.fn(async () => false).mockRejectedValueOnce(new Error('x'))
    const s = montar({ subir })
    await expect(s.sincronizar(false)).rejects.toThrow('x')
    await s.sincronizar(false)
    expect(subir).toHaveBeenCalledTimes(2)
  })
})
