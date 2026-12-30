'use server'

import { z } from 'zod'
import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { getCasal } from '@/lib/supabase/get-casal'
import { getUser } from '@/lib/supabase/get-user'
import { createAdminClient } from '@/lib/supabase/admin'
import { termoDoGasto, veioDoPessoal } from '@/lib/captura/aprender'
import { sinalDeEscopo, type Escopo } from '@/lib/captura/escopo'
import { buscarParecida, type Parecida } from '@/lib/captura/parecida'
import { carregarContexto } from '@/lib/captura/processar'
import { porRegra, type Interpretacao } from '@/lib/captura/regra'
import { dataValidaOuHoje, somarDias } from '@/lib/captura/texto'
import { gerarToken, hashToken } from '@/lib/captura/token'
import { IGUAIS_PARA_OFERECER, iguaisSeguidas } from '@/lib/contas/agrupar'
import { semTabela } from '@/lib/contas/pendentes'
import { REGRAS } from '@/lib/consultor/regras'
import { chaveLoja } from '@/lib/precos/lojas'
import type { RespostaConfirmar } from '@/lib/contas/estado'
import { todayBRTStr } from '@/lib/date'
import type { LinhaLista } from '@/lib/mercado/lista'
import { buscarSaldo } from '@/lib/perguntas/buscar'
import { MAX_AMIGOS, type Racha } from '@/lib/racha/dividir'
import { lerRachaDoBanco } from '@/lib/racha/ler'
import { GRUPOS, MAX_ITENS, textoDaNotinha, UNIDADES, type Correcao } from '@/lib/notinha'

// ── Schemas ───────────────────────────────────────────────────

const NovoGastoSchema = z.object({
  valor_total_centavos: z
    .number()
    .int('Valor deve ser inteiro (centavos)')
    .positive('Valor deve ser maior que zero')
    .max(5_000_000, 'Valor muito alto (máximo R$ 50.000)'),
  categoria_id: z.number().int().positive('Categoria inválida'),
  pagador_apelido: z.string().min(1, 'Pagador obrigatório'),
  parcelas: z.number().int().min(1).max(24).default(1),
  divisao: z.enum(['50_50', 'so_pagador', 'so_outro', 'customizada']).default('50_50'),
  split_pagador_pct: z.number().min(0).max(100).nullable().default(null),
  data_compra: z.string().nullable().default(null),
  descricao: z.string().max(200).nullable().default(null),
})

/** Gasto só de quem registrou: sem pagador nem divisão */
const GastoPessoalSchema = NovoGastoSchema.pick({
  valor_total_centavos: true, categoria_id: true, parcelas: true, data_compra: true, descricao: true,
})

const RecorrenteSchema = z.object({
  categoria_id: z.number().int().positive('Categoria inválida'),
  valor_centavos: z.number().int().positive().max(5_000_000),
  descricao: z.string().min(1, 'Descrição obrigatória para recorrentes').max(200),
  pagador_apelido: z.string().min(1, 'Pagador obrigatório'),
  divisao: z.enum(['50_50', 'so_pagador', 'so_outro', 'customizada']).default('50_50'),
  split_pagador_pct: z.number().min(0).max(100).nullable().default(null),
  dia_do_mes: z.number().int().min(1).max(28),
  /** Ausente = o padrão do banco (novas perguntam) ou, ao editar, como estava */
  modo: z.enum(['automatico', 'perguntar']).optional(),
  /** Ausente = como estava */
  assinatura: z.boolean().optional(),
})

export type NovoGastoInput   = z.infer<typeof NovoGastoSchema>
export type RecorrenteInput  = z.infer<typeof RecorrenteSchema>
export type ActionResult     = { data: { id: string }; error?: never } | { error: string; data?: never }

// ── Helper ────────────────────────────────────────────────────

async function resolverPagadorId(apelido: string) {
  const supabase = createClient()
  const { data, error } = await supabase
    .from('users')
    .select('id')
    .eq('apelido', apelido)
    .single()
  if (error || !data) return null
  return data.id as string
}

// ── Gastos ────────────────────────────────────────────────────

export async function criarGasto(input: NovoGastoInput): Promise<ActionResult> {
  const parsed = NovoGastoSchema.safeParse(input)
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Dados inválidos' }

  const { valor_total_centavos, categoria_id, pagador_apelido, parcelas, divisao, split_pagador_pct, data_compra, descricao } = parsed.data

  if (divisao === 'customizada' && split_pagador_pct === null) {
    return { error: 'Informe o percentual para divisão customizada' }
  }

  const casal = await getCasal()
  if (!casal.casalId || casal.status !== 'active') return { error: 'Nenhum casal ativo.' }

  const pagadorId = await resolverPagadorId(pagador_apelido)
  if (!pagadorId) return { error: 'Usuário não encontrado.' }

  const supabase = createClient()
  const { data, error } = await supabase
    .from('expenses')
    .insert({
      pagador_id: pagadorId,
      categoria_id,
      valor_total_centavos,
      parcelas,
      divisao,
      split_pagador_pct: divisao === 'customizada' ? split_pagador_pct : null,
      data_compra: data_compra ?? todayBRTStr(),
      descricao: descricao || null,
      origem: 'pwa',
      casal_id: casal.casalId,
    })
    .select('id')
    .single()

  if (error) {
    console.error('[criarGasto]', error.message)
    return { error: 'Erro ao salvar gasto. Tente novamente.' }
  }

  revalidatePath('/painel')
  return { data: { id: data.id } }
}


export async function atualizarGasto(id: string, input: NovoGastoInput): Promise<ActionResult> {
  const parsed = NovoGastoSchema.safeParse(input)
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Dados inválidos' }

  const { valor_total_centavos, categoria_id, pagador_apelido, parcelas, divisao, split_pagador_pct, data_compra, descricao } = parsed.data

  if (divisao === 'customizada' && split_pagador_pct === null) {
    return { error: 'Informe o percentual para divisão customizada' }
  }

  const casal = await getCasal()
  if (!casal.casalId || casal.status !== 'active') return { error: 'Nenhum casal ativo.' }

  const pagadorId = await resolverPagadorId(pagador_apelido)
  if (!pagadorId) return { error: 'Usuário não encontrado.' }

  const rachado = await editarRachado(id, parsed.data, pagadorId)
  if (rachado) return rachado

  const supabase = createClient()

  // Cancela o expense atual e cria um novo (recria as installments via trigger)
  const { error: cancelErr } = await supabase
    .from('expenses')
    .update({ cancelado: true })
    .eq('id', id)

  if (cancelErr) return { error: 'Erro ao cancelar gasto original.' }

  const { data, error } = await supabase
    .from('expenses')
    .insert({
      pagador_id: pagadorId,
      categoria_id,
      valor_total_centavos,
      parcelas,
      divisao,
      split_pagador_pct: divisao === 'customizada' ? split_pagador_pct : null,
      data_compra: data_compra ?? todayBRTStr(),
      descricao: descricao || null,
      origem: 'pwa',
      casal_id: casal.casalId,
    })
    .select('id')
    .single()

  if (error) {
    // Reverte o cancelamento se a recriação falhou
    await supabase.from('expenses').update({ cancelado: false }).eq('id', id)
    console.error('[atualizarGasto]', error.message)
    return { error: 'Erro ao salvar alterações. Tente novamente.' }
  }

  revalidatePath('/painel')
  return { data: { id: data.id } }
}

export async function cancelarGasto(id: string): Promise<ActionResult> {
  const supabase = createClient()
  const { error } = await supabase
    .from('expenses')
    .update({ cancelado: true })
    .eq('id', id)

  if (error) {
    console.error('[cancelarGasto]', error.message)
    return { error: 'Erro ao excluir gasto.' }
  }

  revalidatePath('/painel')
  return { data: { id } }
}

const MudarCanceladoSchema = z.object({
  id: z.string().uuid(),
  escopo: z.enum(['casal', 'pessoal']),
  cancelado: z.boolean(),
})

/** Cancela, ou traz de volta, um gasto de "últimos gastos". A RLS diz quem pode. */
export async function mudarCancelado(input: z.infer<typeof MudarCanceladoSchema>): Promise<ActionResult> {
  const parsed = MudarCanceladoSchema.safeParse(input)
  if (!parsed.success) return { error: 'Pedido inválido.' }
  const { id, escopo, cancelado } = parsed.data

  const { data, error } = await createClient()
    .from(escopo === 'pessoal' ? 'gastos_pessoais' : 'expenses')
    .update({ cancelado }).eq('id', id).select('id')
  if (error || !data?.length) {
    if (error) console.error('[mudarCancelado]', error.code)
    // Conta fixa que já foi registrada de novo no mês
    if (error?.code === '23505') return { error: 'Esta conta já foi registrada de novo.' }
    return { error: cancelado ? 'Não consegui cancelar. Tente de novo.' : 'Não consegui desfazer. Tente de novo.' }
  }

  if (escopo === 'casal') {
    revalidatePath('/painel')
    revalidatePath('/gastos')
  }
  return { data: { id } }
}

// ── Capturas (fila "a revisar") ───────────────────────────────

const TextoCapturaSchema = z.string().trim().min(1, 'Escreva o que você gastou.').max(500, 'Texto muito longo.')

const EscopoSchema = z.enum(['casal', 'pessoal'])

const GuardarCapturaSchema = z.object({
  id: z.string().uuid(),
  texto: TextoCapturaSchema,
  data: z.string(),
  /** Ausente só em tela guardada de versão antiga: aí vale o que o texto diz */
  escopo: EscopoSchema.optional(),
})

export type CapturaGuardada = {
  status: 'pendente' | 'confirmada' | 'descartada'
  sugestao: Interpretacao
}

export type AjusteCaptura = {
  escopo: Escopo
  valor_centavos?: number
  pagador_id?: string
  categoria_id?: number
  data_compra?: string
}

/**
 * Sobe um texto da fila do aparelho. O `id` nasce no aparelho: reenviar o mesmo
 * item não duplica nem mexe no que já está gravado. A leitura por regras é
 * refeita aqui, então nada além de id, texto, dia e escopo vem do cliente.
 */
