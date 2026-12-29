import { z } from 'zod'
import { revalidatePath } from 'next/cache'
import { createAdminClient } from '@/lib/supabase/admin'
import { separarGastos } from '@/lib/captura/escopo'
import { carregarContexto, processarCaptura } from '@/lib/captura/processar'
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
/** A IA pode levar 12 s; o padrão da Vercel pode cortar antes */
export const maxDuration = 30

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

  const ctx = await carregarContexto(
    db, { casal_id: membro.casal_id, criado_por: tokenRow.user_id, texto_original: corpo.data.texto }, hoje,
  )
  // Sem saber quem é o outro, "joia pra Fulana" entraria como do casal: melhor não gravar
  if (!ctx) return erro(500, 'Não consegui guardar. Tente de novo.')
  const { categorias, parceiro } = ctx

  // De quem é cada gasto se decide aqui, antes de gravar. Sem indicação, do casal.
  const gastos = separarGastos(corpo.data.texto, 'casal', categorias, parceiro?.apelido)

  // Grava primeiro: a captura não pode se perder por causa da IA
  const { data: capturas, error } = await db
    .from('capturas')
    .insert(gastos.map(g => ({
      casal_id:       membro.casal_id,
      criado_por:     tokenRow.user_id,
      canal:          'atalho' as const,
      texto_original: g.texto,
      escopo:         g.escopo,
      data_compra:    hoje,
    })))
    .select('id, casal_id, criado_por, canal, escopo, texto_original')

  if (error || !capturas?.length) {
    console.error('[api/captura] insert:', error?.code)
    return erro(500, 'Não consegui guardar. Tente de novo.')
  }

  const [lidas] = await Promise.all([
    Promise.all(capturas.map(async c => {
      const r = await processarCaptura(db, c).catch(() => null)
      return (r ?? [null]).map(g => ({ escopo: c.escopo, valor: g?.valor_centavos ?? null, categoria: g?.categoria_id ?? null }))
    })),
    db.from('captura_tokens').update({ ultimo_uso: new Date().toISOString() }).eq('id', tokenRow.id),
  ])
  revalidatePath('/painel')

  const itens = lidas.flat().map(g => {
    if (!g.valor) return 'um sem valor, complete no DinDin'
    const nome = categorias.find(c => c.id === g.categoria)?.nome
    return formatCurrency(g.valor).replace(/\u00a0/g, ' ')
      + (nome ? ` em ${nome}` : '')
      + (g.escopo === 'pessoal' ? ', só seu' : '')
  })
  const mensagem = itens.length > 1
    ? `Guardei ${itens.length} gastos: ${itens.join('; ')}`
    : lidas.flat()[0].valor ? `Guardado: ${itens[0]}`
    : 'Guardado. Falta o valor: complete no DinDin.'
  return Response.json({ ok: true, mensagem })
}
