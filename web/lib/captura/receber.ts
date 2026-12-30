import { randomUUID } from 'crypto'
import { z } from 'zod'
import { createClient } from '../supabase/server'
import { getUser } from '../supabase/get-user'
import { getCasal } from '../supabase/get-casal'
import { todayBRTStr } from '../date'
import type { AgenteId } from '../agentes/registro'
import type { Arquivo } from '../llm/gemini'
import type { ItemNota } from '../notinha'
import type { Campo } from '../cartao'
import { contarEnvios, LIMITE_BYTES, LIMITE_DIA, tipoDoConteudo, type TipoArquivo } from './arquivo'
import { duvidaDe } from './audio'
import type { Escopo } from './escopo'
import { carregarContexto, idDaParte } from './processar'
import type { ContextoCaptura, Interpretacao } from './regra'
import { MAX_GASTOS } from './escopo'
import { dataValidaOuHoje } from './texto'

/** Cada gasto lido, no formato que a fila do aparelho guarda */
export type GastoDoArquivo = {
  id: string
  texto: string
  escopo: Escopo
  duvida: boolean
  sugestao: Interpretacao
  loja: string | null
  itens: ItemNota[]
}

export type RespostaArquivo =
  | { gastos: GastoDoArquivo[]; mensagem: string }
  /** Era a resposta de "Quanto foi?": completa a anotação que já existe */
  | { resposta: string }
  /** Não era gasto (item da lista, pergunta): a conversa resolve com o texto */
  | { fala: string }

/** Notinha antiga lida: nada aparece em lugar nenhum até a pessoa conferir a data */
export type NotaAntiga = {
  id: string
  loja: string | null
  /** null = não estava legível, ou não é do último ano */
  data: string | null
  valor_centavos: number
  itens: ItemNota[]
}

export type Envio = {
  db: ReturnType<typeof createClient>
  id: string
  casalId: string
  usuario: string
  escopo: Escopo
  /** O que faltava no cartão que perguntava. null = não havia pergunta */
  respondendo: Campo[] | null
  /** Há um cartão na conversa: "na verdade foi 45" pode ser sobre ele */
  corrigir: boolean
  /** Aba aberta ao gravar. Ausente em versão anterior do app: tudo é gasto */
  agente: AgenteId | null
  antiga: boolean
  arquivo: Arquivo
  ctx: ContextoCaptura
  /** Hora da reserva: os gastos do mesmo envio repetem, para contar como um */
  criadoEm: string
}

const CAMPOS: Campo[] = ['valor', 'categoria', 'pagador', 'data']

const Campos = z.object({
  id: z.string().uuid(),
  usuario: z.string().uuid(),
  data: z.string(),
  escopo: z.enum(['casal', 'pessoal']),
  // '1' = versão anterior do app, que só perguntava o valor
  respondendo: z.string().max(60).optional(),
  agente: z.enum(['dindin', 'contas', 'mercado', 'precos']).optional(),
  antiga: z.literal('1').optional(),
})

/** Texto da linha enquanto o arquivo não foi lido */
const RESERVA = 'Arquivo não lido'

/** `tentar`: mandar o mesmo arquivo de novo pode resolver. */
export const recusar = (status: number, erro: string, tentar = false) => Response.json({ erro, tentar }, { status })

const COLUNAS = 'id, texto_original, escopo, status, created_at, loja, valor_centavos, categoria_id, pagador_id, data_compra, descricao, interpretado_por, captura_itens(nome_original, nome_padrao, grupo, quantidade, unidade, valor_centavos)'

/**
 * Confere sessão, dono, tamanho, tipo e limite do dia, e reserva a linha.
 *
 * A reserva entra ANTES da IA, já descartada e pessoal: leitura que falha
 * também conta no limite, e nada aparece para o outro. O arquivo fica só na
 * memória deste pedido; nunca é gravado.
 */
