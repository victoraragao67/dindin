import { formatCurrency } from '../money'
import type { Assinatura } from './assinaturas'

/** Contas recorrentes: ordem, textos e totais. Sem I/O. */

export type Divisao = '50_50' | 'so_pagador' | 'so_outro' | 'customizada'
export type Modo = 'automatico' | 'perguntar'

/** Linha de v_contas_pendentes: venceu e espera resposta */
export type ContaPendente = {
  template_id: string
  /** Primeiro dia do mês da conta */
  competencia: string
  vencimento: string
  descricao: string
  pagador_id: string
  divisao: Divisao
  split_pagador_pct: number | null
  valor_sugerido_centavos: number
}

export const chaveConta = (c: Pick<ContaPendente, 'template_id' | 'competencia'>) => `${c.template_id}|${c.competencia}`

/** A mais atrasada primeiro */
export const ordenar = (contas: ContaPendente[]): ContaPendente[] =>
  [...contas].sort((a, b) => a.vencimento.localeCompare(b.vencimento) || a.descricao.localeCompare(b.descricao, 'pt-BR'))

/** 8000 → "R$ 80"; 9250 → "R$ 92,50" */
export const reais = (centavos: number) => formatCurrency(centavos).replace(/,00$/, '')

/** "5 de janeiro" */
export const diaPorExtenso = (data: string) =>
  new Date(`${data}T12:00:00Z`).toLocaleDateString('pt-BR', { day: 'numeric', month: 'long', timeZone: 'UTC' })

export const quandoVence = (vencimento: string, hoje: string) =>
  vencimento === hoje ? 'Vence hoje' : `Venceu em ${diaPorExtenso(vencimento)}`

export function tituloPendentes(contas: ContaPendente[], hoje: string): string {
  const [c] = contas
  if (contas.length === 1) {
    const valor = reais(c.valor_sugerido_centavos)
    return c.vencimento === hoje
      ? `${c.descricao} vence hoje. Posso registrar ${valor}?`
      : `${c.descricao} venceu em ${diaPorExtenso(c.vencimento)}. Posso registrar ${valor}?`
  }
  return contas.every(x => x.vencimento === hoje)
    ? `Hoje vencem ${contas.length} contas. Posso registrar?`
    : `${contas.length} contas esperando resposta. Posso registrar?`
}

/** Mais de 50% para cima ou para baixo: pergunta antes de gravar */
export const bemDiferente = (novo: number, anterior: number) => Math.abs(novo - anterior) * 2 > anterior

/** Quantas vezes seguidas o valor mais novo se repete (da mais nova para a mais antiga) */
export function iguaisSeguidas(valores: number[]): number {
  const quebra = valores.findIndex(v => v !== valores[0])
  return quebra === -1 ? valores.length : quebra
}

/** Oferece registrar sozinho só na terceira: na quarta, a pessoa já não aceitou */
export const IGUAIS_PARA_OFERECER = 3

export type Modelo = {
  id: string
  descricao: string
  dia_do_mes: number
  valor_centavos: number
  modo: Modo
  /** Antes disto a conta não é cobrada */
  perguntar_desde: string
}
export type Excecao = { template_id: string; pulada: boolean; perguntar_em: string | null }
export type Proxima = Omit<Modelo, 'perguntar_desde'> & {
  /** "Pergunte amanhã" já respondido */
  adiadaPara: string | null
}
export type MesContas = { proximas: Proxima[]; registrado: number; aVencer: number; assinaturas?: Assinatura[] }

/** O que ainda vem neste mês. As que esperam resposta ficam fora: têm lugar próprio na tela. */
export function montarMes({ hoje, modelos, registradas, excecoes }: {
  hoje: string
  modelos: Modelo[]
  registradas: { template_id: string | null; valor_centavos: number }[]
  excecoes: Excecao[]
}): MesContas {
  const feitas = new Set(registradas.map(r => r.template_id))
  const proximas = modelos
    .flatMap((m): Proxima[] => {
      const e = excecoes.find(x => x.template_id === m.id)
      if (feitas.has(m.id) || e?.pulada) return []
      const vencimento = `${hoje.slice(0, 8)}${String(m.dia_do_mes).padStart(2, '0')}`
      const adiadaPara = e?.perguntar_em && e.perguntar_em > hoje ? e.perguntar_em : null
      if (m.modo === 'perguntar' && (vencimento < m.perguntar_desde || (vencimento <= hoje && !adiadaPara))) return []
      const { perguntar_desde: _, ...resto } = m
      return [{ ...resto, adiadaPara }]
    })
    .sort((a, b) => a.dia_do_mes - b.dia_do_mes || a.descricao.localeCompare(b.descricao, 'pt-BR'))
  return {
    proximas,
    registrado: registradas.reduce((s, r) => s + r.valor_centavos, 0),
    aVencer: proximas.reduce((s, p) => s + p.valor_centavos, 0),
  }
}