export async function guardarCaptura(
  input: z.infer<typeof GuardarCapturaSchema>,
): Promise<{ data: CapturaGuardada; error?: never } | { error: string; data?: never }> {
  const parsed = GuardarCapturaSchema.safeParse(input)
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Texto inválido.' }
  const { id, texto, data } = parsed.data

  const [user, casal] = await Promise.all([getUser(), getCasal()])
  if (!user || !casal.casalId || casal.status !== 'active') return { error: 'Nenhum casal ativo.' }

  const supabase = createClient()
  // Dia em que a pessoa escreveu (pode ter subido depois, sem internet)
  const hoje = dataValidaOuHoje(data, todayBRTStr())
  const ctx = await carregarContexto(supabase, { casal_id: casal.casalId, criado_por: user.id, texto_original: texto }, hoje)
  if (!ctx) return { error: 'Erro ao guardar. Tente novamente.' }
  const escopo = parsed.data.escopo ?? sinalDeEscopo(texto, ctx.parceiro?.apelido)?.escopo ?? 'casal'

  const { error } = await supabase
    .from('capturas')
    .upsert({
      id,
      casal_id: casal.casalId,
      criado_por: user.id,
      canal: 'app',
      texto_original: texto,
      escopo,
      ...porRegra({ ...ctx, escopo }),
    }, { onConflict: 'id', ignoreDuplicates: true })

  const { data: linha } = error ? { data: null } : await supabase
    .from('capturas')
    .select('status, valor_centavos, categoria_id, pagador_id, data_compra, descricao, interpretado_por')
    .eq('id', id)
    .eq('criado_por', user.id)
    .maybeSingle()

  if (!linha) {
    console.error('[guardarCaptura]', error?.code ?? 'linha não encontrada')
    return { error: 'Erro ao guardar. Tente novamente.' }
  }

  revalidatePath('/painel')
  const { status, ...sugestao } = linha
  return { data: { status, sugestao } }
}

const AjusteSchema = z.object({
  escopo: EscopoSchema,
  valor_centavos: NovoGastoSchema.shape.valor_total_centavos.optional(),
  pagador_id: z.string().uuid().optional(),
  categoria_id: NovoGastoSchema.shape.categoria_id.optional(),
  data_compra: z.string().refine(d => dataValidaOuHoje(d, todayBRTStr()) === d, 'Data inválida.').optional(),
})

/**
 * O que a pessoa mudou no cartão antes de confirmar. Tornar pessoal a captura
 * que o outro criou é recusado pela RLS.
 */
export async function ajustarCaptura(id: string, input: AjusteCaptura): Promise<ActionResult> {
  const parsed = AjusteSchema.safeParse(input)
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Dados inválidos' }

  const supabase = createClient()
  if (parsed.data.pagador_id) {
    // A RLS de users só mostra o casal
    const { data: pessoa } = await supabase.from('users').select('id').eq('id', parsed.data.pagador_id).maybeSingle()
    if (!pessoa) return { error: 'Usuário não encontrado.' }
  }
  if (parsed.data.categoria_id) {
    const { data: existe } = await supabase.from('categories').select('id').eq('id', parsed.data.categoria_id).maybeSingle()
    if (!existe) return { error: 'Categoria não encontrada.' }
  }

  // Passou a ser do casal: a categoria que só esta pessoa ensinou seria uma pista.
  // Sai no mesmo UPDATE que muda o escopo, para o outro nunca a ver.
  let categoria: { categoria_id: number | null } | null = null
  if (parsed.data.escopo === 'casal') {
    const { data: antes, error: falha } = await supabase.from('capturas')
      .select('casal_id, criado_por, texto_original, categoria_id, data_compra')
      .eq('id', id).eq('escopo', 'pessoal').eq('status', 'pendente').maybeSingle()
    const ctx = antes && await carregarContexto(supabase, antes, antes.data_compra)
    if (falha || (antes && !ctx)) return { error: 'Erro ao mudar. Tente novamente.' }
    if (antes && ctx && veioDoPessoal(antes.categoria_id, ctx)) {
      categoria = { categoria_id: porRegra({ ...ctx, escopo: 'casal' }).categoria_id }
    }
  }

  const { data, error } = await supabase
    .from('capturas')
    // A que a pessoa escolheu neste cartão vale; a aprendida, não
    .update({ ...parsed.data, ...(parsed.data.categoria_id === undefined && categoria) })
    .eq('id', id)
    .eq('status', 'pendente')
    .select('id')

  if (error) {
    console.error('[ajustarCaptura]', error.code)
    return { error: 'Erro ao mudar. Tente novamente.' }
  }

  revalidatePath('/painel')
  if (!data || data.length === 0) return { error: 'Esta anotação já foi resolvida.' }
  return { data: { id } }
}

/** O que foi aprendido agora, para o cartão avisar e a pessoa poder desfazer */
export type Aprendido = {
  termo: string
  categoria: string
  pessoal: boolean
  /** Categoria que este termo tinha antes; null = é novo */
  anterior: number | null
}

export type ConfirmarResult = { data: { id: string; aprendido?: Aprendido }; error?: never } | { error: string; data?: never }

/**
 * A pessoa confirmou com outra categoria: da próxima vez já vem certa.
 * Gasto pessoal ensina só para quem corrigiu. Se falhar, o gasto já está salvo.
 */
async function aprenderCategoria(capturaId: string, categoriaId: number, pessoal: boolean): Promise<Aprendido | undefined> {
  const supabase = createClient()
  const [user, { data: captura }] = await Promise.all([
    getUser(),
    supabase.from('capturas').select('casal_id, texto_original, loja, data_compra').eq('id', capturaId).maybeSingle(),
  ])
  if (!user || !captura) return
  const ctx = await carregarContexto(supabase, { ...captura, criado_por: user.id }, captura.data_compra)
  const termo = ctx && termoDoGasto({ texto: captura.texto_original, loja: captura.loja }, ctx)
  const categoria = ctx?.categorias.find(c => c.id === categoriaId)?.nome
  if (!termo || !categoria) return

  const anterior = ctx.aprendizados?.find(a => a.termo === termo && a.pessoal === pessoal)?.categoria_id ?? null
  if (anterior === categoriaId) return
  const { error } = await supabase.rpc('aprender_categoria', {
    p_casal_id: captura.casal_id, p_termo: termo, p_categoria_id: categoriaId, p_pessoal: pessoal,
  })
  if (error) {
    // Só o código: o termo pode ser de um gasto pessoal
    console.error('[aprender]', error.code)
    return
  }
  return { termo, categoria, pessoal, anterior }
}

const EsquecerSchema = z.object({
  termo: z.string().min(3).max(60),
  pessoal: z.boolean(),
  anterior: z.number().int().positive().nullable(),
})

/** "Desfazer" do aviso: volta a categoria de antes, ou esquece o termo. */
export async function esquecerCategoria(input: z.infer<typeof EsquecerSchema>): Promise<ActionResult> {
  const parsed = EsquecerSchema.safeParse(input)
  const [user, casal] = await Promise.all([getUser(), getCasal()])
  if (!parsed.success || !user || !casal.casalId) return { error: 'Pedido inválido.' }
  const { termo, pessoal, anterior } = parsed.data

  const supabase = createClient()
  const apagar = supabase.from('aprendizados').delete().eq('casal_id', casal.casalId).eq('termo', termo)
  const { error } = anterior !== null
    ? await supabase.rpc('aprender_categoria', { p_casal_id: casal.casalId, p_termo: termo, p_categoria_id: anterior, p_pessoal: pessoal })
    : await (pessoal ? apagar.eq('user_id', user.id) : apagar.is('user_id', null))
  if (error) {
    console.error('[esquecerCategoria]', error.code)
    return { error: 'Não consegui desfazer. Tente de novo.' }
  }
  revalidatePath('/config/categorias')
  return { data: { id: termo } }
}

/** Configurações → Categorias → "O que eu aprendi". A RLS só alcança os do casal e os próprios. */
export async function apagarAprendizado(id: string): Promise<ActionResult> {
  const { data, error } = await createClient().from('aprendizados').delete().eq('id', id).select('id')
  if (error || !data.length) {
    if (error) console.error('[apagarAprendizado]', error.code)
    return { error: 'Não consegui apagar. Tente de novo.' }
  }
  revalidatePath('/config/categorias')
  return { data: { id } }
}

/** Gasto pessoal: vai para gastos_pessoais, que só o dono lê. Nada do casal muda. */
export async function confirmarCapturaPessoal(
  id: string, input: z.input<typeof GastoPessoalSchema>, opcoes: { corrigiu?: boolean } = {},
): Promise<ConfirmarResult> {
  const parsed = GastoPessoalSchema.safeParse(input)
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Dados inválidos' }
  const g = parsed.data

  const { data, error } = await createClient().rpc('confirmar_captura_pessoal', {
    p_captura_id: id,
    p_valor_centavos: g.valor_total_centavos,
    p_categoria_id: g.categoria_id,
    p_data_compra: g.data_compra ?? todayBRTStr(),
    p_descricao: g.descricao,
    p_parcelas: g.parcelas,
  })

  if (error) {
    if (error.message.includes('captura_indisponivel')) return { error: 'Esta anotação já foi resolvida.' }
    // Só o código: a mensagem do banco pode trazer dado do gasto
    console.error('[confirmarCapturaPessoal]', error.code)
    return { error: 'Erro ao confirmar gasto. Tente novamente.' }
  }
  const aprendido = opcoes.corrigiu ? await aprenderCategoria(id, g.categoria_id, true).catch(() => undefined) : undefined
  return { data: { id: data as string, aprendido } }
}

/** "Desfazer" do cartão: cancela o gasto que a captura gerou. Repetir não muda nada. */
export async function desfazerCaptura(id: string): Promise<ActionResult> {
  const supabase = createClient()
  const { data: captura, error } = await supabase
    .from('capturas').select('escopo, expense_id').eq('id', id).eq('status', 'confirmada').maybeSingle()

  if (error || !captura) {
    if (error) console.error('[desfazerCaptura]', error.code)
    return { error: 'Não consegui desfazer. Tente de novo.' }
  }

  const { data, error: falha } = captura.escopo === 'pessoal'
    ? await supabase.from('gastos_pessoais').update({ cancelado: true }).eq('captura_id', id).select('id')
    : await supabase.from('expenses').update({ cancelado: true }).eq('id', captura.expense_id).select('id')

  if (falha || !data?.length) {
    if (falha) console.error('[desfazerCaptura]', falha.code)
    return { error: 'Não consegui desfazer. Tente de novo.' }
  }

  if (captura.escopo === 'casal') {
    revalidatePath('/painel')
    revalidatePath('/gastos')
  }
  return { data: { id } }
}

