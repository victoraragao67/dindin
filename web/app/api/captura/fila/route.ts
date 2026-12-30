import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { getUser } from '@/lib/supabase/get-user'
import {
  ajustarCaptura, confirmarCaptura, confirmarCapturaPessoal, confirmarERachar, corrigirNotinha, desfazerCaptura, descartarCaptura, esquecerCategoria, guardarCaptura, juntarNotinha,
  type NovoGastoInput,
} from '@/app/(app)/actions'
import { getCasal } from '@/lib/supabase/get-casal'
import type { TetoCruzado } from '@/lib/consultor/cabe'
import { tetoCruzado } from '@/lib/consultor/ler'
import { todayBRTStr } from '@/lib/date'
import type { Correcao } from '@/lib/notinha'
import type { PlanoRacha } from '@/lib/racha/dividir'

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
    categoria_id: z.number().optional(), data_compra: z.string().optional(),
  }),
  // `gasto` é validado pela action
  z.object({
    acao: z.literal('confirmar'), ...base, escopo: escopo.default('casal'), gasto: z.custom<NovoGastoInput>(v => typeof v === 'object' && v !== null),
    // Ausente = versão anterior do app, que não sabe mostrar a pergunta
    mesmo_assim: z.boolean().default(true),
    corrigiu: z.boolean().default(false),
    // Também validado pela action
    racha: z.custom<PlanoRacha>(v => typeof v === 'object' && v !== null).optional(),
  }),
  z.object({ acao: z.literal('descartar'), ...base }),
  z.object({ acao: z.literal('desfazer'), ...base }),
  z.object({ acao: z.literal('juntar'), ...base, alvo: z.string().uuid() }),
  // O resto é validado pela action
  z.object({ acao: z.literal('esquecer'), ...base }).passthrough(),
  // `notinha` também é validada pela action
  z.object({ acao: z.literal('corrigir'), ...base, notinha: z.custom<Correcao>(v => typeof v === 'object' && v !== null) }),
])

/** O gasto já está registrado: sem o teto, só não há o aviso */
async function tetoDoGasto(gastoId: string, eu: string): Promise<TetoCruzado | null> {
  try {
    const { casalId } = await getCasal()
    return casalId ? await tetoCruzado({ db: createClient(), eu, casalId, hoje: todayBRTStr() }, gastoId) : null
  } catch (err) {
    console.error('[teto]', err instanceof Error ? err.message.slice(0, 40) : 'erro')
    return null
  }
}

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

  if (pedido.acao === 'esquecer') {
    const r = await esquecerCategoria(pedido as unknown as Parameters<typeof esquecerCategoria>[0])
    return r.error !== undefined ? Response.json({ erro: r.error }, { status: 422 }) : Response.json({ ok: true })
  }

  const r = pedido.acao === 'ajustar'
    ? await ajustarCaptura(pedido.id, {
        escopo: pedido.escopo, valor_centavos: pedido.valor_centavos, pagador_id: pedido.pagador_id,
        categoria_id: pedido.categoria_id, data_compra: pedido.data_compra,
      })
    : pedido.acao === 'descartar' ? await descartarCaptura(pedido.id)
    : pedido.acao === 'juntar' ? await juntarNotinha(pedido.id, pedido.alvo)
    : pedido.racha
      ? await confirmarERachar(pedido.id, pedido.escopo, pedido.gasto, { mesmoAssim: pedido.mesmo_assim, corrigiu: pedido.corrigiu }, pedido.racha)
    : pedido.escopo === 'pessoal' ? await confirmarCapturaPessoal(pedido.id, pedido.gasto, { corrigiu: pedido.corrigiu })
    : await confirmarCaptura(pedido.id, pedido.gasto, { mesmoAssim: pedido.mesmo_assim, corrigiu: pedido.corrigiu })
  // Já existe uma compra igual do casal: nada foi registrado, e a pessoa decide
  if ('parecida' in r && r.parecida) return Response.json({ status: 'parecida', com: r.parecida })
  if (r.error === undefined) {
    // Só no do casal, e depois do racha: conta a parte de casa
    const teto = pedido.acao === 'confirmar' && pedido.escopo === 'casal' && r.data ? await tetoDoGasto(r.data.id, user.id) : null
    return Response.json({
      status: { ajustar: 'pendente', confirmar: 'confirmada', descartar: 'descartada', juntar: 'descartada' }[pedido.acao],
      ...(r.data && 'aprendido' in r.data && { aprendido: r.data.aprendido }),
      racha: 'racha' in r ? r.racha : undefined,
      ...(teto && { teto }),
    })
  }

  // A resposta anterior pode ter se perdido, ou o parceiro resolveu antes:
  // se a captura já saiu da fila, o que vale é o que está no banco.
  const { data: linha } = await createClient()
    .from('capturas').select('status').eq('id', pedido.id).maybeSingle()
  if (linha && linha.status !== 'pendente') return Response.json({ status: linha.status })
  return Response.json({ erro: r.error }, { status: 422 })
}
