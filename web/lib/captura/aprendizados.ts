import type { SupabaseClient } from '@supabase/supabase-js'
import { semTabela } from '../contas/pendentes'
import type { Aprendizado } from './aprender'

const MAXIMO = 300

/**
 * Os do casal e os só desta pessoa. `db` pode ser o service_role (Atalho), por
 * isso o filtro explícito além da RLS. null = a leitura falhou.
 */
export async function lerAprendizados(db: SupabaseClient, casalId: string, userId: string): Promise<Aprendizado[] | null> {
  const { data, error } = await db.from('aprendizados').select('termo, categoria_id, user_id')
    .eq('casal_id', casalId).or(`user_id.is.null,user_id.eq.${userId}`)
    .order('updated_at', { ascending: false }).limit(MAXIMO)
  if (error) {
    if (semTabela(error)) return []
    console.error('[aprendizados]', error.code)
    return null
  }
  return data.map(({ user_id, ...a }) => ({ ...a, pessoal: user_id !== null }))
}