const CorrecaoSchema = z.object({
  loja: z.string().trim().max(80, 'Nome da loja muito longo.').nullable(),
  valor_centavos: NovoGastoSchema.shape.valor_total_centavos,
  data_compra: z.string(),
  itens: z.array(z.object({
    nome_original:  z.string().trim().min(1).max(120),
    nome_padrao:    z.string().trim().min(1, 'Todo item precisa de nome.').max(120),
    grupo:          z.enum(GRUPOS),
    quantidade:     z.number().positive('Quantidade inválida.').lt(1_000_000),
    unidade:        z.enum(UNIDADES),
    valor_centavos: z.number().int().min(0).max(5_000_000),
  })).max(MAX_ITENS),
})

/** "Corrigir" da notinha, antes de confirmar: loja, total, data e a lista inteira de itens. */
export async function corrigirNotinha(id: string, input: Correcao): Promise<ActionResult> {
  const parsed = CorrecaoSchema.safeParse(input)
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Dados inválidos' }
  const { itens, valor_centavos, data_compra } = parsed.data
  const loja = parsed.data.loja || null
  if (dataValidaOuHoje(data_compra, todayBRTStr()) !== data_compra) return { error: 'Data inválida.' }

  // Pela sessão: só passa quem enxerga a captura, e só enquanto não foi resolvida
  const { data, error } = await createClient()
    .from('capturas')
    .update({ loja, valor_centavos, data_compra, texto_original: textoDaNotinha(loja), descricao: loja })
    .eq('id', id)
    .eq('tipo', 'foto')
    .eq('status', 'pendente')
    .select('id')
  if (error) {
    console.error('[corrigirNotinha]', error.code)
    return { error: 'Erro ao corrigir. Tente novamente.' }
  }
  if (!data?.length) return { error: 'Esta notinha já foi resolvida.' }

  if (!await trocarItens(id, itens)) return { error: 'Erro ao corrigir. Tente novamente.' }

  revalidatePath('/painel')
  return { data: { id } }
}

/**
 * captura_itens não tem policy de escrita: quem chama já conferiu a captura pela
 * sessão. Os novos entram antes de os antigos saírem.
 */
async function trocarItens(id: string, itens: Correcao['itens']): Promise<boolean> {
  const admin = createAdminClient()
  const antigos = await admin.from('captura_itens').select('id').eq('captura_id', id)
  const novos = antigos.error || itens.length === 0
    ? antigos
    : await admin.from('captura_itens').insert(itens.map(i => ({ ...i, captura_id: id })))
  let falha = novos.error
  const ids = (antigos.data ?? []).map(i => i.id as string)
  for (let k = 0; !falha && k < ids.length; k += 100) {
    falha = (await admin.from('captura_itens').delete().in('id', ids.slice(k, k + 100))).error
  }
  if (falha) {
    console.error('[trocarItens]', falha.code)
    return false
  }
  return true
}

const AntigaSchema = CorrecaoSchema.extend({ id: z.string().uuid(), escopo: EscopoSchema })

/**
 * Notinha antiga, com a data já conferida pela pessoa: guarda só os preços.
 * Não vira gasto. Repetir o pedido não muda nada.
 */
export async function arquivarNotinha(input: Correcao & { id: string; escopo: Escopo }): Promise<ActionResult> {
  const parsed = AntigaSchema.safeParse(input)
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Dados inválidos' }
  const { id, escopo, itens, valor_centavos, data_compra } = parsed.data
  const loja = parsed.data.loja || null
  if (dataValidaOuHoje(data_compra, todayBRTStr()) !== data_compra) return { error: 'Use uma notinha do último ano, com a data certa.' }
  if (!itens.length) return { error: 'Esta notinha está sem itens.' }

  const FALHA = 'Não consegui guardar. Tente de novo.'
  const [user, casal] = await Promise.all([getUser(), getCasal()])
  if (!user || !casal.casalId || casal.status !== 'active') return { error: 'Nenhum casal ativo.' }
  const supabase = createClient()
  const minha = () => supabase.from('capturas').select('status').eq('id', id).eq('criado_por', user.id).eq('tipo', 'foto').maybeSingle()
  const [{ data: nota, error }, iguais] = await Promise.all([
    minha(),
    supabase.from('capturas').select('loja').eq('casal_id', casal.casalId).eq('escopo', escopo).neq('id', id)
      .in('status', ['confirmada', 'arquivada']).eq('data_compra', data_compra).eq('valor_centavos', valor_centavos),
  ])
  if (error || iguais.error) {
    console.error('[arquivarNotinha]', (error ?? iguais.error)!.code)
    return { error: FALHA }
  }
  if (nota?.status === 'arquivada') return { data: { id } }
  if (!nota || nota.status === 'confirmada') return { error: 'Esta notinha já foi resolvida.' }
  // Lida duas vezes, ela contaria em dobro na cesta do mês
  if (iguais.data.some(i => chaveLoja(i.loja ?? '') === chaveLoja(loja ?? ''))) return { error: 'Esta notinha já está guardada.' }

  if (!await trocarItens(id, itens)) return { error: FALHA }
  // A função só arquiva o que está pendente. Pessoal até lá: o outro não vê a passagem
  const preparar = await supabase.from('capturas').update({
    loja, valor_centavos, data_compra, texto_original: textoDaNotinha(loja), descricao: loja, escopo: 'pessoal', status: 'pendente', resolvido_em: null,
  }).eq('id', id).eq('criado_por', user.id).in('status', ['descartada', 'pendente']).select('id')
  const arquivar = preparar.error || !preparar.data.length ? null : await supabase.rpc('arquivar_notinha', { p_captura_id: id })
  const partilhar = arquivar && !arquivar.error && escopo === 'casal'
    ? await supabase.from('capturas').update({ escopo }).eq('id', id).eq('status', 'arquivada').select('id') : null
  const falha = preparar.error ?? arquivar?.error ?? partilhar?.error
  if (falha || !arquivar) {
    if (falha) console.error('[arquivarNotinha]', falha.code)
    // Volta ao começo: nada pendente, e tentar de novo refaz tudo
    await supabase.from('capturas').update({ status: 'descartada', escopo: 'pessoal', resolvido_em: new Date().toISOString() })
      .eq('id', id).eq('criado_por', user.id).in('status', ['pendente', 'arquivada'])
    return { error: FALHA }
  }
  return { data: { id } }
}

const LojasSchema = z.object({ de: z.string().trim().min(1).max(80), para: z.string().trim().min(1).max(80), escopo: EscopoSchema })

/** A pessoa disse que duas lojas são a mesma: as notinhas da primeira passam a usar o nome da segunda. */
export async function unirLojas(input: { de: string; para: string; escopo: Escopo }): Promise<ActionResult> {
  const parsed = LojasSchema.safeParse(input)
  if (!parsed.success) return { error: 'Dados inválidos' }
  const { de, para, escopo } = parsed.data
  const [user, casal] = await Promise.all([getUser(), getCasal()])
  if (!user || !casal.casalId || casal.status !== 'active') return { error: 'Nenhum casal ativo.' }

  const supabase = createClient()
  let q = supabase.from('capturas').select('loja').eq('casal_id', casal.casalId).eq('escopo', escopo)
    .in('status', ['confirmada', 'arquivada']).not('loja', 'is', null)
  if (escopo === 'pessoal') q = q.eq('criado_por', user.id)
  const { data, error } = await q
  // Todas as grafias da mesma loja
  const nomes = Array.from(new Set((data ?? []).map(c => c.loja as string))).filter(l => chaveLoja(l) === chaveLoja(de))
  let u = supabase.from('capturas').update({ loja: para }).eq('casal_id', casal.casalId).eq('escopo', escopo)
    .in('status', ['confirmada', 'arquivada']).in('loja', nomes)
  if (escopo === 'pessoal') u = u.eq('criado_por', user.id)
  const falha = error ?? (nomes.length ? (await u).error : null)
  if (falha) {
    console.error('[unirLojas]', falha.code)
    return { error: 'Não consegui juntar as lojas. Tente de novo.' }
  }
  return { data: { id: para } }
}

export type OpcoesConfirmar = {
  /** false = pergunta antes se já houver compra igual no casal */
  mesmoAssim: boolean
  /** A pessoa trocou a categoria sugerida */
  corrigiu?: boolean
}

export async function confirmarCaptura(
  id: string, input: NovoGastoInput, { mesmoAssim, corrigiu }: OpcoesConfirmar,
): Promise<(ConfirmarResult & { parecida?: never }) | { parecida: Parecida; data?: never; error?: never }> {
  const parsed = NovoGastoSchema.safeParse(input)
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Dados inválidos' }
  const g = parsed.data

  if (g.divisao === 'customizada' && g.split_pagador_pct === null) {
    return { error: 'Informe o percentual para divisão customizada' }
  }

  const casal = await getCasal()
  if (!casal.casalId || casal.status !== 'active') return { error: 'Nenhum casal ativo.' }

  const pagadorId = await resolverPagadorId(g.pagador_apelido)
  if (!pagadorId) return { error: 'Usuário não encontrado.' }

  const supabase = createClient()
  const dataCompra = g.data_compra ?? todayBRTStr()
  if (!mesmoAssim) {
    // Só enquanto espera: se a resposta anterior se perdeu, a compra igual seria ela mesma
    const [user, { data: captura }] = await Promise.all([
      getUser(),
      supabase.from('capturas').select('tipo, captura_itens(id)').eq('id', id).eq('escopo', 'casal').eq('status', 'pendente').maybeSingle(),
    ])
    const parecida = user && captura && await buscarParecida(supabase, {
      casalId: casal.casalId, eu: user.id, capturaId: id, valor_centavos: g.valor_total_centavos,
      categoria_id: g.categoria_id, data_compra: dataCompra, notinha: captura.captura_itens.length > 0,
    })
    if (parecida) return { parecida }
  }

  // RPC atômica: cria o gasto e fecha a captura juntos (sem gasto em dobro)
  const { data, error } = await supabase.rpc('confirmar_captura', {
    p_captura_id: id,
    p_valor_centavos: g.valor_total_centavos,
    p_categoria_id: g.categoria_id,
    p_pagador_id: pagadorId,
    p_data_compra: dataCompra,
    p_descricao: g.descricao,
    p_parcelas: g.parcelas,
    p_divisao: g.divisao,
    p_split_pagador_pct: g.divisao === 'customizada' ? g.split_pagador_pct : null,
  })

  if (error) {
    if (error.message.includes('captura_indisponivel')) {
      revalidatePath('/painel')
      return { error: 'Esta anotação já foi resolvida.' }
    }
    console.error('[confirmarCaptura]', error.message)
    return { error: 'Erro ao confirmar gasto. Tente novamente.' }
  }

  revalidatePath('/painel')
  revalidatePath('/gastos')
  const aprendido = corrigiu ? await aprenderCategoria(id, g.categoria_id, false).catch(() => undefined) : undefined
  return { data: { id: data as string, aprendido } }
}

