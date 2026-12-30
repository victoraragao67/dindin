import { z } from 'zod'
import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { getUser } from '@/lib/supabase/get-user'
import { processarCaptura, refinarCaptura } from '@/lib/captura/processar'

/**
 * POST /api/captura/interpretar — segunda metade da captura no app.
 *
 * É rota, e não Server Action, porque o Next enfileira as actions: esperar a
 * IA (até 12 s) travaria a próxima captura. Exige sessão; a RLS limita ao casal.
 */
export const dynamic = 'force-dynamic'
/** A IA pode levar 12 s; o padrão da Vercel pode cortar antes */
export const maxDuration = 30

const Corpo = z.object({ id: z.string().uuid() })

export async function POST(request: Request) {
  const user = await getUser()
  if (!user) return Response.json({ ok: false }, { status: 401 })

  const corpo = Corpo.safeParse(await request.json().catch(() => null))
  if (!corpo.success) return Response.json({ ok: false }, { status: 400 })

  const supabase = createClient()
  const { data: captura } = await supabase
    .from('capturas')
    .select('id, casal_id, criado_por, canal, escopo, texto_original, valor_centavos, categoria_id, pagador_id, data_compra, descricao, interpretado_por')
    .eq('id', corpo.data.id)
    .eq('criado_por', user.id)
    .eq('status', 'pendente')
    .neq('interpretado_por', 'llm')
    .maybeSingle()

  if (!captura) return Response.json({ ok: false }, { status: 404 })

  // Sem pagador = veio do campo do Painel, que ainda não passou pelas regras
  const lidas = captura.pagador_id === null
    ? await processarCaptura(supabase, captura)
    : await refinarCaptura(supabase, captura)
  revalidatePath('/painel')
  if (!lidas) return Response.json({ ok: false, gastos: [] })
  // O primeiro é a própria captura; os outros nasceram da separação
  return Response.json({
    ok: true,
    escopo: captura.escopo,
    gastos: lidas.map(({ id, texto, ...sugestao }) => ({ id, texto, sugestao })),
  })
}
