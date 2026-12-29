import { createClient } from '@/lib/supabase/server'
import { getUser } from '@/lib/supabase/get-user'
import { destinoDoCasal, getCasal } from '@/lib/supabase/get-casal'
import { calcularSaldo } from '@/lib/saldo'
import type { RespostaCasca } from '@/lib/casca'

/**
 * GET /api/casca — sessão e dados da tela inicial, buscados por trás.
 *
 * `/` é estática e não passa pela sessão; é esta chamada, que passa pelo
 * middleware, que renova o cookie. Nunca vai para o cache do service worker.
 */
export const dynamic = 'force-dynamic'

const responder = (corpo: RespostaCasca) =>
  Response.json(corpo, { headers: { 'Cache-Control': 'private, no-store' } })

export async function GET() {
  const user = await getUser()
  if (!user) return Response.json({ erro: 'sessao' }, { status: 401 })

  const casal = await getCasal()
  const destino = destinoDoCasal(casal)
  if (destino) return responder({ destino })

  const supabase = createClient()
  const [pessoas, categorias, pendentes, saldo, fixas] = await Promise.all([
    supabase.from('users').select('id, apelido, tema'),
    supabase.from('categories').select('id, nome, emoji, ordem, aliases').eq('ativo', true).order('ordem'),
    supabase.from('capturas').select('id').eq('status', 'pendente'),
    supabase.from('v_saldo_atual').select('devedor_id, credor_id, valor_centavos'),
    supabase.from('v_recurring_imbalance').select('apelido, saldo_liquido_centavos'),
  ])

  // Resposta pela metade apagaria dados bons guardados no aparelho
  const falha = [pessoas, categorias, pendentes, saldo, fixas].find(r => r.error)?.error
  if (falha) {
    console.error('[api/casca]', falha.message)
    return Response.json({ erro: 'dados' }, { status: 503 })
  }

  const eu = pessoas.data?.find(p => p.id === user.id)
  return responder({
    dados: {
      eu:         { id: user.id, apelido: casal.meuApelido ?? '' },
      parceiro:   casal.parceiro,
      tema:       eu?.tema === 'dark' ? 'dark' : 'light',
      categorias: categorias.data ?? [],
      pendentes:  (pendentes.data ?? []).map(c => c.id),
      saldo:      calcularSaldo(saldo.data?.[0] ?? null, pessoas.data ?? [], fixas.data ?? []).divida,
      em:         new Date().toISOString(),
    },
  })
}