/**
 * Notinha de uma compra que já estava anotada: os itens vão para a anotação
 * que gerou o gasto, e esta é descartada. O valor registrado não muda.
 */
export async function juntarNotinha(id: string, alvo: string): Promise<ActionResult> {
  const casal = await getCasal()
  if (!casal.casalId || casal.status !== 'active') return { error: 'Nenhum casal ativo.' }

  const supabase = createClient()
  const { data: destino, error: falha } = await supabase.from('capturas')
    .select('id, loja, captura_itens(id), expenses(cancelado)')
    .eq('id', alvo).eq('casal_id', casal.casalId).eq('escopo', 'casal').eq('status', 'confirmada').maybeSingle()
  if (falha) {
    console.error('[juntarNotinha]', falha.code)
    return { error: 'Não consegui juntar. Tente de novo.' }
  }
  const gasto = destino && ([] as { cancelado: boolean }[]).concat(destino.expenses ?? [])[0]
  if (!destino || destino.captura_itens.length > 0 || !gasto || gasto.cancelado) {
    return { error: 'O outro gasto mudou. Confira de novo.' }
  }

  // Descarta primeiro: quem conseguir fechar a captura é o único a mover os itens
  const { data, error } = await supabase.from('capturas')
    .update({ status: 'descartada', resolvido_em: new Date().toISOString() })
    .eq('id', id).eq('casal_id', casal.casalId).eq('escopo', 'casal').eq('status', 'pendente').select('loja')
  if (error || !data.length) {
    if (error) console.error('[juntarNotinha]', error.code)
    return { error: error ? 'Não consegui juntar. Tente de novo.' : 'Esta anotação já foi resolvida.' }
  }

  // captura_itens não tem policy de escrita: a sessão já conferiu as duas capturas
  const { error: itens } = await createAdminClient().from('captura_itens').update({ captura_id: alvo }).eq('captura_id', id)
  if (itens) {
    console.error('[juntarNotinha] itens:', itens.code)
    await supabase.from('capturas').update({ status: 'pendente', resolvido_em: null }).eq('id', id).eq('status', 'descartada')
    return { error: 'Não consegui juntar. Tente de novo.' }
  }
  if (!destino.loja && data[0].loja) await supabase.from('capturas').update({ loja: data[0].loja }).eq('id', alvo)

  revalidatePath('/painel')
  return { data: { id: alvo } }
}

export async function descartarCaptura(id: string): Promise<ActionResult> {
  const supabase = createClient()
  const { data, error } = await supabase
    .from('capturas')
    .update({ status: 'descartada', resolvido_em: new Date().toISOString() })
    .eq('id', id)
    .eq('status', 'pendente')
    .select('id')

  if (error) {
    console.error('[descartarCaptura]', error.message)
    return { error: 'Erro ao descartar. Tente novamente.' }
  }

  revalidatePath('/painel')
  if (!data || data.length === 0) return { error: 'Esta anotação já foi resolvida.' }
  return { data: { id } }
}

/** Gera o código do Atalho do iPhone e revoga o anterior. Devolvido uma única vez. */
export async function gerarTokenAtalho(): Promise<{ token: string; error?: never } | { error: string; token?: never }> {
  const [user, casal] = await Promise.all([getUser(), getCasal()])
  if (!user || !casal.casalId || casal.status !== 'active') return { error: 'Nenhum casal ativo.' }

  // captura_tokens só é acessível via service_role; filtrado pelo usuário verificado
  const admin = createAdminClient()
  const { error: revogarErr } = await admin
    .from('captura_tokens')
    .update({ revogado_em: new Date().toISOString() })
    .eq('user_id', user.id)
    .is('revogado_em', null)

  if (revogarErr) {
    console.error('[gerarTokenAtalho] revogar:', revogarErr.message)
    return { error: 'Erro ao gerar código. Tente novamente.' }
  }

  const token = gerarToken()
  const { error } = await admin
    .from('captura_tokens')
    .insert({ user_id: user.id, token_hash: hashToken(token) })

  if (error) {
    console.error('[gerarTokenAtalho] inserir:', error.message)
    return { error: 'Erro ao gerar código. Tente novamente.' }
  }

  // Sem revalidatePath: recarregar a tela apagaria o código antes de copiar
  return { token }
}

// ── Recorrentes ───────────────────────────────────────────────

/** `assinatura` é da migração 055: sem ela, a conta é salva sem a marca */
const semColuna = (erro: { code?: string } | null) => erro?.code === 'PGRST204'

export async function criarRecorrente(input: RecorrenteInput): Promise<ActionResult> {
  const parsed = RecorrenteSchema.safeParse(input)
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Dados inválidos' }

  const { categoria_id, valor_centavos, descricao, pagador_apelido, divisao, split_pagador_pct, dia_do_mes, modo, assinatura } = parsed.data

  if (divisao === 'customizada' && split_pagador_pct === null) {
    return { error: 'Informe o percentual para divisão customizada' }
  }

  const casal = await getCasal()
  if (!casal.casalId || casal.status !== 'active') return { error: 'Nenhum casal ativo.' }

  const pagadorId = await resolverPagadorId(pagador_apelido)
  if (!pagadorId) return { error: 'Usuário não encontrado.' }

  const supabase = createClient()
  const inserir = (marca: { assinatura?: boolean }) => supabase
    .from('recurring_templates')
    .insert({
      pagador_id: pagadorId,
      categoria_id,
      valor_centavos,
      descricao,
      divisao,
      split_pagador_pct: divisao === 'customizada' ? split_pagador_pct : null,
      dia_do_mes,
      ...(modo && { modo }),
      ...marca,
      casal_id: casal.casalId,
    })
    .select('id')
    .single()

  let { data, error } = await inserir({ assinatura })
  if (semColuna(error)) ({ data, error } = await inserir({}))

  if (error || !data) {
    console.error('[criarRecorrente]', error?.message)
    return { error: 'Erro ao salvar recorrente. Tente novamente.' }
  }

  revalidatePath('/recorrentes')
  return { data: { id: data.id } }
}

export async function editarRecorrente(id: string, input: RecorrenteInput): Promise<ActionResult> {
  const parsed = RecorrenteSchema.safeParse(input)
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Dados inválidos' }

  const { categoria_id, valor_centavos, descricao, pagador_apelido, divisao, split_pagador_pct, dia_do_mes, modo, assinatura } = parsed.data

  const pagadorId = await resolverPagadorId(pagador_apelido)
  if (!pagadorId) return { error: 'Usuário não encontrado.' }

  const supabase = createClient()
  const salvar = (marca: { assinatura?: boolean }) => supabase
    .from('recurring_templates')
    .update({
      pagador_id: pagadorId,
      categoria_id,
      valor_centavos,
      descricao,
      divisao,
      split_pagador_pct: divisao === 'customizada' ? split_pagador_pct : null,
      dia_do_mes,
      ...(modo && { modo }),
      ...marca,
    })
    .eq('id', id)

  let { error } = await salvar({ assinatura })
  if (semColuna(error)) ({ error } = await salvar({}))

  if (error) {
    console.error('[editarRecorrente]', error.message)
    return { error: 'Erro ao editar recorrente.' }
  }

  revalidatePath('/recorrentes')
  return { data: { id } }
}

export async function toggleRecorrente(id: string, ativo: boolean): Promise<ActionResult> {
  const supabase = createClient()
  const { error } = await supabase
    .from('recurring_templates')
    .update({ ativo })
    .eq('id', id)

  if (error) return { error: 'Erro ao atualizar recorrente.' }

  revalidatePath('/recorrentes')
  return { data: { id } }
}

export async function removerRecorrente(id: string): Promise<ActionResult> {
  const supabase = createClient()
  const { error } = await supabase
    .from('recurring_templates')
    .delete()
    .eq('id', id)

  if (error) return { error: 'Erro ao remover recorrente.' }

  revalidatePath('/recorrentes')
  return { data: { id } }
}

// ── Acertos (transferências) ──────────────────────────────────

const AcertoSchema = z.object({
  de_apelido:     z.string().min(1, 'Pagador obrigatório'),
  para_apelido:   z.string().min(1, 'Recebedor obrigatório'),
  valor_centavos: z.number().int().positive().max(5_000_000),
  data:           z.string().date(),
  nota:           z.string().max(200).nullable().default(null),
}).refine(d => d.de_apelido !== d.para_apelido, {
  message: 'De e Para não podem ser a mesma pessoa',
})

export type AcertoInput = z.infer<typeof AcertoSchema>

// ── Metas de gasto ───────────────────────────────────────────

export async function salvarMeta(
  categoriaId: number,
  valorCentavos: number,
  mes: number,
  ano: number,
): Promise<ActionResult> {
  const casal = await getCasal()
  if (!casal.casalId || casal.status !== 'active') return { error: 'Nenhum casal ativo.' }

  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()

  // Upsert sem .single() — com RLS + update-on-conflict, PostgREST pode
  // não retornar a row, fazendo .single() lançar exceção. Usamos .select()
  // normal e pegamos o primeiro elemento (ou null se vazio).
  const { data, error } = await supabase
    .from('spending_goals')
    .upsert(
      { categoria_id: categoriaId, valor_centavos: valorCentavos, mes, ano, created_by: user?.id ?? null, casal_id: casal.casalId },
      { onConflict: 'categoria_id,mes,ano' },
    )
    .select('id')

  if (error) {
    console.error('[salvarMeta]', error.message)
    return { error: 'Erro ao salvar meta. Tente novamente.' }
  }

  revalidatePath('/metas')
  revalidatePath('/resumo')
  return { data: { id: data?.[0]?.id ?? null } }
}

