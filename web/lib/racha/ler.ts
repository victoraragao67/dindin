import { semTabela } from '../contas/pendentes'
import type { createClient } from '../supabase/server'
import type { PessoaRacha, Racha } from './dividir'

/** Leituras do racha, sempre com a sessão da pessoa (RLS): o "Só meu" do outro nunca chega aqui. */

type Db = ReturnType<typeof createClient>
type Data = { data_compra: string }
const um = <T>(v: T | T[] | null): T | null => (Array.isArray(v) ? v[0] ?? null : v)

const COLUNAS = 'id, titulo, escopo, dono_id, valor_total_centavos, cobrar_em, expenses(data_compra), gastos_pessoais(data_compra), racha_pessoas(id, nome, valor_centavos, status)'

type Linha = {
  id: string; titulo: string; escopo: 'casal' | 'pessoal'; dono_id: string; valor_total_centavos: number; cobrar_em: string | null
  expenses: Data | Data[] | null; gastos_pessoais: Data | Data[] | null; racha_pessoas: PessoaRacha[]
}

const montar = (l: Linha): Racha => ({
  id: l.id, titulo: l.titulo, escopo: l.escopo, dono_id: l.dono_id, total: l.valor_total_centavos, cobrar_em: l.cobrar_em,
  data_compra: (um(l.expenses) ?? um(l.gastos_pessoais))?.data_compra ?? '',
  // O banco não guarda ordem: "Amigo 2" antes de "Amigo 10"
  pessoas: [...l.racha_pessoas].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR', { numeric: true })),
})

/** Lança com o código do banco. null = não existe, ou não é desta pessoa */
export async function lerRachaDoBanco(db: Db, id: string): Promise<Racha | null> {
  const { data, error } = await db.from('rachas').select(COLUNAS).eq('id', id).maybeSingle()
  if (error) throw new Error(`banco ${error.code}`)
  return data && montar(data as unknown as Linha)
}

/**
 * O que os amigos ainda devem a `dono`, do mais antigo ao mais novo.
 * `ate`: só o que já chegou o dia de cobrar.
 * null = a 056 ainda não foi aplicada. Lança se o banco falhar.
 */
export async function lerAReceber(db: Db, q: { casalId: string; dono: string; ate?: string }): Promise<Racha[] | null> {
  let v = db.from('v_a_receber').select('racha_id').eq('casal_id', q.casalId).eq('dono_id', q.dono)
  if (q.ate) v = v.lte('cobrar_em', q.ate)
  const { data, error } = await v
  if (error) {
    if (semTabela(error)) return null
    throw new Error(`banco ${error.code}`)
  }
  if (data.length === 0) return []
  const r = await db.from('rachas').select(COLUNAS).in('id', data.map(l => l.racha_id)).eq('casal_id', q.casalId).eq('dono_id', q.dono)
  if (r.error) throw new Error(`banco ${r.error.code}`)
  return (r.data as unknown as Linha[]).map(montar).sort((a, b) => a.data_compra.localeCompare(b.data_compra))
}