export async function receberArquivo(request: Request, tipo: TipoArquivo): Promise<Envio | Response> {
  const user = await getUser()
  if (!user) return recusar(401, 'Entre de novo.')

  const grande = tipo === 'audio' ? 'Áudio longo demais. Grave até 2 minutos.' : 'Foto grande demais. Tire outra.'
  if (Number(request.headers.get('content-length') ?? 0) > LIMITE_BYTES[tipo] + 10_000) return recusar(413, grande)

  const form = await request.formData().catch(() => null)
  const campos = Campos.safeParse(Object.fromEntries(['id', 'usuario', 'data', 'escopo', 'respondendo', 'agente', 'antiga'].map(k => [k, form?.get(k) ?? undefined])))
  const bruto = form?.get('arquivo')
  if (!campos.success || !bruto || typeof bruto === 'string') return recusar(422, 'Pedido inválido.')
  const { id, usuario, data, escopo, respondendo, agente, antiga } = campos.data
  if (usuario !== user.id) return recusar(409, 'Outra conta.')

  if (bruto.size > LIMITE_BYTES[tipo]) return recusar(413, grande)
  const bytes = Buffer.from(await bruto.arrayBuffer())
  const mime = tipoDoConteudo(bytes, tipo)
  if (!mime) return recusar(422, tipo === 'audio' ? 'Não consigo ler este tipo de áudio. Pode digitar?' : 'Isto não parece uma foto. Tire outra.')

  const casal = await getCasal()
  if (!casal.casalId || casal.status !== 'active') return recusar(422, 'Nenhum casal ativo.')

  const db = createClient()
  const hoje = dataValidaOuHoje(data, todayBRTStr())
  const [ctx, antes] = await Promise.all([
    carregarContexto(db, { casal_id: casal.casalId, criado_por: user.id, texto_original: '' }, hoje),
    db.from('capturas').select(COLUNAS).in('id', partesDe(id)).eq('criado_por', user.id).eq('tipo', tipo),
  ])
  if (!ctx || antes.error) {
    if (antes.error) console.error('[arquivo] antes:', antes.error.code)
    return recusar(503, 'Não consegui ler agora. Tente de novo.', true)
  }

  // A resposta anterior se perdeu no caminho: devolve o que já foi lido, sem gastar outra leitura
  const linhas = antes.data as unknown as LinhaLida[]
  const principal = linhas.find(l => l.id === id)
  if (principal && principal.texto_original !== RESERVA) {
    if (antiga) return Response.json(notaAntiga(principal, hoje))
    const gastos = linhas.filter(l => l.status === 'pendente')
      .sort((a, b) => partesDe(id).indexOf(a.id) - partesDe(id).indexOf(b.id))
      .map(l => gastoDaLinha(l, ctx.parceiro?.apelido))
    return Response.json({ gastos, mensagem: linhas.map(l => l.texto_original).join(', ') } satisfies RespostaArquivo)
  }

  const reserva = await db.from('capturas').insert({
    // Repetir o mesmo id ainda é outra leitura, e conta
    id: principal ? randomUUID() : id,
    casal_id: casal.casalId, criado_por: user.id, canal: 'app', tipo,
    escopo: 'pessoal', status: 'descartada', texto_original: RESERVA,
    data_compra: hoje, resolvido_em: new Date().toISOString(),
  }).select('created_at').single()
  if (reserva.error) {
    console.error('[arquivo] reserva:', reserva.error.code)
    return recusar(503, 'Não consegui ler agora. Tente de novo.', true)
  }

  // Depois de reservar: dois envios ao mesmo tempo não passam juntos do limite
  const { data: deHoje, error } = await db.from('capturas').select('created_at')
    .eq('criado_por', user.id).eq('tipo', tipo).gte('created_at', `${todayBRTStr()}T00:00:00-03:00`)
  if (error) return recusar(503, 'Não consegui ler agora. Tente de novo.', true)
  if (contarEnvios(deHoje) > LIMITE_DIA[tipo]) {
    return recusar(429, `Você chegou ao limite de ${LIMITE_DIA[tipo]} ${tipo === 'audio' ? 'áudios' : 'fotos'} por dia. Pode digitar?`)
  }

  return {
    db, id, casalId: casal.casalId, usuario: user.id, escopo, antiga: !!antiga,
    respondendo: !respondendo ? null : respondendo === '1' ? ['valor'] : CAMPOS.filter(c => respondendo.split(',').includes(c)), corrigir: !!respondendo?.split(',').includes('corrigir'), agente: agente ?? null,
    arquivo: { mime, base64: bytes.toString('base64') }, ctx,
    criadoEm: principal?.created_at ?? reserva.data.created_at,
  }
}

