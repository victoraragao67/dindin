import type { Escopo } from '../captura/escopo'
import type { Cabe } from '../consultor/cabe'
import type { Fechamento } from '../consultor/fechamento'
import type { Conselho } from '../consultor/regras'
import type { Racha } from '../racha/dividir'
import type { Cesta } from '../precos/cesta'
import type { PrecoAchado } from '../precos/resumo'
import type { Divida } from '../saldo'

/** O que a IA e as regras podem escolher, e o que o código responde. Sem I/O e sem zod. */

export type Autoria = 'todos' | 'meus' | 'casal' | 'pessoal'
/** Por que não dá para responder */
export type Motivo = 'assunto' | 'periodo' | 'categoria' | 'pessoa'
  /** Investimento, empréstimo, seguro: o Juízo não avalia */
  | 'investir'
  /** O teto é por mês: só dá para saber deste */
  | 'este_mes'

/** `mes`: primeiro dia, "2026-12-01" */
export type Consulta =
  | { funcao: 'saldo_do_casal' }
  /** `comparar`: o mês da pergunta anterior, quando esta só trocou o mês */
  | { funcao: 'meu_mes'; mes: string; categoria_id: number | null; comparar?: string }
  | { funcao: 'casal_mes'; mes: string; categoria_id: number | null; comparar?: string }
  | { funcao: 'itens_mercado'; mes: string }
  | { funcao: 'ultimos'; n: number; escopo: Autoria; categoria_id: number | null }
  | { funcao: 'a_receber' }
  | { funcao: 'preco_item'; nome: string }
  | { funcao: 'cesta_mes' }
  /** Do Juízo. `escopo` é a visão: do casal, ou só desta pessoa. `valor` null = quanto ainda cabe */
  | { funcao: 'cabe'; valor: number | null; parcelas: number; categoria_id: number | null; escopo: Escopo }
  | { funcao: 'sobra'; escopo: Escopo }
  | { funcao: 'fechamento'; mes: string; escopo: Escopo }
  | { funcao: 'conselho'; escopo: Escopo }
  /** "E em novembro?", sem pergunta anterior */
  | { funcao: 'de_que'; mes: string }
  /** Como usar o DinDin: o único texto que a IA escreve */
  | { funcao: 'explicar'; texto: string }
  | { funcao: 'fora'; motivo: Motivo }

/** A pergunta que pode ser continuada: função e filtros, nunca valores */
export type Anterior = Exclude<Consulta, { funcao: 'fora' | 'explicar' | 'de_que' }>
export const continuavel = (c: Consulta): c is Anterior => !['fora', 'explicar', 'de_que'].includes(c.funcao)

export type LinhaCategoria = { nome: string; emoji: string; centavos: number }
export type LinhaGrupo = {
  grupo: string
  centavos: number
  /** Para o mês anterior; null = não houve notinha para comparar */
  diferenca: number | null
}
export type LinhaItem = { nome: string; quantidade: number; unidade: string; centavos: number }
export type GastoRecente = {
  id: string
  escopo: Escopo
  descricao: string | null
  categoria: string
  data: string
  centavos: number
  parcelas: number
  /** Só nos do casal */
  pagador: string | null
  fixa: boolean
  /** O racha deste gasto; null = não rachado. Ausente = ainda não dá para rachar */
  racha?: { id: string; total: number } | null
  /** Só nos do casal: de quem é a parte de casa se nem todos participaram */
  pagador_id?: string
  /** A captura de onde veio: é o id do gasto na conversa */
  captura_id?: string
  divisao?: '50_50' | 'so_pagador' | 'so_outro' | 'customizada'
}
export type Teto = { categoria_id: number; nome: string; mes: string; atual: number | null; sugerido: number }

export type Comparado = { mes: string; total: number }

export type RespostaPergunta =
  /** `partes`: de onde vem o valor; `credor` é o apelido de quem tem a receber */
  | { tipo: 'saldo'; divida: Divida | null; partes: { nome: string; centavos: number; credor: string }[] }
  | { tipo: 'meu'; mes: string; categoria: string | null; total: number; pessoal: number; casal: number; categorias: LinhaCategoria[]; comparado?: Comparado }
  | { tipo: 'casal'; mes: string; categoria: string | null; total: number; categorias: LinhaCategoria[]; comparado?: Comparado }
  | { tipo: 'itens'; mes: string; total: number; notinhas: number; grupos: LinhaGrupo[]; itens: LinhaItem[]; teto: Teto | null; rachada: boolean }
  | { tipo: 'ultimos'; gastos: GastoRecente[] }
  | { tipo: 'a_receber'; rachas: Racha[] }
  /** Casal e pessoal separados: um nunca é comparado com o outro */
  | { tipo: 'preco'; nome: string; achados: (PrecoAchado & { escopo: Escopo })[] }
  | { tipo: 'cesta'; cesta: Cesta | null }
  | ({ tipo: 'cabe' } & Cabe)
  /** Falta a categoria, ou o valor */
  | { tipo: 'cabe_qual'; valor: number; parcelas: number; escopo: Escopo }
  | { tipo: 'cabe_quanto' }
  | { tipo: 'sobra'; escopo: Escopo; linhas: { nome: string; teto: number; gasto: number }[] }
  | ({ tipo: 'fechamento' } & Fechamento)
  /** `mes`: a partir de quando o ajuste vale */
  | { tipo: 'conselho'; escopo: Escopo; conselho: Conselho; mes: string }
  /** `semanas`: até ter registros suficientes; null = não há o que sugerir */
  | { tipo: 'sem_conselho'; semanas: number | null; respondido?: boolean }
  | { tipo: 'de_que'; mes: string }
  | { tipo: 'explicar'; texto: string }
  | { tipo: 'fora'; motivo: Motivo }

/** Diferença por unidade para a última compra do mesmo item */
export type Variacao = {
  nome: string
  unidade: string
  centavos: number
  /** Mudou mais de 3 vezes: deve ser erro de leitura */
  conferir?: boolean
}
