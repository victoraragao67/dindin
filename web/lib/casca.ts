import type { CategoriaCaptura } from './captura/texto'
import type { Aprendizado } from './captura/aprender'
import type { Escopo } from './captura/escopo'
import type { Interpretacao, Pessoa } from './captura/regra'
import type { ContaPendente } from './contas/agrupar'
import type { ItemNota } from './notinha'
import type { Divida } from './saldo'

export type TipoCaptura = 'texto' | 'audio' | 'foto'

/** Captura no servidor ainda sem confirmar. A pessoal só chega para quem criou. */
export type Pendente = {
  id: string
  texto: string
  escopo: Escopo
  /** Id de quem anotou */
  autor: string
  /** Quando foi anotada (ISO) */
  em: string
  sugestao: Interpretacao
  /** Ausentes no que foi guardado por versão anterior do app */
  tipo?: TipoCaptura
  loja?: string | null
  itens?: ItemNota[]
}

/** O que a tela inicial guarda no aparelho para abrir sem esperar a rede. */
export type DadosCasca = {
  eu: Pessoa
  parceiro: Pessoa | null
  /** O outro cuida do app e alcança o banco de dados (true também na dúvida) */
  parceiroAdmin: boolean
  tema: 'light' | 'dark'
  categorias: (CategoriaCaptura & { emoji: string; ordem: number })[]
  pendentes: Pendente[]
  saldo: Divida | null
  /** Esperando resposta. Ausente no que foi guardado por versão anterior do app */
  contas?: ContaPendente[]
  /** Categorias corrigidas: as do casal e as só desta pessoa */
  aprendizados?: Aprendizado[]
  /** Quando o servidor respondeu (ISO) */
  em: string
}

export type RespostaCasca = { destino: string; dados?: never } | { dados: DadosCasca; destino?: never }

export const CHAVE_TEMA = 'dindin_tema'
/** Última escolha entre Do casal e Só meu neste aparelho */
export const CHAVE_ESCOPO = 'dindin_escopo'
/** Dia a partir do qual perguntar de novo das assinaturas */
export const CHAVE_ASSINATURAS = 'dindin_assinaturas'

/** "agora", "há 5 min", "há 2 h", "há 3 dias" */
export function tempoDesde(iso: string, agora: number): string {
  const min = Math.floor((agora - Date.parse(iso)) / 60_000)
  if (!(min >= 1)) return 'agora'
  if (min < 60) return `há ${min} min`
  const h = Math.floor(min / 60)
  if (h < 24) return `há ${h} h`
  const d = Math.floor(h / 24)
  return `há ${d} dia${d > 1 ? 's' : ''}`
}

/* ── Tempo de abertura ──────────────────────────────────────── */

export const ABERTURA_ALERTA_MS = 1500
const CHAVE_ABERTURA = 'dindin_abertura'

export type DiaAbertura = { dia: string; ms: number[] }

export function mediana(ns: number[]): number {
  const o = [...ns].sort((a, b) => a - b)
  const m = Math.floor(o.length / 2)
  return Math.round(o.length % 2 ? o[m] : (o[m - 1] + o[m]) / 2)
}

/** Soma a abertura ao dia. Ao virar o dia, devolve o anterior fechado. */
export function somarAbertura(
  atual: DiaAbertura | null,
  dia: string,
  ms: number,
): { atual: DiaAbertura; fechado: { dia: string; mediana: number; n: number } | null } {
  if (atual?.dia === dia) return { atual: { dia, ms: [...atual.ms, ms].slice(-200) }, fechado: null }
  return {
    atual: { dia, ms: [ms] },
    fechado: atual?.ms.length ? { dia: atual.dia, mediana: mediana(atual.ms), n: atual.ms.length } : null,
  }
}

/** Do início da navegação até o campo aceitar texto. Sem dado pessoal. */
export function registrarAbertura(dia: string) {
  try {
    const ms = Math.round(performance.now())
    const { atual, fechado } = somarAbertura(JSON.parse(localStorage.getItem(CHAVE_ABERTURA) ?? 'null'), dia, ms)
    localStorage.setItem(CHAVE_ABERTURA, JSON.stringify(atual))
    if (fechado) {
      fetch('/api/abertura', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(fechado),
      }).catch(() => {})
    }
  } catch {
    // medir nunca pode atrapalhar a abertura
  }
}