type LinhaLida = Interpretacao & {
  id: string; texto_original: string; escopo: Escopo; status: string; created_at: string
  loja: string | null; captura_itens: ItemNota[] | null
}

function gastoDaLinha(l: LinhaLida, apelido?: string): GastoDoArquivo {
  const { valor_centavos, categoria_id, pagador_id, data_compra, descricao, interpretado_por } = l
  return {
    id: l.id, texto: l.texto_original, escopo: l.escopo, duvida: duvidaDe(l.texto_original, l.escopo, apelido),
    sugestao: { valor_centavos, categoria_id, pagador_id, data_compra, descricao, interpretado_por },
    loja: l.loja, itens: l.captura_itens ?? [],
  }
}

/** Sem data legível a leitura grava hoje, e uma notinha antiga não é de hoje: a pessoa informa. */
const notaAntiga = (l: Pick<LinhaLida, 'id' | 'loja' | 'data_compra' | 'valor_centavos' | 'captura_itens'>, hoje: string): NotaAntiga => ({
  id: l.id, loja: l.loja, data: l.data_compra === hoje ? null : l.data_compra, valor_centavos: l.valor_centavos ?? 0, itens: l.captura_itens ?? [],
})

/**
 * Guarda o que foi lido sem tirar a linha de descartada e pessoal: se a pessoa
 * desistir na conferência, não sobra gasto pendente para ninguém.
 */
export async function guardarAntiga(envio: Envio, lida: Omit<GastoDoArquivo, 'id' | 'escopo' | 'duvida'>): Promise<NotaAntiga | null> {
  const { data, error } = await envio.db.from('capturas')
    .update({ ...lida.sugestao, texto_original: lida.texto, loja: lida.loja })
    .eq('id', envio.id).eq('criado_por', envio.usuario).eq('texto_original', RESERVA).select('id')
  if (error || !data?.length) {
    console.error('[arquivo] antiga:', error?.code ?? 'linha não encontrada')
    return null
  }
  return notaAntiga({ id: envio.id, loja: lida.loja, ...lida.sugestao, captura_itens: lida.itens }, envio.ctx.hoje)
}

const partesDe = (id: string) => Array.from({ length: MAX_GASTOS }, (_, k) => (k === 0 ? id : idDaParte(id, k)))

/**
 * Grava o que foi lido. O escopo já está decidido, e texto e escopo entram no
 * mesmo UPDATE: a linha nunca fica visível ao outro antes da hora.
 */
export async function salvarLidos(
  envio: Envio, lidos: Omit<GastoDoArquivo, 'id'>[],
): Promise<GastoDoArquivo[] | null> {
  const ids = partesDe(envio.id)
  const gastos = lidos.map((g, k) => ({ ...g, id: ids[k] }))
  const linha = (g: GastoDoArquivo) => ({
    ...g.sugestao, texto_original: g.texto, escopo: g.escopo, loja: g.loja, status: 'pendente', resolvido_em: null,
  })
  const [primeiro, ...outros] = gastos

  if (outros.length > 0) {
    const { error } = await envio.db.from('capturas').upsert(outros.map(g => ({
      ...linha(g), id: g.id, casal_id: envio.casalId, criado_por: envio.usuario, canal: 'app', tipo: 'audio',
      created_at: envio.criadoEm,
    })), { onConflict: 'id' })
    if (error) {
      console.error('[arquivo] partes:', error.code)
      return null
    }
  }

  const { data, error } = await envio.db.from('capturas').update(linha(primeiro))
    .eq('id', envio.id).eq('criado_por', envio.usuario).eq('texto_original', RESERVA).select('id')
  if (error || !data?.length) {
    console.error('[arquivo] salvar:', error?.code ?? 'linha não encontrada')
    if (outros.length > 0) {
      // O reenvio refaz tudo; as partes não podem sobrar soltas
      await envio.db.from('capturas').update({ status: 'descartada', resolvido_em: new Date().toISOString() })
        .in('id', outros.map(o => o.id)).eq('status', 'pendente')
    }
    return null
  }
  return gastos
}