// ── Tema ─────────────────────────────────────────────────────

export async function updateTema(tema: 'light' | 'dark'): Promise<ActionResult> {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user?.email) return { error: 'Usuário não autenticado.' }

  const { error } = await supabase
    .from('users')
    .update({ tema })
    .eq('email', user.email)

  if (error) {
    console.error('[updateTema]', error.message)
    return { error: 'Erro ao salvar preferência de tema.' }
  }

  revalidatePath('/', 'layout')
  return { data: { id: 'tema' } }
}

export async function removerMeta(categoriaId: number, mes: number, ano: number): Promise<ActionResult> {
  const supabase = createClient()
  const { error } = await supabase
    .from('spending_goals')
    .delete()
    .eq('categoria_id', categoriaId)
    .eq('mes', mes)
    .eq('ano', ano)

  if (error) {
    console.error('[removerMeta]', error.message)
    return { error: 'Erro ao remover meta.' }
  }

  revalidatePath('/metas')
  revalidatePath('/resumo')
  return { data: { id: `${categoriaId}-${mes}-${ano}` } }
}

export async function copiarMetasMesAnterior(mes: number, ano: number): Promise<ActionResult> {
  const casal = await getCasal()
  if (!casal.casalId || casal.status !== 'active') return { error: 'Nenhum casal ativo.' }

  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()

  // Calcular mês anterior
  const mesAnt = mes === 1 ? 12 : mes - 1
  const anoAnt = mes === 1 ? ano - 1 : ano

  // Buscar metas do mês anterior
  const { data: metasAnt, error: errBusca } = await supabase
    .from('spending_goals')
    .select('categoria_id, valor_centavos')
    .eq('mes', mesAnt)
    .eq('ano', anoAnt)

  if (errBusca) return { error: 'Erro ao buscar metas anteriores.' }
  if (!metasAnt || metasAnt.length === 0) return { error: 'Nenhuma meta no mês anterior.' }

  // Upsert todas no mês atual
  const rows = (metasAnt as { categoria_id: number; valor_centavos: number }[]).map(m => ({
    categoria_id: m.categoria_id,
    valor_centavos: m.valor_centavos,
    mes,
    ano,
    created_by: user?.id ?? null,
    casal_id: casal.casalId,
  }))

  const { error: errUpsert } = await supabase
    .from('spending_goals')
    .upsert(rows, { onConflict: 'categoria_id,mes,ano' })

  if (errUpsert) {
    console.error('[copiarMetasMesAnterior]', errUpsert.message)
    return { error: 'Erro ao copiar metas.' }
  }

  revalidatePath('/metas')
  revalidatePath('/resumo')
  return { data: { id: `copied-${mesAnt}-${anoAnt}` } }
}

// ── Acerto (transfer) ────────────────────────────────────────

export async function registrarAcerto(input: {
  de_apelido:     string
  para_apelido:   string
  valor_centavos: number
  data:           string
  nota:           string | null
}): Promise<ActionResult> {
  const { de_apelido, para_apelido, valor_centavos, data, nota } = input

  if (valor_centavos <= 0) return { error: 'Valor deve ser maior que zero.' }

  const casal = await getCasal()
  if (!casal.casalId || casal.status !== 'active') return { error: 'Nenhum casal ativo.' }

  const [deId, paraId] = await Promise.all([
    resolverPagadorId(de_apelido),
    resolverPagadorId(para_apelido),
  ])

  if (!deId)   return { error: `Usuário "${de_apelido}" não encontrado.` }
  if (!paraId) return { error: `Usuário "${para_apelido}" não encontrado.` }

  const supabase = createClient()
  const { data: inserted, error } = await supabase
    .from('transfers')
    .insert({ de_id: deId, para_id: paraId, valor_centavos, data, nota: nota || null, casal_id: casal.casalId })
    .select('id')
    .single()

  if (error) {
    console.error('[registrarAcerto]', error.message)
    return { error: 'Erro ao registrar acerto.' }
  }

  revalidatePath('/painel')
  revalidatePath('/acerto')
  return { data: { id: inserted.id } }
}

const AcertarSaldoSchema = z.object({
  valor_centavos: z.number().int().positive('Confira o valor.').max(5_000_000, 'Valor muito alto (máximo R$ 50.000)'),
  /** A dívida que estava na tela quando a pessoa confirmou */
  visto: z.object({ valor: z.number().int().positive(), devedorId: z.string().uuid() }),
})

/**
 * "Já fiz o PIX": registra só se a dívida ainda é a que a pessoa viu. Assim,
 * um pedido repetido ou o outro ter registrado antes não gera dois acertos.
 */
export async function acertarSaldo(input: z.infer<typeof AcertarSaldoSchema>): Promise<ActionResult> {
  const parsed = AcertarSaldoSchema.safeParse(input)
  if (!parsed.success) return { error: parsed.error.issues[0].message }
  const { valor_centavos, visto } = parsed.data

  const { divida } = await buscarSaldo(createClient())
  if (divida?.valor !== visto.valor || divida.devedorId !== visto.devedorId) {
    return { error: 'O saldo mudou. Confira de novo antes de registrar.' }
  }
  return registrarAcerto({
    de_apelido: divida.devedorApelido, para_apelido: divida.credorApelido, valor_centavos, data: todayBRTStr(), nota: null,
  })
}

// ── Rebalancear recorrentes ───────────────────────────────────

/**
 * Transfere os templates selecionados para o novo pagador.
 * "Transferir" = atualizar pagador_id nos recurring_templates indicados.
 */
export async function rebalancearRecorrentes(
  templateIds: string[],
  novoPagadorId: string,
): Promise<{ error?: string }> {
  if (templateIds.length === 0) return {}

  const casal = await getCasal()
  if (!casal.casalId || casal.status !== 'active') return { error: 'Nenhum casal ativo.' }

  const supabase = createClient()
  const { error } = await supabase
    .from('recurring_templates')
    .update({ pagador_id: novoPagadorId })
    .in('id', templateIds)

  if (error) {
    console.error('[rebalancearRecorrentes]', error.message)
    return { error: 'Erro ao rebalancear recorrentes. Tente novamente.' }
  }

  revalidatePath('/recorrentes')
  revalidatePath('/painel')
  return {}
}

// ── Casal ────────────────────────────────────────────────────

export async function renomearCasal(nome: string): Promise<{ error?: string }> {
  const nomeTrimmed = nome.trim().slice(0, 50)

  const casal = await getCasal()
  if (!casal.casalId || casal.status !== 'active') return { error: 'Nenhum casal ativo.' }

  const supabase = createClient()
  const { error } = await supabase
    .from('casais')
    .update({ nome: nomeTrimmed || null })
    .eq('id', casal.casalId)

  if (error) return { error: 'Erro ao salvar. Tente novamente.' }

  revalidatePath('/config/casal')
  return {}
}

// ── Categorias do casal ──────────────────────────────────────
// O casal é dono das próprias linhas de categoria (RLS: is_casal_member).
// Desativar preserva o histórico; some apenas dos formulários de entrada.

const CategoriaCasalSchema = z.object({
  nome:  z.string().trim().min(1, 'Nome obrigatório').max(30, 'Nome muito longo (máx. 30).'),
  emoji: z.string().trim().min(1, 'Emoji obrigatório').max(8),
})

/** Revalida todas as telas que listam categorias. */
function revalidarCategorias() {
  revalidatePath('/config/categorias')
  revalidatePath('/painel')
  revalidatePath('/metas')
  revalidatePath('/gastos')
  revalidatePath('/recorrentes')
  revalidatePath('/resumo')
}

export async function criarCategoria(nome: string, emoji: string): Promise<{ error?: string }> {
  const parsed = CategoriaCasalSchema.safeParse({ nome, emoji })
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Dados inválidos.' }

  const casal = await getCasal()
  if (!casal.casalId || casal.status !== 'active') return { error: 'Nenhum casal ativo.' }

  const supabase = createClient()

  // Próxima ordem = maior ordem do casal + 1
  const { data: last } = await supabase
    .from('categories')
    .select('ordem')
    .eq('casal_id', casal.casalId)
    .order('ordem', { ascending: false })
    .limit(1)
    .maybeSingle()

  const proximaOrdem = ((last as { ordem: number } | null)?.ordem ?? 0) + 1

  const { error } = await supabase
    .from('categories')
    .insert({
      nome:     parsed.data.nome,
      emoji:    parsed.data.emoji,
      aliases:  [],
      ordem:    proximaOrdem,
      ativo:    true,
      casal_id: casal.casalId,
      padrao:   false,   // categoria do casal — nome e ícone editáveis
    })

  if (error) {
    if (error.code === '23505') return { error: 'Já existe uma categoria com esse nome.' }
    console.error('[criarCategoria]', error.message)
    return { error: 'Erro ao criar categoria. Tente novamente.' }
  }

  revalidarCategorias()
  return {}
}

export async function toggleCategoria(id: number, ativo: boolean): Promise<{ error?: string }> {
  const casal = await getCasal()
  if (!casal.casalId || casal.status !== 'active') return { error: 'Nenhum casal ativo.' }

  const supabase = createClient()
  const { error } = await supabase
    .from('categories')
    .update({ ativo })
    .eq('id', id)
    .eq('casal_id', casal.casalId)

  if (error) {
    console.error('[toggleCategoria]', error.message)
    return { error: 'Erro ao atualizar categoria.' }
  }

  revalidarCategorias()
  return {}
}

