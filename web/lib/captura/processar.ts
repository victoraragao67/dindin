import type { SupabaseClient } from '@supabase/supabase-js'
import { todayBRTStr } from '../date'
import { interpretar, type Interpretacao, type Pessoa } from './interpretar'
import type { CategoriaCaptura } from './texto'

type Captura = { id: string; casal_id: string; criado_por: string; texto_original: string }

/**
 * Interpreta uma captura já gravada e salva a sugestão na linha.
 * `db` pode ser o client da sessão (RLS) ou o service_role — por isso
 * toda query filtra por casal_id explicitamente.
 */
export async function processarCaptura(db: SupabaseClient, captura: Captura): Promise<Interpretacao | null> {
  const [{ data: cats }, { data: membros }] = await Promise.all([
    db.from('categories').select('id, nome, aliases').eq('casal_id', captura.casal_id).eq('ativo', true).order('ordem'),
    db.from('casal_membros').select('users!casal_membros_user_id_fkey ( id, apelido )').eq('casal_id', captura.casal_id),
  ])

  const pessoas = ((membros ?? []) as { users: Pessoa | Pessoa[] | null }[])
    .map(m => (Array.isArray(m.users) ? m.users[0] : m.users))
    .filter((p): p is Pessoa => Boolean(p))
  const eu = pessoas.find(p => p.id === captura.criado_por)
  if (!eu) return null

  const sugestao = await interpretar({
    texto:      captura.texto_original,
    hoje:       todayBRTStr(),
    categorias: (cats ?? []) as CategoriaCaptura[],
    eu,
    parceiro:   pessoas.find(p => p.id !== eu.id) ?? null,
  })

  // Só preenche se ninguém resolveu a captura enquanto a IA pensava
  const { error } = await db
    .from('capturas')
    .update(sugestao)
    .eq('id', captura.id)
    .eq('casal_id', captura.casal_id)
    .eq('status', 'pendente')

  if (error) {
    console.error('[processarCaptura]', error.message)
    return null
  }
  return sugestao
}
