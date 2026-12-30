import type { AgenteId } from './agentes/registro'
import type { Campo } from './cartao'
import type { TipoArquivo } from './captura/arquivo'
import type { RespostaArquivo } from './captura/receber'
import type { Escopo } from './captura/escopo'

/**
 * Áudio ou foto esperando leitura. Fica só na memória da tela: não vai para o
 * disco do aparelho, e o servidor descarta depois de ler.
 */
export type EnvioLocal = {
  /** Também é o id da captura: reenviar não cria outro gasto */
  id: string
  tipo: TipoArquivo
  arquivo: Blob
  segundos: number
  data: string
  escopo: Escopo
  /** Aba aberta quando gravou ou fotografou */
  agente: AgenteId
  /** Foto pedida em "Terminei a compra" */
  compra: boolean
  /** Cartão que perguntava algo quando a pessoa gravou, e o que faltava nele */
  respondendo: { id: string; faltam: Campo[]; corrigir?: boolean } | null
  /** O único gasto que esperava quando a pessoa falou: "certo" só vale para ele */
  alvo?: string
  /** Notinha antiga: só os preços, nunca vira gasto */
  antiga?: boolean
  enviando: boolean
  erro: string | null
  tentar: boolean
}

type FalhaEnvio = { falha: 'rede' | 'sessao' | 'outra-conta' } | { falha: 'recusado'; erro: string; tentar: boolean }

export const LADO_MAX = 2000
/** A Vercel recusa pedidos acima de 4,5 MB */
const FOTO_MAX_BYTES = 4_000_000

/** Cabe no lado máximo sem esticar foto pequena. */
export function medidas(largura: number, altura: number, max = LADO_MAX): { largura: number; altura: number } {
  const k = Math.min(1, max / Math.max(largura, altura))
  return { largura: Math.max(1, Math.round(largura * k)), altura: Math.max(1, Math.round(altura * k)) }
}

/** Reduz e converte para JPEG. Refazer a imagem também tira a localização. */
export async function reduzirFoto(foto: Blob): Promise<Blob> {
  const url = URL.createObjectURL(foto)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    const { largura, altura } = medidas(img.naturalWidth, img.naturalHeight)
    const tela = document.createElement('canvas')
    tela.width = largura
    tela.height = altura
    tela.getContext('2d')!.drawImage(img, 0, 0, largura, altura)
    for (const qualidade of [0.85, 0.7, 0.5]) {
      const b = await new Promise<Blob | null>(ok => tela.toBlob(ok, 'image/jpeg', qualidade))
      if (b && b.size <= FOTO_MAX_BYTES) return b
    }
    throw new Error('foto grande')
  } finally {
    URL.revokeObjectURL(url)
  }
}

/** Mais que o servidor pode levar, para nunca desistir de uma leitura que deu certo */
const ESPERA_MS = 65_000

export async function enviarArquivo<T = RespostaArquivo>(
  e: EnvioLocal, usuario: string,
): Promise<{ ok: T } | FalhaEnvio> {
  const corpo = new FormData()
  corpo.set('id', e.id)
  corpo.set('usuario', usuario)
  corpo.set('data', e.data)
  corpo.set('escopo', e.escopo)
  corpo.set('agente', e.agente)
  if (e.respondendo) corpo.set('respondendo', [...e.respondendo.faltam, ...(e.respondendo.corrigir ? ['corrigir'] : [])].join() || '1')
  if (e.antiga) corpo.set('antiga', '1')
  corpo.set('arquivo', e.arquivo, e.tipo)
  let res: Response
  try {
    res = await fetch(`/api/captura/${e.tipo}`, { method: 'POST', body: corpo, signal: AbortSignal.timeout?.(ESPERA_MS) })
    if (res.ok) return { ok: await res.json() }
  } catch {
    return { falha: 'rede' }
  }
  if (res.status === 401) return { falha: 'sessao' }
  if (res.status === 409) return { falha: 'outra-conta' }
  const r = await res.json().catch(() => null)
  return { falha: 'recusado', erro: r?.erro ?? 'Não consegui ler agora. Tente de novo ou digite.', tentar: r?.tentar ?? true }
}

/** 72 → "1:12" */
export const relogio = (segundos: number) => `${Math.floor(segundos / 60)}:${String(Math.floor(segundos % 60)).padStart(2, '0')}`