export async function editarCategoria(id: number, nome: string, emoji: string): Promise<{ error?: string }> {
  const parsed = CategoriaCasalSchema.safeParse({ nome, emoji })
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Dados inválidos.' }

  const casal = await getCasal()
  if (!casal.casalId || casal.status !== 'active') return { error: 'Nenhum casal ativo.' }

  const supabase = createClient()
  // Só categorias do casal (padrao=false) podem ser editadas.
  // As padrão têm ícone imutável.
  const { data: updated, error } = await supabase
    .from('categories')
    .update({ nome: parsed.data.nome, emoji: parsed.data.emoji })
    .eq('id', id)
    .eq('casal_id', casal.casalId)
    .eq('padrao', false)
    .select('id')

  if (error) {
    if (error.code === '23505') return { error: 'Já existe uma categoria com esse nome.' }
    console.error('[editarCategoria]', error.message)
    return { error: 'Erro ao salvar categoria.' }
  }
  if (!updated || updated.length === 0) {
    return { error: 'Categoria padrão não pode ser editada.' }
  }

  revalidarCategorias()
  return {}
}

// ── Lançamentos de um mês passado (drill-down do gráfico) ────

export type GastoMesItem = {
  installment_valor: number
  data_competencia:  string
  expense_id:        string
  descricao:         string | null
  pagador_apelido:   string
  categoria_id:      number
  categoria_nome:    string
  categoria_emoji:   string
}

/** Lançamentos individuais (variável + recorrente) de um mês.
 *  Usado pelo modal do gráfico "Últimos 6 meses" para meses que não
 *  estão carregados na página (só o mês corrente vem no ResumoData). */
export async function getGastosDoMes(
  mesStr: string,
): Promise<{ data?: GastoMesItem[]; error?: string }> {
  const casal = await getCasal()
  if (!casal.casalId || casal.status !== 'active') return { error: 'Nenhum casal ativo.' }

  if (!/^\d{4}-\d{2}-01$/.test(mesStr)) return { error: 'Mês inválido.' }
  const [ano, mes] = mesStr.split('-').map(Number)
  const start   = `${ano}-${String(mes).padStart(2, '0')}-01`
  const lastDay = new Date(ano, mes, 0).getDate()
  const end     = `${ano}-${String(mes).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`

  const supabase = createClient()
  // RLS filtra por casal via expenses. Mesma fonte do gráfico (var + recorrente).
  const { data, error } = await supabase
    .from('expense_installments')
    .select('valor_centavos, data_competencia, expenses!inner(id, descricao, cancelado, origem, pagador:users!expenses_pagador_id_fkey(apelido), categoria:categories(id, nome, emoji))')
    .gte('data_competencia', start)
    .lte('data_competencia', end)
    .eq('expenses.cancelado', false)
    .in('expenses.origem', ['pwa', 'recorrente'])
    .order('data_competencia', { ascending: false })

  if (error) {
    console.error('[getGastosDoMes]', error.message)
    return { error: 'Erro ao carregar os gastos do mês.' }
  }

  const items: GastoMesItem[] = ((data ?? []) as any[]).flatMap(row => {
    const exp = row.expenses
    if (!exp) return []
    const pag = Array.isArray(exp.pagador)   ? exp.pagador[0]   : exp.pagador
    const cat = Array.isArray(exp.categoria) ? exp.categoria[0] : exp.categoria
    if (!cat) return []
    return [{
      installment_valor: row.valor_centavos,
      data_competencia:  row.data_competencia,
      expense_id:        exp.id,
      descricao:         exp.descricao ?? null,
      pagador_apelido:   pag?.apelido ?? '?',
      categoria_id:      cat.id,
      categoria_nome:    cat.nome,
      categoria_emoji:   cat.emoji,
    }]
  })

  return { data: items }
}

// ── Lista de compras (051) ────────────────────────────────────
// Sempre do casal. Só a tela do assistente mostra a lista, e ela busca pela
// rota: não há página para revalidar.

const ItemListaSchema = z.object({
  id:         z.string().uuid(),
  nome:       z.string().trim().min(1, 'Diga o nome do item.').max(80, 'Nome muito longo.'),
  quantidade: z.number().positive('Quantidade inválida.').max(9999, 'Quantidade inválida.'),
  unidade:    z.enum(UNIDADES),
  grupo:      z.enum(GRUPOS),
  origem:     z.enum(['manual', 'sugestao']),
})

/** Devolve o id que vale: pode ser o do item igual que o outro já tinha pedido. */
export async function adicionarItemLista(input: z.infer<typeof ItemListaSchema>): Promise<ActionResult> {
  const parsed = ItemListaSchema.safeParse(input)
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Item inválido.' }
  const i = parsed.data

  const casal = await getCasal()
  if (!casal.casalId || casal.status !== 'active') return { error: 'Nenhum casal ativo.' }

  const { data, error } = await createClient().rpc('adicionar_item_lista', {
    p_id: i.id, p_casal_id: casal.casalId, p_nome: i.nome, p_quantidade: i.quantidade,
    p_unidade: i.unidade, p_grupo: i.grupo, p_origem: i.origem,
  })
  if (error) throw new Error(`[adicionarItemLista] ${error.code}`)
  return { data: { id: data as string } }
}

const MudancaListaSchema = z.object({
  id:         z.string().uuid(),
  status:     z.enum(['falta', 'carrinho', 'removido']).optional(),
  quantidade: ItemListaSchema.shape.quantidade.optional(),
  /** Há quantos ms a pessoa tocou: pode ter ficado sem internet */
  ha:         z.number().min(0),
})

const COLUNAS_LISTA = 'id, nome, chave, quantidade, unidade, grupo, status, origem, criado_por'

/**
 * Marca, desmarca, remove ou muda a quantidade. Vale a última mudança: se o
 * outro mexeu depois do toque, fica a dele, e a linha devolvida mostra isso.
 */
export async function mudarItemLista(
  input: z.infer<typeof MudancaListaSchema>,
): Promise<{ data: LinhaLista | null; error?: never } | { error: string; data?: never }> {
  const parsed = MudancaListaSchema.safeParse(input)
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Mudança inválida.' }
  const { id, ha, ...mudanca } = parsed.data
  const user = await getUser()
  if (!user) return { error: 'Entre de novo.' }

  const supabase = createClient()
  if (Object.keys(mudanca).length > 0) {
    const tocou = new Date(Math.max(0, Date.now() - ha)).toISOString()
    const { error } = await supabase
      .from('lista_itens')
      .update(mudanca)
      .eq('id', id)
      // Comprado não reabre
      .in('status', ['falta', 'carrinho', 'removido'])
      // As próprias mudanças sobem em ordem: não competem entre si
      .or(`updated_at.lte."${tocou}",alterado_por.eq.${user.id},and(alterado_por.is.null,criado_por.eq.${user.id})`)
    // 23505: ao desfazer, já havia outro item aberto com o mesmo nome
    if (error && error.code !== '23505') throw new Error(`[mudarItemLista] ${error.code}`)
  }

  const { data, error } = await supabase.from('lista_itens').select(COLUNAS_LISTA).eq('id', id).maybeSingle()
  if (error) throw new Error(`[mudarItemLista] ler ${error.code}`)
  return { data: data as LinhaLista | null }
}

const FecharCompraSchema = z.object({
  ids:        z.array(z.string().uuid()).max(500),
  data:       z.string(),
  captura_id: z.string().uuid().nullable(),
})

/** "Terminei a compra". Repetir não muda nada: só fecha o que está aberto. */
export async function fecharCompra(
  input: z.infer<typeof FecharCompraSchema>,
): Promise<{ data: { fechados: number }; error?: never } | { error: string; data?: never }> {
  const parsed = FecharCompraSchema.safeParse(input)
  if (!parsed.success) return { error: 'Compra inválida.' }
  const { ids, data, captura_id } = parsed.data

  const casal = await getCasal()
  if (!casal.casalId || casal.status !== 'active') return { error: 'Nenhum casal ativo.' }

  const { data: fechados, error } = await createClient().rpc('fechar_compra', {
    p_casal_id: casal.casalId, p_item_ids: ids, p_data: dataValidaOuHoje(data, todayBRTStr()), p_captura_id: captura_id,
  })
  if (error?.message.includes('captura_invalida')) return { error: 'Esta notinha não fecha a lista do casal.' }
  if (error) throw new Error(`[fecharCompra] ${error.code}`)
  return { data: { fechados: fechados as number } }
}

// ── Contas que perguntam antes (054) ──────────────────────────

const ContaSchema = z.object({
  template_id: z.string().uuid(),
  competencia: z.string().regex(/^\d{4}-\d{2}-01$/),
})

const revalidarContas = () => { revalidatePath('/painel'); revalidatePath('/recorrentes') }

const ConfirmarContaSchema = ContaSchema.extend({
  valor_centavos: z.number().int().positive('Informe o valor.').max(5_000_000, 'Valor muito alto (máximo R$ 50.000)'),
})

/** Registra a conta com o valor real. O banco impede que os dois registrem a mesma. */
export async function confirmarConta(
  input: z.infer<typeof ConfirmarContaSchema>,
): Promise<{ data: RespostaConfirmar; error?: never } | { error: string; data?: never }> {
  const parsed = ConfirmarContaSchema.safeParse(input)
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Conta inválida.' }
  const { template_id, competencia, valor_centavos } = parsed.data
  const casal = await getCasal()
  if (!casal.casalId || casal.status !== 'active') return { error: 'Nenhum casal ativo.' }

  const supabase = createClient()
  const { data: id, error } = await supabase.rpc('confirmar_conta', {
    p_template_id: template_id, p_competencia: competencia, p_valor_centavos: valor_centavos,
  })
  if (error?.message.includes('conta_ja_registrada')) {
    const { data } = await supabase.from('expenses').select('valor_total_centavos')
      .eq('recurring_template_id', template_id).eq('cancelado', false)
      .gte('data_compra', competencia).lte('data_compra', somarDias(competencia, 27)).limit(1)
    revalidarContas()
    return { data: { jaRegistrada: true, valor: data?.[0]?.valor_total_centavos ?? null } }
  }
  if (error?.message.includes('conta_indisponivel')) return { error: 'Esta conta foi removida.' }
  if (error) throw new Error(`[confirmarConta] ${error.code}`)

  revalidarContas()
  return { data: { id: id as string, oferecer: await vemSempreIgual(template_id) } }
}

