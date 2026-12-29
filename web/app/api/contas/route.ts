import { z } from 'zod'
import { adiarConta, concluirRevisao, confirmarConta, criarRecorrente, desfazerConta, mudarModoConta, pausarAssinatura } from '@/app/(app)/actions'
import { montarMes, type Excecao, type MesContas, type Modelo } from '@/lib/contas/agrupar'
import type { Assinatura } from '@/lib/contas/assinaturas'
import { currentMonthRange, todayBRTStr } from '@/lib/date'
import { createClient } from '@/lib/supabase/server'
import { getUser } from '@/lib/supabase/get-user'
import { getCasal } from '@/lib/supabase/get-casal'

/**
 * POST /api/contas — contas recorrentes do casal: ver o mês e responder.
 *
 * Porta fina: as mutações estão em actions.ts. As pendentes vêm em /api/casca.
 * 409 = outra conta; 422 = recusado, não adianta repetir; 503 = tentar depois.
 */
export const dynamic = 'force-dynamic'

const usuario = z.string().uuid()
// O resto de cada pedido é validado pela action
const Corpo = z.discriminatedUnion('acao', [
  z.object({ acao: z.literal('buscar') }),
  z.object({ acao: z.literal('confirmar'), usuario }).passthrough(),
  z.object({ acao: z.literal('desfazer'), usuario }).passthrough(),
  z.object({ acao: z.literal('adiar'), usuario }).passthrough(),
  z.object({ acao: z.literal('modo'), usuario }).passthrough(),
  z.object({ acao: z.literal('criar'), usuario }).passthrough(),
  z.object({ acao: z.literal('pausar'), usuario }).passthrough(),
  z.object({ acao: z.literal('revisada'), usuario }),
])

const responder = (corpo: unknown) => Response.json(corpo, { headers: { 'Cache-Control': 'private, no-store' } })

export async function POST(request: Request) {
  const user = await getUser()
  if (!user) return Response.json({ erro: 'Entre de novo.' }, { status: 401 })

  const corpo = Corpo.safeParse(await request.json().catch(() => null))
  if (!corpo.success) return Response.json({ erro: 'Pedido inválido.' }, { status: 422 })
  const pedido = corpo.data
  if (pedido.acao !== 'buscar' && pedido.usuario !== user.id) return Response.json({ erro: 'Outra conta.' }, { status: 409 })

  try {
    if (pedido.acao === 'buscar') return responder(await buscar())
    // passthrough: os campos a mais são conferidos pelo schema de cada action
    const d = pedido as unknown
    const r = pedido.acao === 'confirmar' ? await confirmarConta(d as Parameters<typeof confirmarConta>[0])
      : pedido.acao === 'desfazer' ? await desfazerConta(d as Parameters<typeof desfazerConta>[0])
      : pedido.acao === 'adiar' ? await adiarConta(d as Parameters<typeof adiarConta>[0])
      : pedido.acao === 'modo' ? await mudarModoConta(d as Parameters<typeof mudarModoConta>[0])
      : pedido.acao === 'pausar' ? await pausarAssinatura(d as Parameters<typeof pausarAssinatura>[0])
      : pedido.acao === 'revisada' ? await concluirRevisao()
      : await criarRecorrente(d as Parameters<typeof criarRecorrente>[0])
    if (r.error !== undefined) return Response.json({ erro: r.error }, { status: 422 })
    return responder(r.data)
  } catch (err) {
    // Só o código do banco: a mensagem pode trazer o nome da conta
    console.error('[api/contas]', err instanceof Error ? err.message : 'erro')
    return Response.json({ erro: 'Tente de novo.' }, { status: 503 })
  }
}

async function buscar(): Promise<MesContas> {
  const hoje = todayBRTStr()
  const casal = await getCasal()
  if (!casal.casalId || casal.status !== 'active') return montarMes({ hoje, modelos: [], registradas: [], excecoes: [] })

  const supabase = createClient()
  const { start, end } = currentMonthRange()
  const [modelos, gastos, excecoes, assinaturas] = await Promise.all([
    supabase.from('recurring_templates').select('id, descricao, dia_do_mes, valor_centavos, modo, perguntar_desde')
      .eq('casal_id', casal.casalId).eq('ativo', true),
    supabase.from('expenses').select('recurring_template_id, valor_total_centavos')
      .eq('casal_id', casal.casalId).eq('origem', 'recorrente').eq('cancelado', false)
      .gte('data_compra', start).lte('data_compra', end),
    supabase.from('contas_mes').select('template_id, pulada, perguntar_em')
      .eq('casal_id', casal.casalId).eq('competencia', start),
    supabase.from('recurring_templates').select('id, descricao, valor_centavos, revisada_em')
      .eq('casal_id', casal.casalId).eq('ativo', true).eq('assinatura', true).order('descricao'),
  ])
  for (const r of [modelos, gastos, excecoes]) if (r.error) throw new Error(`buscar ${r.error.code}`)

  // 42703 = migração 055 ainda não aplicada: a coluna não existe
  if (assinaturas.error && assinaturas.error.code !== '42703') throw new Error(`buscar ${assinaturas.error.code}`)

  const mes = montarMes({
    hoje,
    modelos: modelos.data as Modelo[],
    registradas: (gastos.data ?? []).map(g => ({ template_id: g.recurring_template_id, valor_centavos: g.valor_total_centavos })),
    excecoes: excecoes.data as Excecao[],
  })
  return { ...mes, assinaturas: (assinaturas.data ?? []) as Assinatura[] }
}
