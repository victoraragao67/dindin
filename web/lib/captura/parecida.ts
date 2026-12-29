import type { createClient } from '../supabase/server'
import { semTabela } from '../contas/pendentes'
import { formatDate } from '../date'
import { formatCurrency } from '../money'
import { somarDias } from './texto'

/** Compra igual já anotada no casal: quem, quanto e onde. */
export type Parecida = {
  /** null = registrada pelo formulário, que não guarda quem anotou */
  autor: string | null
  eu: boolean
  valor_centavos: number
  categoria: string | null
  data_compra: string
  /** Anotação que pode receber os itens desta notinha */
  alvo: string | null
}

export type Candidata = {
  categoria_id: number | null
  data_compra: string
  criada_em: string
  /** Já virou gasto; false = espera confirmação do outro */
  registrada: boolean
  autor_id: string | null
  captura: { id: string; temItens: boolean } | null
}

/** Mesma categoria com até 1 dia de diferença, ou o mesmo dia em outra categoria. */
export function escolherParecida(
  g: { categoria_id: number; data_compra: string }, candidatas: Candidata[],
): Candidata | null {
  const peso = (c: Candidata) => (c.categoria_id === g.categoria_id ? 4 : 0) + (c.data_compra === g.data_compra ? 2 : 0) + (c.registrada ? 1 : 0)
  return candidatas
    .filter(c => c.categoria_id === g.categoria_id || c.data_compra === g.data_compra)
    .sort((a, b) => peso(b) - peso(a) || b.criada_em.localeCompare(a.criada_em))[0] ?? null
}

const DIAS = 3
type Itens = { id: string }[]

/**
 * Só o que é do casal, com a sessão da pessoa. Nunca lê gastos_pessoais nem
 * captura pessoal: a pergunta não pode revelar que existe um gasto pessoal.
 */
export async function buscarParecida(
  db: ReturnType<typeof createClient>,
  q: { casalId: string; eu: string; capturaId: string; valor_centavos: number; categoria_id: number; data_compra: string; notinha: boolean },
): Promise<Parecida | null> {
  const desde = new Date(Date.now() - DIAS * 86_400_000).toISOString()
  const [de, ate] = [somarDias(q.data_compra, -1), somarDias(q.data_compra, 1)]
  const [gastos, capturas, pessoas, categorias, rachados] = await Promise.all([
    db.from('expenses').select('id, categoria_id, data_compra, created_at, capturas(id, criado_por, captura_itens(id))')
      .eq('casal_id', q.casalId).eq('origem', 'pwa').eq('cancelado', false).eq('valor_total_centavos', q.valor_centavos)
      .gte('data_compra', de).lte('data_compra', ate).gte('created_at', desde),
    db.from('capturas').select('id, criado_por, categoria_id, data_compra, created_at, captura_itens(id)')
      .eq('casal_id', q.casalId).eq('escopo', 'casal').eq('status', 'pendente').eq('valor_centavos', q.valor_centavos)
      .neq('criado_por', q.eu).neq('id', q.capturaId)
      .gte('data_compra', de).lte('data_compra', ate).gte('created_at', desde),
    db.from('users').select('id, apelido'),
    db.from('categories').select('id, nome').eq('casal_id', q.casalId),
    // O gasto rachado guarda só a parte de casa: o que se compara é a compra inteira
    db.from('rachas').select('valor_total_centavos, expense_id, expenses!inner(id, categoria_id, data_compra, created_at, cancelado, capturas(id, criado_por, captura_itens(id)))')
      .eq('casal_id', q.casalId).eq('escopo', 'casal').gte('created_at', desde),
  ])
  const falha = [gastos, capturas, pessoas, categorias, rachados].find(r => r.error && !(r === rachados && semTabela(r.error)))?.error
  if (falha) {
    // Perguntar é um cuidado a mais: se a busca falhar, o gasto não se perde por isso
    console.error('[parecida]', falha.code)
    return null
  }

  type Linha = { id: string; criado_por: string; captura_itens: Itens }
  const captura = (c: Linha | undefined) => (c ? { id: c.id, temItens: c.captura_itens.length > 0 } : null)
  type Gasto = { id: string; categoria_id: number; data_compra: string; created_at: string; capturas: unknown }
  const rachas = (rachados.data ?? []) as unknown as { valor_total_centavos: number; expense_id: string; expenses: Gasto & { cancelado: boolean } }[]
  const inteiros = rachas
    .filter(r => r.valor_total_centavos === q.valor_centavos && !r.expenses.cancelado && r.expenses.created_at >= desde
      && r.expenses.data_compra >= de && r.expenses.data_compra <= ate)
    .map(r => r.expenses)
  const daCompra = ((gastos.data ?? []) as Gasto[]).filter(g => !rachas.some(r => r.expense_id === g.id))
  const achada = escolherParecida(q, [
    ...[...daCompra, ...inteiros].map((g): Candidata => {
      const c = ([] as Linha[]).concat((g.capturas ?? []) as Linha[])[0]
      return { categoria_id: g.categoria_id, data_compra: g.data_compra, criada_em: g.created_at, registrada: true, autor_id: c?.criado_por ?? null, captura: captura(c) }
    }),
    ...(capturas.data ?? []).map((c): Candidata => ({
      categoria_id: c.categoria_id, data_compra: c.data_compra, criada_em: c.created_at, registrada: false, autor_id: c.criado_por, captura: captura(c as Linha),
    })),
  ])
  if (!achada) return null
  return {
    autor: pessoas.data?.find(p => p.id === achada.autor_id)?.apelido ?? null,
    eu: achada.autor_id === q.eu,
    valor_centavos: q.valor_centavos,
    categoria: categorias.data?.find(c => c.id === achada.categoria_id)?.nome ?? null,
    data_compra: achada.data_compra,
    alvo: q.notinha && achada.registrada && achada.captura && !achada.captura.temItens ? achada.captura.id : null,
  }
}

/** "Bia já anotou R$ 80 em Mercado hoje. É a mesma compra?" */
export function textoParecida(p: Parecida): string {
  const quem = p.eu ? 'Você já anotou' : p.autor ? `${p.autor} já anotou` : 'Já está registrado:'
  const dia = formatDate(new Date(`${p.data_compra}T12:00:00-03:00`))
  return `${quem} ${formatCurrency(p.valor_centavos)}${p.categoria ? ` em ${p.categoria}` : ''}${/\d/.test(dia) ? `, dia ${dia}` : ` ${dia}`}. É a mesma compra?`
}
