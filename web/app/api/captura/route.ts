import { z } from 'zod'
import { revalidatePath } from 'next/cache'
import { createAdminClient } from '@/lib/supabase/admin'
import { processarCaptura } from '@/lib/captura/processar'
import { hashToken, tokenDoHeader } from '@/lib/captura/token'
import { formatCurrency } from '@/lib/money'
import { todayBRTStr } from '@/lib/date'

/**
 * POST /api/captura — Atalho do iPhone ("E aí Siri, gastei").
 *
 * Única rota sem sessão (ver middleware). Usa service_role, então usuário e
 * casal saem SEMPRE do token, nunca do corpo. `mensagem` é lida pela Siri,
 * inclusive nos erros.
 */
export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const LIMITE_DIARIO = 50

const Corpo = z.object({ texto: z.string().trim().min(1).max(500) })

function erro(status: number, mensagem: string) {
  return Response.json({ ok: false, mensagem }, { status })
}

export async function POST(request: Request) {
  const token = tokenDoHeader(request.headers.get('authorization'))
  if (!token) return erro(401, 'Atalho não autorizado. Gere um novo código no DinDin.')

  const db = createAdminClient()

  const { data: tokenRow, error: tokenErr } = await db
    .from('captura_tokens')
    .select('id, user_id')
    .eq('token_hash', hashToken(token))
    .is('revogado_em', null)
    .maybeSingle()

  if (tokenErr) {
    console.error('[api/captura] token:', tokenErr.message)
    return erro(500, 'Não consegui guardar. Tente de novo.')
  }
  if (!tokenRow) return erro(401, 'Atalho não autorizado. Gere um novo código no DinDin.')

  const corpo = Corpo.safeParse(await request.json().catch(() => null))
  if (!corpo.success) return erro(400, 'Não entendi o texto. Tente de novo.')

  const { data: membro } = await db
    .from('casal_membros')
    .select('casal_id, casais!inner ( status )')
    .eq('user_id', tokenRow.user_id)
    .eq('casais.status', 'active')
    .limit(1)
    .maybeSingle()

  if (!membro) return erro(403, 'Seu casal não está ativo no DinDin.')

  const hoje = todayBRTStr()
  const { count, error: countErr } = await db
    .from('capturas')
    .select('id', { count: 'exact', head: true })
    .eq('criado_por', tokenRow.user_id)
    .gte('created_at', `${hoje}T00:00:00-03:00`)

  if (countErr) {
    console.error('[api/captura] limite:', countErr.message)
    return erro(500, 'Não consegui guardar. Tente de novo.')
  }
  if ((count ?? 0) >= LIMITE_DIARIO) return erro(429, 'Limite de hoje atingido. Registre pelo app.')

  // Grava primeiro: a captura não pode se perder por causa da IA
  const { data: captura, error } = await db
    .from('capturas')
    .insert({
      casal_id:       membro.casal_id,
      criado_por:     tokenRow.user_id,
      canal:          'atalho',
      texto_original: corpo.data.texto,
      data_compra:    hoje,
    })
    .select('id, casal_id, criado_por, texto_original')
    .single()

  if (error || !captura) {
    console.error('[api/captura] insert:', error?.message)
    return erro(500, 'Não consegui guardar. Tente de novo.')
  }

  const [sugestao] = await Promise.all([
    processarCaptura(db, captura).catch(() => null),
    db.from('captura_tokens').update({ ultimo_uso: new Date().toISOString() }).eq('id', tokenRow.id),
  ])
  revalidatePath('/painel')

  let mensagem = 'Guardado. Falta o valor: complete no DinDin.'
  if (sugestao?.valor_centavos) {
    mensagem = `Guardado: ${formatCurrency(sugestao.valor_centavos).replace(/\u00a0/g, ' ')}`
    if (sugestao.categoria_id) {
      const { data: cat } = await db.from('categories').select('nome').eq('id', sugestao.categoria_id).maybeSingle()
      if (cat) mensagem += ` em ${cat.nome}`
    }
  }
  return Response.json({ ok: true, mensagem })
}
