import { cache } from 'react'
import { createAdminClient } from '@/lib/supabase/admin'
import { getUser } from './get-user'

export type CasalStatus = 'pending' | 'active' | 'inactive' | 'blocked' | null

export type CasalContext = {
  casalId:    string | null
  status:     CasalStatus
  parceiro:   { id: string; apelido: string } | null
  meuApelido: string | null
  /** Ambos os apelidos [eu, parceiro] — útil para passar ao modal */
  apelidos:   [string, string] | null
}

// Quem encerrou um casal e abriu outro tem mais de um vínculo. `inactive` fica
// de fora: casal encerrado nunca é escolhido.
const PRIORIDADE = ['active', 'pending', 'blocked']

/**
 * getCasal — busca o casal do usuário autenticado: ativo, pendente ou bloqueado,
 * nesta ordem.
 *
 * Usa o admin client (service role) depois de verificar o usuário via
 * getUser(). Isso evita problemas de RLS/sessão no servidor — o usuário
 * já foi autenticado pelo Supabase Auth, e todas as queries são filtradas
 * pelo user.id verificado. React cache() garante 1 chamada por request.
 */
export const getCasal = cache(async (): Promise<CasalContext> => {
  const empty: CasalContext = {
    casalId: null, status: null, parceiro: null, meuApelido: null, apelidos: null,
  }

  // Verifica identidade via Supabase Auth (seguro — valida JWT no servidor)
  const user = await getUser()
  if (!user) return empty

  // Admin client bypassa RLS; seguro pois filtramos sempre por user.id verificado
  const supabase = createAdminClient()

  const { data: membros } = await supabase
    .from('casal_membros')
    .select(`
      casal_id,
      casais ( id, status ),
      users!casal_membros_user_id_fkey ( id, apelido )
    `)
    .eq('user_id', user.id)
    .order('joined_at', { ascending: false })

  const vinculos = (membros ?? []).map(m => ({
    casal: Array.isArray(m.casais) ? m.casais[0] : (m.casais as any),
    eu:    Array.isArray(m.users)  ? m.users[0]  : (m.users  as any),
  }))
  const escolhido = PRIORIDADE
    .map(status => vinculos.find(v => v.casal?.status === status))
    .find(Boolean)

  if (!escolhido) return empty
  const { casal, eu } = escolhido

  const { data: parceiroMembro } = await supabase
    .from('casal_membros')
    .select('users!casal_membros_user_id_fkey ( id, apelido )')
    .eq('casal_id', casal.id)
    .neq('user_id', user.id)
    .maybeSingle()

  const parceiro = parceiroMembro
    ? (Array.isArray(parceiroMembro.users) ? parceiroMembro.users[0] : (parceiroMembro.users as any))
    : null

  const meuApelido      = eu?.apelido      ?? null
  const parceiroApelido = parceiro?.apelido ?? null

  return {
    casalId:    casal.id,
    status:     casal.status as CasalStatus,
    parceiro:   parceiro ? { id: parceiro.id, apelido: parceiro.apelido } : null,
    meuApelido,
    apelidos:   meuApelido && parceiroApelido
      ? [meuApelido, parceiroApelido]
      : null,
  }
})

/** Para onde vai quem ainda não pode usar o app; null se o casal está ativo. */
export function destinoDoCasal(casal: Pick<CasalContext, 'casalId' | 'status'>): string | null {
  if (!casal.casalId) return '/onboarding'
  if (casal.status === 'pending') return '/onboarding/aguardando'
  if (casal.status === 'blocked') return '/bloqueado'
  return null
}
