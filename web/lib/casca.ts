import type { CategoriaCaptura } from './captura/texto'
import type { Aprendizado } from './captura/aprender'
import type { Escopo } from './captura/escopo'
import type { Interpretacao, Pessoa } from './captura/regra'
import type { ContaPendente } from './contas/agrupar'
import type { ItemNota } from './notinha'
import type { Racha } from './racha/dividir'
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
  /** Categorias dos gastos recentes do casal, da mais usada para a menos. Ausente em versão anterior */
  usadas?: number[]
  pendentes: Pendente[]
  saldo: Divida | null
  /** Esperando resposta. Ausente no que foi guardado por versão anterior do app */
  contas?: ContaPendente[]
  /** Categorias corrigidas: as do casal e as só desta pessoa */
  aprendizados?: Aprendizado[]
  /** Amigos para cobrar hoje. null ou ausente = ainda não dá para rachar */
  aReceber?: Racha[] | null
  /** Quando o servidor respondeu (ISO) */
  em: string
}

export type RespostaCasca = { destino: string; dados?: never } | { dados: DadosCasca; destino?: never }

export const CHAVE_TEMA = 'dindin_tema'
/** Última escolha entre Do casal e Só meu neste aparelho */
/** De quem é a conversa guardada neste aparelho: reserva o lugar do botão na abertura */
export const CHAVE_CONVERSA = 'dindin_conversa'
export const CHAVE_ESCOPO = 'dindin_escopo'
/** Dia a partir do qual perguntar de novo das assinaturas */
export const CHAVE_ASSINATURAS = 'dindin_assinaturas'
/** Chave PIX para a mensagem de cobrança: só neste aparelho, nunca no servidor */
export const CHAVE_PIX = 'dindin_pix'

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
