import { z } from 'zod'
import { arquivarNotinha, unirLojas } from '@/app/(app)/actions'
import { todayBRTStr } from '@/lib/date'
import { lerPrecos, type QuemPrecos } from '@/lib/precos/ler'
import { resumir, type ResumoPrecos } from '@/lib/precos/resumo'
import type { LinhaPreco } from '@/lib/precos/variacao'
import { createClient } from '@/lib/supabase/server'
import { getUser } from '@/lib/supabase/get-user'
import { getCasal } from '@/lib/supabase/get-casal'

/**
 * POST /api/precos — evolução dos preços das notinhas.
 *
 * Porta fina: lê com a sessão da pessoa, as contas estão em lib/precos e as
 * mutações em actions.ts.
 * 409 = outra conta; 422 = recusado, não adianta repetir; 503 = tentar depois.
 */
export const dynamic = 'force-dynamic'

const base = { usuario: z.string().uuid(), escopo: z.enum(['casal', 'pessoal']) }
const Corpo = z.discriminatedUnion('acao', [
  z.object({ ...base, acao: z.literal('ver') }),
  z.object({ ...base, acao: z.literal('historico'), chave: z.string().min(1).max(120), unidade: z.string().min(1).max(10) }),
  // O resto destes é validado pela action
  z.object({ ...base, acao: z.literal('arquivar') }).passthrough(),
  z.object({ ...base, acao: z.literal('unir') }).passthrough(),
])

/** `resumo` null = a migração 052 ainda não foi aplicada */
export type RespostaPrecos = { resumo: ResumoPrecos | null; temPessoal: boolean }

const responder = (corpo: unknown) => Response.json(corpo, { headers: { 'Cache-Control': 'private, no-store' } })
const recusar = (erro: string) => Response.json({ erro }, { status: 422 })

export async function POST(request: Request) {
  const user = await getUser()
  if (!user) return Response.json({ erro: 'Entre de novo.' }, { status: 401 })

  const corpo = Corpo.safeParse(await request.json().catch(() => null))
  if (!corpo.success) return recusar('Pedido inválido.')
  const pedido = corpo.data
  if (pedido.usuario !== user.id) return Response.json({ erro: 'Outra conta.' }, { status: 409 })

  try {
    const casal = await getCasal()
    if (!casal.casalId || casal.status !== 'active') return recusar('Nenhum casal ativo.')
    const quem: QuemPrecos = { db: createClient(), casalId: casal.casalId, eu: user.id, hoje: todayBRTStr() }

    if (pedido.acao === 'ver') return responder(await ver(quem, pedido.escopo))
    if (pedido.acao === 'historico') {
      return responder((await lerPrecos(quem, pedido.escopo, pedido) ?? []) satisfies LinhaPreco[])
    }
    const r = pedido.acao === 'arquivar'
      ? await arquivarNotinha(pedido as unknown as Parameters<typeof arquivarNotinha>[0])
      : await unirLojas(pedido as unknown as Parameters<typeof unirLojas>[0])
    return r.error !== undefined ? recusar(r.error) : responder(r.data)
  } catch (err) {
    // Só o código do banco: a mensagem pode trazer o nome do item
    console.error('[api/precos]', err instanceof Error ? err.message.slice(0, 60) : 'erro')
    return Response.json({ erro: 'Tente de novo.' }, { status: 503 })
  }
}

async function ver(q: QuemPrecos, escopo: 'casal' | 'pessoal'): Promise<RespostaPrecos> {
  const [linhas, meus] = await Promise.all([
    lerPrecos(q, escopo),
    q.db.from('v_precos').select('chave').eq('casal_id', q.casalId).eq('escopo', 'pessoal').eq('dono', q.eu).limit(1),
  ])
  return { resumo: linhas && resumir(linhas, q.hoje), temPessoal: !!meus.data?.length }
}
