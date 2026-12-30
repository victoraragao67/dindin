import type { SupabaseClient } from '@supabase/supabase-js'
import type { Escopo } from '../captura/escopo'
import { somarDias } from '../captura/texto'
import { semTabela } from '../contas/pendentes'
import type { LinhaPreco } from './variacao'

/** Lê `v_precos` com a sessão da pessoa: a RLS já deixa de fora o pessoal do outro. */

const COLUNAS = 'chave, unidade, nome, dia, loja, quantidade, preco_centavos'
/** O PostgREST devolve no máximo 1000 linhas por pedido */
const PAGINA = 1000
const MAX_PAGINAS = 6
const DIAS = 400

export type QuemPrecos = { db: SupabaseClient; casalId: string; eu: string; hoje: string }

/** Um espaço de cada vez, nunca os dois juntos. null = a 052 ainda não foi aplicada. */
export async function lerPrecos(
  { db, casalId, eu, hoje }: QuemPrecos, escopo: Escopo, item?: { chave: string; unidade: string },
): Promise<LinhaPreco[] | null> {
  const linhas: LinhaPreco[] = []
  for (let k = 0; k < MAX_PAGINAS; k++) {
    let q = db.from('v_precos').select(COLUNAS).eq('casal_id', casalId).eq('escopo', escopo).gte('dia', somarDias(hoje, -DIAS))
    if (escopo === 'pessoal') q = q.eq('dono', eu)
    if (item) q = q.eq('chave', item.chave).eq('unidade', item.unidade)
    const { data, error } = await q.order('dia', { ascending: false }).order('loja').order('chave').order('unidade')
      .range(k * PAGINA, (k + 1) * PAGINA - 1)
    if (error) {
      if (semTabela(error)) return null
      throw new Error(`banco ${error.code}`)
    }
    linhas.push(...(data as LinhaPreco[]).map(l => ({ ...l, quantidade: Number(l.quantidade) })))
    if (data.length < PAGINA) break
  }
  return linhas
}
