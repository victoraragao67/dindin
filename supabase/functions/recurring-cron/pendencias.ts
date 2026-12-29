/**
 * Quais contas esperam resposta, e quando lembrar. Sem I/O.
 * As regras de `pendencias` são as de v_contas_pendentes (054): mudar juntas.
 */

export type Conta = {
  id: string
  casal_id: string
  pagador_id: string
  descricao: string
  valor_centavos: number
  dia_do_mes: number
  perguntar_desde: string
}
export type Gasto = { recurring_template_id: string; data_compra: string }
export type Excecao = {
  template_id: string
  competencia: string
  pulada: boolean
  perguntar_em: string | null
  lembretes: number
  updated_at: string
}
export type Pendencia = {
  conta: Conta
  competencia: string
  vencimento: string
  lembretes: number
  perguntarEm: string | null
  /** Dia BRT da última resposta ou lembrete */
  mexidaEm: string | null
}

/** "2027-01-15" → "2026-12-01" */
export function mesAnterior(hoje: string): string {
  const [ano, mes] = hoje.split('-').map(Number)
  return new Date(Date.UTC(ano, mes - 2, 1)).toISOString().slice(0, 10)
}

/** BRT é UTC-3 o ano todo */
const diaBRT = (iso: string) => new Date(Date.parse(iso) - 3 * 3_600_000).toISOString().slice(0, 10)
const diasEntre = (de: string, ate: string) => Math.round((Date.parse(ate) - Date.parse(de)) / 86_400_000)

/** `gastos` sem os cancelados. */
export function pendencias(contas: Conta[], gastos: Gasto[], excecoes: Excecao[], hoje: string): Pendencia[] {
  const meses = [mesAnterior(hoje), `${hoje.slice(0, 7)}-01`]
  return meses.flatMap(competencia => contas.flatMap((conta): Pendencia[] => {
    const vencimento = `${competencia.slice(0, 8)}${String(conta.dia_do_mes).padStart(2, '0')}`
    const e = excecoes.find(x => x.template_id === conta.id && x.competencia === competencia)
    if (vencimento < conta.perguntar_desde || vencimento > hoje) return []
    if (e?.pulada || (e?.perguntar_em && e.perguntar_em > hoje)) return []
    if (gastos.some(g => g.recurring_template_id === conta.id && g.data_compra.slice(0, 7) === competencia.slice(0, 7))) return []
    return [{
      conta, competencia, vencimento,
      lembretes: e?.lembretes ?? 0,
      perguntarEm: e?.perguntar_em ?? null,
      mexidaEm: e ? diaBRT(e.updated_at) : null,
    }]
  }))
}

/** No vencimento, 1 e 3 dias depois, e para. "Pergunte amanhã" sempre volta no dia pedido. */
export function deveAvisar(p: Pendencia, hoje: string): boolean {
  if (p.mexidaEm === hoje) return false
  if (p.perguntarEm === hoje || p.lembretes === 0) return true
  const passou = p.mexidaEm ? diasEntre(p.mexidaEm, hoje) : 0
  return p.lembretes === 1 ? passou >= 1 : p.lembretes === 2 && passou >= 2
}

const reais = (centavos: number) =>
  `R$ ${(centavos / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).replace(/,00$/, '')}`

export function avisoDe(lista: Pendencia[], hoje: string): string {
  const deHoje = lista.every(p => p.vencimento === hoje)
  if (lista.length > 1) return deHoje ? `Hoje vencem ${lista.length} contas. Posso registrar?` : `${lista.length} contas esperando resposta. Posso registrar?`
  const { conta, vencimento } = lista[0]
  return deHoje
    ? `Hoje vence: ${conta.descricao}, ${reais(conta.valor_centavos)}. Posso registrar?`
    : `${conta.descricao} venceu em ${vencimento.slice(8)}/${vencimento.slice(5, 7)}, ${reais(conta.valor_centavos)}. Posso registrar?`
}