/** Três confirmações seguidas com o mesmo valor, contadas desde que a conta passou a perguntar. */
async function vemSempreIgual(template_id: string): Promise<boolean> {
  const supabase = createClient()
  const { data: t } = await supabase.from('recurring_templates').select('perguntar_desde').eq('id', template_id).maybeSingle()
  if (!t) return false
  const { data } = await supabase.from('expenses').select('valor_total_centavos')
    .eq('recurring_template_id', template_id).eq('cancelado', false).gte('data_compra', t.perguntar_desde)
    .order('data_compra', { ascending: false }).limit(IGUAIS_PARA_OFERECER + 1)
  return iguaisSeguidas((data ?? []).map(e => e.valor_total_centavos)) === IGUAIS_PARA_OFERECER
}

const DesfazerContaSchema = z.object({
  template_id:    z.string().uuid(),
  gasto_id:       z.string().uuid(),
  valor_anterior: z.number().int().positive().max(5_000_000),
})

/** Cancela o gasto; a conta volta a ser perguntada, com o valor que tinha antes. */
export async function desfazerConta(input: z.infer<typeof DesfazerContaSchema>): Promise<ActionResult> {
  const parsed = DesfazerContaSchema.safeParse(input)
  if (!parsed.success) return { error: 'Conta inválida.' }
  const { template_id, gasto_id, valor_anterior } = parsed.data

  const supabase = createClient()
  const { data, error } = await supabase.from('expenses').update({ cancelado: true })
    .eq('id', gasto_id).eq('recurring_template_id', template_id).select('valor_total_centavos')
  if (error) throw new Error(`[desfazerConta] ${error.code}`)
  if (!data.length) return { error: 'Este gasto não existe mais.' }

  // Um valor digitado errado não pode virar a sugestão. Se alguém já editou a conta, fica a edição.
  const { error: erroValor } = await supabase.from('recurring_templates').update({ valor_centavos: valor_anterior })
    .eq('id', template_id).eq('valor_centavos', data[0].valor_total_centavos)
  if (erroValor) console.error('[desfazerConta] valor:', erroValor.code)

  revalidarContas()
  return { data: { id: gasto_id } }
}

const AdiarContaSchema = ContaSchema.extend({
  /** nunca = não teve este mês; hoje = desfaz e volta a perguntar */
  quando: z.enum(['amanha', 'nunca', 'hoje']),
})

export async function adiarConta(input: z.infer<typeof AdiarContaSchema>): Promise<ActionResult> {
  const parsed = AdiarContaSchema.safeParse(input)
  if (!parsed.success) return { error: 'Conta inválida.' }
  const { template_id, competencia, quando } = parsed.data
  const casal = await getCasal()
  if (!casal.casalId || casal.status !== 'active') return { error: 'Nenhum casal ativo.' }

  const { error } = await createClient().rpc('adiar_conta', {
    p_template_id: template_id, p_competencia: competencia,
    p_perguntar_em: quando === 'nunca' ? null : somarDias(todayBRTStr(), quando === 'amanha' ? 1 : 0),
  })
  if (error?.message.includes('conta_indisponivel')) return { error: 'Esta conta foi removida.' }
  if (error) throw new Error(`[adiarConta] ${error.code}`)
  revalidarContas()
  return { data: { id: template_id } }
}

const ModoContaSchema = z.object({ template_id: z.string().uuid(), modo: z.enum(['automatico', 'perguntar']) })

export async function mudarModoConta(input: z.infer<typeof ModoContaSchema>): Promise<ActionResult> {
  const parsed = ModoContaSchema.safeParse(input)
  if (!parsed.success) return { error: 'Conta inválida.' }
  const { template_id, modo } = parsed.data
  const { data, error } = await createClient().from('recurring_templates').update({ modo }).eq('id', template_id).select('id')
  if (error) throw new Error(`[mudarModoConta] ${error.code}`)
  if (!data.length) return { error: 'Esta conta foi removida.' }
  revalidarContas()
  return { data: { id: template_id } }
}

// ── Assinaturas ───────────────────────────────────────────────

const PausarSchema = z.object({ id: z.string().uuid(), ativo: z.boolean() })

/** "Não usamos mais": o DinDin para de registrar. Não cancela nada no serviço. */
export async function pausarAssinatura(input: z.infer<typeof PausarSchema>): Promise<ActionResult> {
  const parsed = PausarSchema.safeParse(input)
  if (!parsed.success) return { error: 'Assinatura inválida.' }
  const { id, ativo } = parsed.data
  const { data, error } = await createClient().from('recurring_templates')
    .update({ ativo }).eq('id', id).eq('assinatura', true).select('id')
  if (error) throw new Error(`[pausarAssinatura] ${error.code}`)
  if (!data.length) return { error: 'Esta conta foi removida.' }
  revalidarContas()
  return { data: { id } }
}

/** Terminou a revisão: vale para todas, e a próxima é em 90 dias. */
export async function concluirRevisao(): Promise<ActionResult> {
  const casal = await getCasal()
  if (!casal.casalId || casal.status !== 'active') return { error: 'Nenhum casal ativo.' }
  const { error } = await createClient().from('recurring_templates')
    .update({ revisada_em: todayBRTStr() }).eq('casal_id', casal.casalId).eq('assinatura', true)
  if (error) throw new Error(`[concluirRevisao] ${error.code}`)
  return { data: { id: casal.casalId } }
}

// ── Rachar com amigos ─────────────────────────────────────────

const PlanoRachaSchema = z.object({
  titulo: z.string().trim().min(1, 'Dê um nome ao racha.').max(60, 'Nome longo demais.'),
  pessoas: z.array(z.object({
    nome: z.string().trim().min(1, 'Falta o nome de um amigo.').max(40, 'Nome longo demais.'),
    valor_centavos: z.number().int().positive('A parte de cada amigo precisa ser maior que zero.').max(5_000_000),
  })).min(1, 'Diga com quantos amigos.').max(MAX_AMIGOS, `São no máximo ${MAX_AMIGOS} amigos.`),
  lembrar: z.union([z.literal(3), z.literal(7)]).nullable(),
  divisao: z.enum(['50_50', 'so_pagador', 'so_outro']).optional(),
})
const RacharSchema = z.object({
  /** O gasto que nasceu desta captura, ou o próprio gasto */
  captura_id: z.string().uuid().optional(),
  gasto_id: z.string().uuid().optional(),
  escopo: z.enum(['casal', 'pessoal']),
  plano: PlanoRachaSchema,
}).refine(p => !!p.captura_id !== !!p.gasto_id)

export type RachaResult = { data: Racha | null; error?: never } | { error: string; data?: never }

const ERROS_RACHA: Record<string, string> = {
  gasto_indisponivel:      'Este gasto não está mais registrado.',
  gasto_parcelado:         'Compra parcelada ainda não dá para rachar.',
  pessoas_invalidas:       'Confira os amigos e os valores.',
  soma_maior_que_a_compra: 'Os amigos não podem pagar a compra inteira.',
  ja_recebeu:              'Alguém já pagou. Volte o pagamento antes de desfazer.',
  racha_indisponivel:      'Este racha foi desfeito.',
}

/** Só o código vai para o log: a mensagem pode trazer nome ou valor */
function erroDoRacha(onde: string, erro: { code: string; message: string }): { error: string } {
  const conhecido = Object.keys(ERROS_RACHA).find(k => erro.message.includes(k))
  if (conhecido) return { error: ERROS_RACHA[conhecido] }
  console.error(`[${onde}]`, erro.code)
  return { error: 'Não consegui agora. Tente de novo.' }
}

function revalidarRacha() {
  revalidatePath('/painel')
  revalidatePath('/gastos')
}

/**
 * Deixa no gasto só a parte de casa; a dos amigos vira "a receber" de quem pagou.
 * Repetir devolve o racha que já existe: a primeira resposta pode ter se perdido.
 */
export async function racharGasto(input: z.input<typeof RacharSchema>): Promise<RachaResult> {
  const parsed = RacharSchema.safeParse(input)
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Pedido inválido.' }
  const { captura_id, escopo, plano } = parsed.data
  const db = createClient()

  let gasto = parsed.data.gasto_id
  if (captura_id) {
    const { data, error } = escopo === 'pessoal'
      ? await db.from('gastos_pessoais').select('id').eq('captura_id', captura_id).maybeSingle()
      : await db.from('capturas').select('id:expense_id').eq('id', captura_id).eq('escopo', 'casal').maybeSingle()
    if (error) return erroDoRacha('racharGasto', error)
    gasto = (data as unknown as { id: string | null } | null)?.id ?? undefined
  }
  if (!gasto) return { error: ERROS_RACHA.gasto_indisponivel }

  // Só um dos dois participou: a parte de casa é só dessa pessoa
  let voltar: { divisao: string; split_pagador_pct: number | null } | null = null
  if (escopo === 'casal' && plano.divisao) {
    const antes = await db.from('expenses').select('divisao, split_pagador_pct').eq('id', gasto).maybeSingle()
    if (antes.error) return erroDoRacha('racharGasto', antes.error)
    if (antes.data && antes.data.divisao !== plano.divisao) {
      voltar = antes.data
      const { error } = await db.from('expenses').update({ divisao: plano.divisao, split_pagador_pct: null }).eq('id', gasto)
      if (error) return erroDoRacha('racharGasto', error)
    }
  }

  const { data: id, error } = await db.rpc('rachar_gasto', {
    p_escopo: escopo, p_gasto_id: gasto, p_titulo: plano.titulo, p_pessoas: plano.pessoas,
    p_cobrar_em: plano.lembrar && somarDias(todayBRTStr(), plano.lembrar),
  })
  let rachaId = id as string | null
  if (error) {
    if (voltar) await db.from('expenses').update(voltar).eq('id', gasto)
    if (!error.message.includes('ja_rachado')) return erroDoRacha('racharGasto', error)
    const { data } = await db.from('rachas').select('id').eq(escopo === 'casal' ? 'expense_id' : 'gasto_pessoal_id', gasto).maybeSingle()
    rachaId = data?.id ?? null
  }
  revalidarRacha()
  const racha = rachaId && await lerRachaDoBanco(db, rachaId)
  return racha ? { data: racha } : { error: 'Não consegui agora. Tente de novo.' }
}

