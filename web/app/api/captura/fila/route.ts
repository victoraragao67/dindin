import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { getUser } from '@/lib/supabase/get-user'
import {
  ajustarCaptura, confirmarCaptura, confirmarCapturaPessoal, corrigirNotinha, desfazerCaptura, descartarCaptura, guardarCaptura,
  type NovoGastoInput,
} from '@/app/(app)/actions'
import type { Correcao } from '@/lib/notinha'

/**
 * POST /api/captura/fila — recebe a fila do aparelho.
 *
 * Porta fina: as mutações continuam em actions.ts. É rota porque a casca que
 * chama pode ser de uma versão anterior do app (endereço fixo não muda entre
 * versões) e porque `/` é estática e não passa pela sessão.
 *
 * 409 = a sessão é de outra pessoa: o item não pode subir na conta errada.
 * 422 = recusado; tentar igual de novo não resolve.
 */
export const dynamic = 'force-dynamic'

const base = { usuario: z.string().uuid(), id: z.string().uuid() }
const escopo = z.enum(['casal', 'pessoal'])
const Corpo = z.discriminatedUnion('acao', [
  z.object({ acao: z.literal('guardar'), ...base, texto: z.string(), data: z.string(), escopo: escopo.optional() }),
  z.object({
    acao: z.literal('ajustar'), ...base, escopo,
    valor_centavos: z.number().optional(), pagador_id: z.string().optional(),
  }),
  // `gasto` é validado pela action
  z.object({ acao: z.literal('confirmar'), ...base, escopo: escopo.default('casal'), gasto: z.custom<NovoGastoInput>(v => typeof v === 'object' && v !== null) }),
  z.object({ acao: z.literal('descartar'), ...base }),
  z.object({ acao: z.literal('desfazer'), ...base }),
  // `notinha` também é validada pela action
  z.object({ acao: z.literal('corrigir'), ...base, notinha: z.custom<Correcao>(v => typeof v === 'object' && v !== null) }),
])

export async function POST(request: Request) {
  const user = await getUser()
  if (!user) return Response.json({ erro: 'Entre de novo.' }, { status: 401 })

  const corpo = Corpo.safeParse(await request.json().catch(() => null))
  if (!corpo.success) return Response.json({ erro: 'Pedido inválido.' }, { status: 422 })
  const pedido = corpo.data
  if (pedido.usuario !== user.id) return Response.json({ erro: 'Outra conta.' }, { status: 409 })

  if (pedido.acao === 'guardar') {
    const r = await guardarCaptura({ id: pedido.id, texto: pedido.texto, data: pedido.data, escopo: pedido.escopo })
    return r.error !== undefined
      ? Response.json({ erro: r.error }, { status: 422 })
      : Response.json(r.data)
  }

  if (pedido.acao === 'desfazer') {
    const r = await desfazerCaptura(pedido.id)
    return r.error !== undefined
      ? Response.json({ erro: r.error }, { status: 422 })
      : Response.json({ status: 'desfeita' })
  }

  if (pedido.acao === 'corrigir') {
    const r = await corrigirNotinha(pedido.id, pedido.notinha)
    return r.error !== undefined
      ? Response.json({ erro: r.error }, { status: 422 })
      : Response.json({ status: 'pendente' })
  }

  const r = pedido.acao === 'ajustar'
    ? await ajustarCaptura(pedido.id, {
        escopo: pedido.escopo, valor_centavos: pedido.valor_centavos, pagador_id: pedido.pagador_id,
      })
    : pedido.acao === 'descartar' ? await descartarCaptura(pedido.id)
    : pedido.escopo === 'pessoal' ? await confirmarCapturaPessoal(pedido.id, pedido.gasto)
    : await confirmarCaptura(pedido.id, pedido.gasto)
  if (r.error === undefined) {
    return Response.json({
      status: { ajustar: 'pendente', confirmar: 'confirmada', descartar: 'descartada' }[pedido.acao],
    })
  }

  // A resposta anterior pode ter se perdido, ou o parceiro resolveu antes:
  // se a captura já saiu da fila, o que vale é o que está no banco.
  const { data: linha } = await createClient()
    .from('capturas').select('status').eq('id', pedido.id).maybeSingle()
  if (linha && linha.status !== 'pendente') return Response.json({ status: linha.status })
  return Response.json({ erro: r.error }, { status: 422 })
}
