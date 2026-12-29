import { z } from 'zod'
import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { getUser } from '@/lib/supabase/get-user'
import { processarCaptura } from '@/lib/captura/processar'

/**
 * POST /api/captura/interpretar — segunda metade da captura no app.
 *
 * É rota, e não Server Action, porque o Next enfileira as actions: esperar a
 * IA (até 5 s) travaria a próxima captura. Exige sessão; a RLS limita ao casal.
 */
export const dynamic = 'force-dynamic'

const Corpo = z.object({ id: z.string().uuid() })

export async function POST(request: Request) {
  const user = await getUser()
  if (!user) return Response.json({ ok: false }, { status: 401 })

  const corpo = Corpo.safeParse(await request.json().catch(() => null))
  if (!corpo.success) return Response.json({ ok: false }, { status: 400 })

  const supabase = createClient()
  const { data: captura } = await supabase
    .from('capturas')
    .select('id, casal_id, criado_por, texto_original')
    .eq('id', corpo.data.id)
    .eq('criado_por', user.id)
    .eq('status', 'pendente')
    .eq('interpretado_por', 'nenhum')
    .maybeSingle()

  if (!captura) return Response.json({ ok: false }, { status: 404 })

  const sugestao = await processarCaptura(supabase, captura)
  revalidatePath('/')
  return Response.json({ ok: sugestao !== null })
}
