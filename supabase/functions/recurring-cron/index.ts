/**
 * Edge Function: recurring-cron
 *
 * Gera expenses para os recurring_templates ativos no modo 'automatico'
 * cujo dia_do_mes já chegou em BRT (UTC-3). Os do modo 'perguntar' nunca
 * viram gasto aqui: quem paga recebe um aviso e responde no app.
 *
 * Agendamento: 0 11 * * *  (11:00 UTC = 08:00 BRT)
 *
 * Idempotência: consulta antes o que já foi gerado no mês. O índice
 * uq_expense_recurring_mes segue como garantia contra corrida (23505 =
 * "pulado"). Não dá para usar upsert: o índice é parcial e por expressão.
 *
 * Multi-tenant: push é enviado separadamente por casal — cada casal
 * recebe apenas a contagem dos seus próprios recorrentes.
 */

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import webpush from 'npm:web-push@3.6.7'
import { avisoDe, deveAvisar, mesAnterior, pendencias, type Conta, type Excecao, type Gasto } from './pendencias.ts'

Deno.serve(async (_req: Request) => {
  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  )

  // ── Dia atual em BRT (UTC-3) ──────────────────────────────
  const agora = new Date()
  const brt   = new Date(agora.getTime() - 3 * 60 * 60 * 1000)

  const diaAtual = brt.getUTCDate()
  const year     = brt.getUTCFullYear()
  const month    = String(brt.getUTCMonth() + 1).padStart(2, '0')

  console.log(`[recurring-cron] iniciando — dia ${diaAtual}, mês ${year}-${month}`)

  // ── Buscar templates ativos cujo dia já chegou este mês ───
  // Usa lte (≤ diaAtual) para ser auto-recuperável:
  // se o cron falhar num dia, na próxima execução ele processa
  // os templates perdidos. O índice único uq_expense_recurring_mes
  // garante idempotência — duplicatas retornam código 23505.
  const { data: templates, error: fetchError } = await supabase
    .from('recurring_templates')
    .select('id, casal_id, pagador_id, categoria_id, valor_centavos, descricao, divisao, split_pagador_pct, dia_do_mes')
    .eq('ativo', true)
    // Sem este filtro, o robô registraria antes de perguntar
    .eq('modo', 'automatico')
    .lte('dia_do_mes', diaAtual)

  if (fetchError) {
    console.error('[recurring-cron] erro ao buscar templates:', fetchError.message)
    return new Response(
      JSON.stringify({ error: fetchError.message }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    )
  }

  const lista = templates ?? []
  console.log(`[recurring-cron] ${lista.length} template(s) para processar`)

  let gerados = 0
  let pulados = 0
  let erros   = 0

  // Rastreia quantos recorrentes foram gerados por casal (para push isolado)
  const geradosPorCasal = new Map<string, number>()

  // ── O que já foi gerado este mês (evita erros 23505 no log) ─
  // Inclui cancelados: o índice único também os considera.
  const ultimoDia = new Date(Date.UTC(year, brt.getUTCMonth() + 1, 0)).getUTCDate()
  const { data: existentes, error: existentesError } = await supabase
    .from('expenses')
    .select('recurring_template_id')
    .in('recurring_template_id', lista.map((t: { id: string }) => t.id))
    .gte('data_compra', `${year}-${month}-01`)
    .lte('data_compra', `${year}-${month}-${ultimoDia}`)

  if (existentesError) {
    // Segue mesmo assim: o índice único impede duplicatas
    console.warn('[recurring-cron] não consultou os já gerados:', existentesError.message)
  }
  const jaGerados = new Set(
    (existentes ?? []).map((e: { recurring_template_id: string }) => e.recurring_template_id)
  )

  // "Não teve este mês" vale mesmo que a conta tenha passado a automática depois
  const { data: puladas, error: puladasError } = await supabase
    .from('contas_mes')
    .select('template_id')
    .in('template_id', lista.map((t: { id: string }) => t.id))
    .eq('competencia', `${year}-${month}-01`)
    .eq('pulada', true)
  if (puladasError) {
    console.error('[recurring-cron] erro ao buscar as puladas:', puladasError.message)
    return new Response(
      JSON.stringify({ error: puladasError.message }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    )
  }
  for (const p of puladas ?? []) jaGerados.add(p.template_id)

  // ── Processar cada template ───────────────────────────────
  for (const t of lista) {
    if (jaGerados.has(t.id)) {
      pulados++
      continue
    }

    // data_compra = dia_do_mes correto no mês atual
    const dia        = String(t.dia_do_mes).padStart(2, '0')
    const dataCompra = `${year}-${month}-${dia}`

    const { error: insertError } = await supabase
      .from('expenses')
      .insert({
        casal_id:              t.casal_id,
        pagador_id:            t.pagador_id,
        categoria_id:          t.categoria_id,
        valor_total_centavos:  t.valor_centavos,
        parcelas:              1,
        divisao:               t.divisao,
        split_pagador_pct:     t.split_pagador_pct ?? null,
        data_compra:           dataCompra,
        descricao:             t.descricao,
        origem:                'recorrente',
        recurring_template_id: t.id,
      })

    if (insertError) {
      if (insertError.code === '23505') {
        // Conflito no índice único — já foi gerado este mês
        pulados++
        console.log(`[recurring-cron] template ${t.id} já gerado este mês — pulado`)
      } else {
        erros++
        console.error(`[recurring-cron] erro ao gerar template ${t.id}:`, insertError.message)
      }
    } else {
      gerados++
      geradosPorCasal.set(t.casal_id, (geradosPorCasal.get(t.casal_id) ?? 0) + 1)
      console.log(`[recurring-cron] template ${t.id} → expense gerado (${dataCompra})`)
    }
  }

  const resumo = { gerados, pulados, erros, diaAtual }
  console.log('[recurring-cron] concluído —', JSON.stringify(resumo))

  // ── Notifica cada casal isoladamente ─────────────────────
  // Cada casal recebe push apenas com a contagem dos SEUS recorrentes.
  if (geradosPorCasal.size > 0) {
    try {
      webpush.setVapidDetails(
        Deno.env.get('VAPID_SUBJECT')!,
        Deno.env.get('NEXT_PUBLIC_VAPID_PUBLIC_KEY')!,
        Deno.env.get('VAPID_PRIVATE_KEY')!
      )

      for (const [casalId, count] of geradosPorCasal) {
        // Busca os user_ids que pertencem a este casal
        const { data: users } = await supabase
          .from('users')
          .select('id')
          .eq('casal_id', casalId)

        if (!users || users.length === 0) continue

        const userIds = users.map((u: { id: string }) => u.id)

        // Busca push_subscriptions apenas dos usuários deste casal
        const { data: subs } = await supabase
          .from('push_subscriptions')
          .select('endpoint, p256dh, auth')
          .in('user_id', userIds)
          .eq('ativo', true)

        if (!subs || subs.length === 0) continue

        const body = count === 1
          ? 'Venceu 1 gasto recorrente hoje. Confira os gastos do mês.'
          : `Venceram ${count} gastos recorrentes hoje. Confira os gastos do mês.`

        const payload = JSON.stringify({
          title: '🔁 Recorrentes do mês',
          body,
          url: '/recorrentes',
        })

        await Promise.allSettled(
          subs.map((sub: { endpoint: string; p256dh: string; auth: string }) =>
            webpush.sendNotification(
              { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
              payload
            ).catch((err: unknown) => {
              const status = (err as { statusCode?: number }).statusCode
              if (status === 410) {
                // Subscription revogada — desativa no banco
                supabase
                  .from('push_subscriptions')
                  .update({ ativo: false })
                  .eq('endpoint', sub.endpoint)
                  .then(() => console.log('[recurring-cron] subscription desativada (410)'))
              }
            })
          )
        )

        console.log(`[recurring-cron] push enviado para casal ${casalId} — ${count} recorrente(s), ${subs.length} subscription(s)`)
      }
    } catch (err) {
      console.error('[recurring-cron] erro ao enviar push:', err)
    }
  }

  try {
    await avisarPendentes(supabase, `${year}-${month}-${String(diaAtual).padStart(2, '0')}`)
  } catch (err) {
    console.error('[recurring-cron] erro ao avisar contas pendentes:', err instanceof Error ? err.message : err)
  }

  return new Response(
    JSON.stringify(resumo),
    { headers: { 'Content-Type': 'application/json' } }
  )
})

/**
 * Avisa quem paga das contas que esperam resposta. Mesmas regras de
 * v_contas_pendentes, mas o service_role ignora a RLS: toda consulta e todo
 * envio são de um casal por vez.
 */
// deno-lint-ignore no-explicit-any
async function avisarPendentes(supabase: any, hoje: string) {
  const { data: contas, error } = await supabase
    .from('recurring_templates')
    .select('id, casal_id, pagador_id, descricao, valor_centavos, dia_do_mes, perguntar_desde')
    .eq('ativo', true)
    .eq('modo', 'perguntar')
  if (error) throw new Error(error.message)

  const porCasal = new Map<string, Conta[]>()
  for (const c of (contas ?? []) as Conta[]) porCasal.set(c.casal_id, [...(porCasal.get(c.casal_id) ?? []), c])
  if (porCasal.size === 0) return

  const { data: ativos, error: ativosError } = await supabase
    .from('casais').select('id').eq('status', 'active').in('id', [...porCasal.keys()])
  if (ativosError) throw new Error(ativosError.message)

  webpush.setVapidDetails(
    Deno.env.get('VAPID_SUBJECT')!,
    Deno.env.get('NEXT_PUBLIC_VAPID_PUBLIC_KEY')!,
    Deno.env.get('VAPID_PRIVATE_KEY')!
  )

  for (const { id: casalId } of ativos ?? []) {
    try {
      const doCasal = porCasal.get(casalId)!
      const [gastos, excecoes] = await Promise.all([
        supabase.from('expenses').select('recurring_template_id, data_compra')
          .eq('casal_id', casalId).eq('cancelado', false)
          .in('recurring_template_id', doCasal.map(c => c.id))
          .gte('data_compra', mesAnterior(hoje)),
        supabase.from('contas_mes').select('template_id, competencia, pulada, perguntar_em, lembretes, updated_at')
          .eq('casal_id', casalId).gte('competencia', mesAnterior(hoje)),
      ])
      if (gastos.error || excecoes.error) throw new Error((gastos.error ?? excecoes.error).message)

      const esperando = pendencias(doCasal, gastos.data as Gasto[], excecoes.data as Excecao[], hoje)
      for (const pagador of new Set(esperando.map(p => p.conta.pagador_id))) {
        const dele = esperando.filter(p => p.conta.pagador_id === pagador)
        // Só interrompe se alguma está na vez de lembrar; aí o aviso conta todas
        const naVez = dele.filter(p => deveAvisar(p, hoje))
        if (naVez.length === 0) continue

        const { data: subs } = await supabase
          .from('push_subscriptions').select('endpoint, p256dh, auth')
          .eq('user_id', pagador).eq('ativo', true)
        if (!subs?.length) continue

        const payload = JSON.stringify({ title: 'Contas', body: avisoDe(dele, hoje), url: '/?agente=contas' })
        const envios = await Promise.all(subs.map(async (sub: { endpoint: string; p256dh: string; auth: string }) => {
          try {
            await webpush.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, payload)
            return true
          } catch (err) {
            if ((err as { statusCode?: number }).statusCode === 410) {
              await supabase.from('push_subscriptions').update({ ativo: false }).eq('endpoint', sub.endpoint)
            }
            return false
          }
        }))
        if (!envios.includes(true)) continue

        // Só estas colunas: "não teve" e "pergunte amanhã" ficam como estão
        const { error: contaError } = await supabase.from('contas_mes').upsert(
          naVez.map(p => ({
            template_id: p.conta.id, competencia: p.competencia, casal_id: casalId,
            lembretes: p.lembretes + 1, updated_at: new Date().toISOString(),
          })),
          { onConflict: 'template_id,competencia' }
        )
        if (contaError) console.error('[recurring-cron] erro ao contar lembretes:', contaError.message)
        console.log(`[recurring-cron] casal ${casalId}: aviso de ${dele.length} conta(s) pendente(s)`)
      }
    } catch (err) {
      // Um casal com erro não impede o aviso dos outros
      console.error(`[recurring-cron] casal ${casalId}:`, err instanceof Error ? err.message : err)
    }
  }
}