/** "Certo" do cartão com racha: registra o gasto inteiro e, em seguida, racha. */
export async function confirmarERachar(
  id: string, escopo: Escopo, gasto: NovoGastoInput, opcoes: OpcoesConfirmar, plano: z.input<typeof PlanoRachaSchema>,
): Promise<Awaited<ReturnType<typeof confirmarCaptura>> & { racha?: RachaResult }> {
  const r = escopo === 'pessoal' ? await confirmarCapturaPessoal(id, gasto, opcoes) : await confirmarCaptura(id, gasto, opcoes)
  if (!r.data) return r
  // O gasto já está registrado: se rachar falhar, ele fica inteiro e a pessoa tenta de novo
  const racha = await racharGasto({ escopo, gasto_id: r.data.id, plano })
    .catch((): RachaResult => ({ error: 'Não consegui agora. Tente de novo.' }))
  return { ...r, racha }
}

const MarcarRachaSchema = z.object({
  racha_id: z.string().uuid(),
  pessoas: z.array(z.string().uuid()).min(1).max(MAX_AMIGOS),
  status: z.enum(['falta', 'pago', 'perdoado']),
})

/** Pagou, não vai pagar, ou desfazer. Quem não vai pagar volta para o gasto. */
export async function marcarRacha(input: z.infer<typeof MarcarRachaSchema>): Promise<RachaResult> {
  const parsed = MarcarRachaSchema.safeParse(input)
  if (!parsed.success) return { error: 'Pedido inválido.' }
  const { racha_id, pessoas, status } = parsed.data
  const db = createClient()
  for (const p_pessoa_id of pessoas) {
    // Repetir não muda nada: se parar no meio, tocar de novo completa
    const { error } = await db.rpc('marcar_racha_pessoa', { p_pessoa_id, p_status: status })
    if (error) return erroDoRacha('marcarRacha', error)
  }
  revalidarRacha()
  return { data: await lerRachaDoBanco(db, racha_id) }
}

const LembrarRachaSchema = z.object({ racha_id: z.string().uuid(), dias: z.union([z.literal(3), z.literal(7)]).nullable() })

export async function lembrarRacha(input: z.infer<typeof LembrarRachaSchema>): Promise<RachaResult> {
  const parsed = LembrarRachaSchema.safeParse(input)
  if (!parsed.success) return { error: 'Pedido inválido.' }
  const { racha_id, dias } = parsed.data
  const db = createClient()
  const { error } = await db.rpc('lembrar_racha', { p_racha_id: racha_id, p_cobrar_em: dias && somarDias(todayBRTStr(), dias) })
  if (error) return erroDoRacha('lembrarRacha', error)
  return { data: await lerRachaDoBanco(db, racha_id) }
}

/** O gasto volta ao valor da compra inteira. Recusado se alguém já pagou. */
export async function desfazerRacha(input: { racha_id: string }): Promise<RachaResult> {
  const id = z.string().uuid().safeParse(input.racha_id)
  if (!id.success) return { error: 'Pedido inválido.' }
  const { error } = await createClient().rpc('desfazer_racha', { p_racha_id: id.data })
  // Já desfeito: a resposta anterior pode ter se perdido
  if (error && !error.message.includes('racha_indisponivel')) return erroDoRacha('desfazerRacha', error)
  revalidarRacha()
  return { data: null }
}

/**
 * Gasto rachado não troca de valor, de quem pagou nem de dia: o "a receber" é
 * de quem pagou, e as parcelas não mudam pela sessão. null = não é rachado.
 */
async function editarRachado(id: string, novo: z.infer<typeof NovoGastoSchema>, pagadorId: string): Promise<ActionResult | null> {
  const db = createClient()
  const { data: racha, error } = await db.from('rachas').select('id').eq('expense_id', id).maybeSingle()
  // 056 ainda não aplicada: não há racha nenhum
  if (error && !semTabela(error)) return { error: 'Erro ao salvar alterações. Tente novamente.' }
  if (!racha) return null

  const { data: atual } = await db.from('expenses').select('valor_total_centavos, pagador_id, data_compra').eq('id', id).maybeSingle()
  if (!atual) return { error: 'Erro ao salvar alterações. Tente novamente.' }
  if (novo.valor_total_centavos !== atual.valor_total_centavos || pagadorId !== atual.pagador_id || novo.parcelas !== 1) {
    return { error: 'Este gasto foi rachado. Desfaça o racha para mudar o valor.' }
  }
  if (novo.data_compra && novo.data_compra !== atual.data_compra) {
    return { error: 'Este gasto foi rachado. Desfaça o racha para mudar a data.' }
  }
  // No próprio gasto: recriar, como nos outros, soltaria o racha
  const { data, error: falha } = await db.from('expenses').update({
    categoria_id: novo.categoria_id, descricao: novo.descricao || null, divisao: novo.divisao,
    split_pagador_pct: novo.divisao === 'customizada' ? novo.split_pagador_pct : null,
  }).eq('id', id).select('id')
  if (falha || !data?.length) {
    if (falha) console.error('[editarRachado]', falha.code)
    return { error: 'Erro ao salvar alterações. Tente novamente.' }
  }
  revalidarRacha()
  return { data: { id } }
}

// ── Juízo: limites do "Só meu" e conselhos ───────────────────

const SalvarLimiteSchema = z.object({
  /** null = limite geral do espaço */
  categoria_id: z.number().int().positive().nullable(),
  valor_centavos: z.number().int().positive().max(5_000_000),
})

/** Só esta pessoa lê (RLS). Nada do casal muda, então nenhuma tela é refeita. */
export async function salvarLimite(input: z.infer<typeof SalvarLimiteSchema>): Promise<ActionResult> {
  const parsed = SalvarLimiteSchema.safeParse(input)
  if (!parsed.success) return { error: 'Escreva um valor válido.' }
  const { categoria_id, valor_centavos } = parsed.data
  const user = await getUser()
  if (!user) return { error: 'Usuário não autenticado.' }
  const db = createClient()
  if (categoria_id !== null) {
    const { data } = await db.from('categories').select('id').eq('id', categoria_id).eq('ativo', true).maybeSingle()
    if (!data) return { error: 'Esta categoria não existe mais.' }
  }

  // Os índices únicos são parciais: sem upsert, muda o que existe ou cria
  const mudar = () => {
    const q = db.from('limites_pessoais').update({ valor_centavos, updated_at: new Date().toISOString() }).eq('user_id', user.id)
    return (categoria_id === null ? q.is('categoria_id', null) : q.eq('categoria_id', categoria_id)).select('id')
  }
  let r = await mudar()
  if (!r.error && !r.data.length) {
    r = await db.from('limites_pessoais').insert({ user_id: user.id, categoria_id, valor_centavos }).select('id')
    // Dois toques ao mesmo tempo: o outro criou primeiro
    if (r.error?.code === '23505') r = await mudar()
  }
  if (r.error || !r.data.length) {
    console.error('[salvarLimite]', r.error?.code)
    return { error: 'Não consegui salvar o limite. Tente de novo.' }
  }
  return { data: { id: r.data[0].id } }
}

const ConselhoSchema = z.object({ regra: z.enum(REGRAS), alvo: z.string().max(80), escopo: z.enum(['casal', 'pessoal']) })

/** Marca que este foi o conselho do mês. false = não ficou registrado: não mostrar. */
export async function registrarConselho(input: z.infer<typeof ConselhoSchema>): Promise<boolean> {
  const parsed = ConselhoSchema.safeParse(input)
  const [casal, user] = await Promise.all([getCasal(), getUser()])
  if (!parsed.success || !user || !casal.casalId || casal.status !== 'active') return false
  const { regra, alvo, escopo } = parsed.data
  const { error } = await createClient().from('conselhos').insert({
    casal_id: casal.casalId, user_id: escopo === 'pessoal' ? user.id : null, mes: `${todayBRTStr().slice(0, 7)}-01`, regra, alvo,
  })
  // 23505: a outra pessoa abriu ao mesmo tempo, e é o mesmo conselho
  if (error && error.code !== '23505') console.error('[registrarConselho]', error.code)
  return !error || error.code === '23505'
}

const ResponderConselhoSchema = ConselhoSchema.extend({
  resposta: z.enum(['aceito', 'recusado']),
  /** Só ao aceitar um ajuste de teto: o valor que a pessoa conferiu */
  teto: z.object({ valor_centavos: z.number().int().positive().max(5_000_000), mes: z.string().regex(/^20\d\d-(?:0[1-9]|1[0-2])-01$/) }).optional(),
})

/** "Mudar o teto", já conferido, ou "Agora não". Recusado não volta por 3 meses. */
export async function responderConselho(input: z.infer<typeof ResponderConselhoSchema>): Promise<ActionResult> {
  const parsed = ResponderConselhoSchema.safeParse(input)
  if (!parsed.success) return { error: 'Escreva um valor válido.' }
  const { regra, alvo, escopo, resposta, teto } = parsed.data
  const [casal, user] = await Promise.all([getCasal(), getUser()])
  if (!user || !casal.casalId || casal.status !== 'active') return { error: 'Nenhum casal ativo.' }

  if (resposta === 'aceito' && teto) {
    const categoria = Number(alvo)
    if (!Number.isInteger(categoria) || categoria < 0) return { error: 'Pedido inválido.' }
    const [ano, mes] = teto.mes.split('-').map(Number)
    // 0 é o limite geral de "Só meu"
    const r = escopo === 'pessoal' ? await salvarLimite({ categoria_id: categoria || null, valor_centavos: teto.valor_centavos })
      : await salvarMeta(categoria, teto.valor_centavos, mes, ano)
    if (r.error !== undefined) return r
  }

  const db = createClient()
  const q = db.from('conselhos').update({ resposta, respondido_por: user.id })
    .eq('casal_id', casal.casalId).eq('mes', `${todayBRTStr().slice(0, 7)}-01`).eq('regra', regra).eq('alvo', alvo).is('resposta', null)
  const { error } = await (escopo === 'casal' ? q.is('user_id', null) : q.eq('user_id', user.id))
  if (error) {
    console.error('[responderConselho]', error.code)
    // O teto já mudou: só o registro da resposta falhou
    if (!teto) return { error: 'Não consegui agora. Tente de novo.' }
  }
  return { data: { id: alvo } }
}
