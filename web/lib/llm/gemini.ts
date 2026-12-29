const BASE = 'https://generativelanguage.googleapis.com/v1beta/models'

/** Insights e lembrete. O limite grátis é por modelo: a conversa não pode gastar o deles. */
const MODELO_INSIGHT = 'gemini-2.5-flash-lite'
/** Texto, áudio e foto da conversa. O raciocínio dele já vem no mínimo. */
const modeloDaConversa = () => process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite'
/** Cota separada. Nunca o dos insights, que só tem 20 chamadas por dia. */
const MODELO_RESERVA = 'gemini-3.1-flash-lite'
/** Falha do lado do Google: outro modelo pode responder */
const FORA_DO_AR = [500, 502, 503, 504]

/** A chave vai no cabeçalho: URL aparece em log e em mensagem de erro. */
function pedir(modelo: string, key: string, corpo: unknown, timeoutMs: number): Promise<Response> {
  return fetch(`${BASE}/${modelo}:generateContent`, {
    method:  'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
    signal:  AbortSignal.timeout(timeoutMs),
    body:    JSON.stringify(corpo),
  })
}

export async function gerarInsight(prompt: string): Promise<{ resumo: string } | null> {
  const key = process.env.GEMINI_API_KEY
  if (!key) return null

  try {
    const res = await pedir(MODELO_INSIGHT, key, {
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: {
        temperature:      0.7,
        maxOutputTokens:  200,
        responseMimeType: 'application/json',
      },
    }, 5000)
    if (!res.ok) return null
    const data = await res.json()
    const txt  = data?.candidates?.[0]?.content?.parts?.[0]?.text
    if (!txt) return null
    const parsed = JSON.parse(txt)
    if (typeof parsed.resumo !== 'string') return null
    return { resumo: parsed.resumo.slice(0, 280) }
  } catch {
    return null
  }
}

/* ── Conversa ───────────────────────────────────────────────── */

export type Arquivo = { mime: string; base64: string }
export type LeituraIA =
  | { ok: unknown }
  /** limite = 429; cortada = a resposta não coube, e lista parcial não serve */
  | { falha: 'limite' | 'cortada' | 'indisponivel' }

type Limites = { maxTokens: number; timeoutMs: number }

/** "17s" em error.details[].retryDelay */
function esperaIndicada(erro: unknown): number | null {
  const detalhes = (erro as { error?: { details?: { retryDelay?: unknown }[] } } | null)?.error?.details
  const s = Array.isArray(detalhes) ? detalhes.map(d => d?.retryDelay).find(r => typeof r === 'string') : null
  const n = parseFloat(String(s))
  return Number.isFinite(n) ? n * 1000 : null
}

/**
 * Lê texto, áudio ou foto e devolve JSON. Instrução e dado vão separados, e
 * quem chama valida o retorno (Zod). `timeoutMs` vale para o total, com as
 * novas tentativas. Nunca lança.
 */
export async function lerComIA(
  instrucao: string,
  dado: string | Arquivo,
  { maxTokens, timeoutMs }: Limites,
): Promise<LeituraIA> {
  const key = process.env.GEMINI_API_KEY
  if (!key) return { falha: 'indisponivel' }

  const ate = Date.now() + timeoutMs
  const corpo = {
    systemInstruction: { parts: [{ text: instrucao }] },
    contents: [{
      role: 'user',
      parts: [typeof dado === 'string' ? { text: dado } : { inlineData: { mimeType: dado.mime, data: dado.base64 } }],
    }],
    generationConfig: { temperature: 0, maxOutputTokens: maxTokens, responseMimeType: 'application/json' },
  }

  const tentar = async (modelo: string): Promise<LeituraIA & { espera?: number | null; foraDoAr?: boolean }> => {
    const resta = ate - Date.now()
    if (resta < 1000) return { falha: 'indisponivel' }
    try {
      const res = await pedir(modelo, key, corpo, resta)
      if (res.status === 429) return { falha: 'limite', espera: esperaIndicada(await res.json().catch(() => null)) }
      if (!res.ok) {
        // Só o código: a resposta pode repetir o que foi enviado
        console.error('[gemini]', modelo, res.status)
        return { falha: 'indisponivel', foraDoAr: FORA_DO_AR.includes(res.status) }
      }
      const c = (await res.json())?.candidates?.[0]
      if (c?.finishReason === 'MAX_TOKENS') return { falha: 'cortada' }
      const partes = (c?.content?.parts ?? []) as { text?: string; thought?: boolean }[]
      const txt = partes.filter(p => !p.thought).map(p => p.text ?? '').join('')
      return txt ? { ok: JSON.parse(txt) } : { falha: 'indisponivel' }
    } catch {
      return { falha: 'indisponivel' }
    }
  }
  const noLimite = (r: LeituraIA) => 'falha' in r && r.falha === 'limite'

  const primeira = await tentar(modeloDaConversa())
  const semResposta = 'falha' in primeira && primeira.foraDoAr
  if (!noLimite(primeira) && !semResposta) return primeira
  const reserva = await tentar(MODELO_RESERVA)
  if (!noLimite(reserva)) return reserva
  // O principal caiu, não chegou ao limite: não é hora de dizer "limite de hoje"
  if (semResposta) return { falha: 'indisponivel' }

  // Limite por minuto: espera o que o Google pediu, se ainda couber no tempo
  const espera = primeira.espera
  if (espera == null || Date.now() + espera > ate - 3000) return { falha: 'limite' }
  await new Promise(r => setTimeout(r, espera))
  return tentar(modeloDaConversa())
}

/** Só texto; null em qualquer falha (quem chama tem as regras como plano B). */
export async function gerarJson(
  instrucao: string,
  dado: string,
  { maxTokens = 200, timeoutMs = 5000 }: Partial<Limites> = {},
): Promise<unknown | null> {
  const r = await lerComIA(instrucao, dado, { maxTokens, timeoutMs })
  return 'ok' in r ? r.ok : null
}
