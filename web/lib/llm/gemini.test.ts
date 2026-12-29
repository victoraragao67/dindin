import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { gerarInsight, gerarJson, lerComIA } from './gemini'

// Nunca o Gemini real: gastaria o limite do dia
const rede = vi.fn()
const resposta = (texto: string, finishReason = 'STOP') =>
  new Response(JSON.stringify({ candidates: [{ finishReason, content: { parts: [{ text: 'pensando', thought: true }, { text: texto }] } }] }))
const limite = (retryDelay?: string) =>
  new Response(JSON.stringify({ error: { code: 429, details: retryDelay ? [{ '@type': 'x' }, { retryDelay }] : [] } }), { status: 429 })
const modelos = () => rede.mock.calls.map(c => String(c[0]).match(/models\/(.+):/)![1])
const LIMITES = { maxTokens: 8000, timeoutMs: 45_000 }

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.useFakeTimers()
  rede.mockReset()
  vi.stubGlobal('fetch', rede)
  vi.stubEnv('GEMINI_API_KEY', 'chave-de-teste')
  vi.stubEnv('GEMINI_MODEL', '')
})
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.unstubAllEnvs() })

describe('lerComIA', () => {
  it('chave só no cabeçalho, nunca na URL nem no corpo', async () => {
    rede.mockImplementation(async () => resposta('{"a":1}'))
    expect(await lerComIA('i', { mime: 'audio/m4a', base64: 'QUJD' }, LIMITES)).toEqual({ ok: { a: 1 } })
    await gerarInsight('p')
    for (const [url, init] of rede.mock.calls) {
      expect(String(url)).not.toContain('chave-de-teste')
      expect(init.body).not.toContain('chave-de-teste')
      expect(init.headers['x-goog-api-key']).toBe('chave-de-teste')
    }
    expect(JSON.parse(rede.mock.calls[0][1].body).contents[0].parts).toEqual([{ inlineData: { mimeType: 'audio/m4a', data: 'QUJD' } }])
  })

  it('conversa e insight usam modelos diferentes; GEMINI_MODEL troca só o da conversa', async () => {
    rede.mockImplementation(async () => resposta('{"resumo":"x"}'))
    await gerarJson('i', 'd'); await gerarInsight('p')
    vi.stubEnv('GEMINI_MODEL', 'outro')
    await gerarJson('i', 'd'); await gerarInsight('p')
    expect(modelos()).toEqual(['gemini-3.5-flash-lite', 'gemini-2.5-flash-lite', 'outro', 'gemini-2.5-flash-lite'])
  })

  it.each([429, 500, 502, 503, 504])('%i → tenta a reserva uma vez, e nunca o modelo dos insights', async status => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    rede.mockResolvedValueOnce(new Response('{}', { status })).mockResolvedValueOnce(resposta('{"a":1}'))
    expect(await lerComIA('i', 'd', LIMITES)).toEqual({ ok: { a: 1 } })
    expect(modelos()).toEqual(['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'])
  })

  it.each([400, 403, 404])('%i não é queda: não gasta a reserva', async status => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    rede.mockImplementation(async () => new Response('{}', { status }))
    expect(await lerComIA('i', 'd', LIMITES)).toMatchObject({ falha: 'indisponivel' })
    expect(rede).toHaveBeenCalledTimes(1)
  })

  it('os dois fora do ar, ou queda seguida de limite: indisponível, sem insistir', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    for (const segunda of [new Response('', { status: 503 }), limite('1s')]) {
      rede.mockReset().mockResolvedValueOnce(new Response('', { status: 503 })).mockResolvedValueOnce(segunda)
      expect(await lerComIA('i', 'd', LIMITES)).toMatchObject({ falha: 'indisponivel' })
      expect(rede).toHaveBeenCalledTimes(2)
    }
  })

  it('a queda demorou demais: a reserva não passa do tempo total', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    rede.mockImplementation(() => new Promise(ok => setTimeout(() => ok(new Response('', { status: 504 })), 44_500)))
    const p = lerComIA('i', 'd', LIMITES)
    await vi.advanceTimersByTimeAsync(44_600)
    expect(await p).toMatchObject({ falha: 'indisponivel' })
    expect(rede).toHaveBeenCalledTimes(1)
  })

  it('os dois no limite → espera o tempo indicado e tenta só mais uma vez', async () => {
    rede.mockResolvedValueOnce(limite('5s')).mockResolvedValueOnce(limite()).mockResolvedValueOnce(limite('5s'))
    const p = lerComIA('i', 'd', LIMITES)
    await vi.advanceTimersByTimeAsync(4900)
    expect(rede).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(200)
    expect(await p).toMatchObject({ falha: 'limite' })
    expect(rede).toHaveBeenCalledTimes(3)
  })

  it.each(['3600s', undefined])('não espera se não couber no tempo: %s', async espera => {
    rede.mockImplementation(async () => limite(espera))
    expect(await lerComIA('i', 'd', LIMITES)).toEqual({ falha: 'limite' })
    expect(rede).toHaveBeenCalledTimes(2)
  })

  it('a primeira tentativa trava: a reserva ainda responde', async () => {
    const demorou = Object.assign(new Error('x'), { name: 'TimeoutError' })
    const prazo = vi.spyOn(AbortSignal, 'timeout')
    rede.mockRejectedValueOnce(demorou).mockResolvedValueOnce(resposta('{"a":1}'))
    expect(await lerComIA('i', 'd', { maxTokens: 1500, timeoutMs: 12_000, primeiraMs: 7000 })).toEqual({ ok: { a: 1 } })
    expect(prazo.mock.calls.map(c => c[0])).toEqual([7000, 12_000])
    expect(modelos()).toEqual(['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'])
  })

  it('no log vai só o motivo, nunca o texto', async () => {
    const log = vi.mocked(console.error)
    const motivos: [unknown, () => void][] = [
      ['limite', () => rede.mockImplementation(async () => limite())],
      ['tempo', () => rede.mockRejectedValue(Object.assign(new Error('SEGREDO'), { name: 'TimeoutError' }))],
      ['rede', () => rede.mockRejectedValue(new TypeError('SEGREDO'))],
      ['formato', () => rede.mockImplementation(async () => resposta('SEGREDO'))],
      [400, () => rede.mockImplementation(async () => new Response('SEGREDO', { status: 400 }))],
    ]
    for (const [motivo, preparar] of motivos) {
      rede.mockReset(); log.mockClear(); preparar()
      await gerarJson('i', 'SEGREDO')
      expect(log.mock.calls[0]).toEqual(['[ia]', 'gemini-3.5-flash-lite', motivo])
      expect(JSON.stringify(log.mock.calls)).not.toContain('SEGREDO')
    }
  })

  it('resposta cortada é erro, mesmo que o JSON pareça inteiro', async () => {
    rede.mockResolvedValue(resposta('{"itens":[]}', 'MAX_TOKENS'))
    expect(await lerComIA('i', 'd', LIMITES)).toEqual({ falha: 'cortada' })
  })

  it('erro, JSON inválido, sem rede ou sem chave: indisponível, sem lançar', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    rede.mockResolvedValueOnce(new Response('', { status: 400 })).mockResolvedValueOnce(resposta('{"a":')).mockRejectedValueOnce(new Error('rede'))
    for (let i = 0; i < 3; i++) expect(await lerComIA('i', 'd', LIMITES)).toMatchObject({ falha: 'indisponivel' })
    vi.stubEnv('GEMINI_API_KEY', '')
    expect(await lerComIA('i', 'd', LIMITES)).toEqual({ falha: 'indisponivel' })
    expect(rede).toHaveBeenCalledTimes(3)
  })
})
