import { createClient } from '@/lib/supabase/server'
import { getUser } from '@/lib/supabase/get-user'
import { destinoDoCasal, getCasal } from '@/lib/supabase/get-casal'
import { calcularSaldo } from '@/lib/saldo'
import { COLUNAS_CONTA, semTabela } from '@/lib/contas/pendentes'
import { lerAprendizados } from '@/lib/captura/aprendizados'
import { lerAReceber } from '@/lib/racha/ler'
import { todayBRTStr } from '@/lib/date'
import { ehAdmin } from '@/lib/admin/check-admin'
import type { ContaPendente } from '@/lib/contas/agrupar'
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

/** Ids do mais para o menos usado */
function maisUsadas(ids: number[]): number[] {
  const vezes = new Map<number, number>()
  for (const id of ids) vezes.set(id, (vezes.get(id) ?? 0) + 1)
  return Array.from(vezes.entries()).sort((a, b) => b[1] - a[1]).map(([id]) => id)
}

export async function GET() {
  const user = await getUser()
  if (!user) return Response.json({ erro: 'sessao' }, { status: 401 })

  const casal = await getCasal()
  const destino = destinoDoCasal(casal)
  if (destino) return responder({ destino })

  const supabase = createClient()
  const [pessoas, categorias, pendentes, saldo, fixas, contas, aprendizados, aReceber, recentes] = await Promise.all([
    supabase.from('users').select('id, apelido, tema, email'),
    supabase.from('categories').select('id, nome, emoji, ordem, aliases').eq('ativo', true).order('ordem'),
    // A RLS já deixa de fora as pessoais do outro
    supabase.from('capturas')
      .select('id, texto_original, escopo, criado_por, created_at, valor_centavos, categoria_id, pagador_id, data_compra, descricao, interpretado_por, tipo, loja, captura_itens(nome_original, nome_padrao, grupo, quantidade, unidade, valor_centavos)')
      .eq('status', 'pendente')
      .order('created_at'),
    supabase.from('v_saldo_atual').select('devedor_id, credor_id, valor_centavos'),
    supabase.from('v_recurring_imbalance').select('apelido, saldo_liquido_centavos'),
    supabase.from('v_contas_pendentes').select(COLUNAS_CONTA).eq('casal_id', casal.casalId!),
    lerAprendizados(supabase, casal.casalId!, user.id),
    // Só para quem pagou, e só quando chega o dia de cobrar
    lerAReceber(supabase, { casalId: casal.casalId!, dono: user.id, ate: todayBRTStr() }).catch(() => undefined),
    // Só para pôr as categorias prováveis na frente. Do casal: os pessoais ficam de fora
    supabase.from('expenses').select('categoria_id').eq('casal_id', casal.casalId!).eq('origem', 'pwa').eq('cancelado', false)
      .order('created_at', { ascending: false }).limit(100),
  ])

  // Resposta pela metade apagaria dados bons guardados no aparelho
  const falha = [pessoas, categorias, pendentes, saldo, fixas, contas].find(r => r.error && !(r === contas && semTabela(r.error)))?.error
  if (falha || !aprendizados || aReceber === undefined) {
    console.error('[api/casca]', falha?.message ?? (aprendizados ? 'racha' : 'aprendizados'))
    return Response.json({ erro: 'dados' }, { status: 503 })
  }

  const eu = pessoas.data?.find(p => p.id === user.id)
  return responder({
    dados: {
      eu:         { id: user.id, apelido: casal.meuApelido ?? '' },
      parceiro:   casal.parceiro,
      // Quem cuida do app alcança o banco: para o outro, "não vê" seria mentira
      parceiroAdmin: ehAdmin(pessoas.data?.find(p => p.id === casal.parceiro?.id)?.email) !== false,
      tema:       eu?.tema === 'dark' ? 'dark' : 'light',
      categorias: categorias.data ?? [],
      pendentes:  (pendentes.data ?? []).map(({ id, texto_original, escopo, criado_por, created_at, tipo, loja, captura_itens, ...sugestao }) => ({
        id, texto: texto_original, escopo, autor: criado_por, em: created_at, sugestao, tipo, loja, itens: captura_itens ?? [],
      })),
      saldo:      calcularSaldo(saldo.data?.[0] ?? null, pessoas.data ?? [], fixas.data ?? []).divida,
      contas:     (contas.data ?? []) as unknown as ContaPendente[],
      usadas:     maisUsadas((recentes.data ?? []).map(r => r.categoria_id)),
      aprendizados,
      aReceber,
      em:         new Date().toISOString(),
    },
  })
}
