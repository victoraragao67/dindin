import { z } from 'zod'
import { acertarSaldo, mudarCancelado, salvarMeta } from '@/app/(app)/actions'
import type { CategoriaCaptura } from '@/lib/captura/texto'
import { todayBRTStr } from '@/lib/date'
import { buscarSaldo, responderConsulta, variacoes, type Quem } from '@/lib/perguntas/buscar'
import { escolherConsulta } from '@/lib/perguntas/escolher'
import { continuavel, type Anterior } from '@/lib/perguntas/tipos'
import { createClient } from '@/lib/supabase/server'
import { getUser } from '@/lib/supabase/get-user'
import { getCasal } from '@/lib/supabase/get-casal'

/**
 * POST /api/perguntar — perguntas da conversa e os botões das respostas.
 *
 * Lê com a sessão da pessoa e nada fica gravado: nem a pergunta, nem a
 * resposta. As mutações estão em actions.ts.
 * 409 = outra conta; 422 = recusado, não adianta repetir; 503 = tentar depois.
 */
export const dynamic = 'force-dynamic'

const mes = z.string().regex(/^20\d\d-(?:0[1-9]|1[0-2])-01$/)
const categoria_id = z.number().int().positive().nullable()
/** Função e filtros da última pergunta. Fora disto, a pergunta vale sozinha */
const AnteriorSchema = z.discriminatedUnion('funcao', [
  z.object({ funcao: z.literal('saldo_do_casal') }),
  z.object({ funcao: z.literal('meu_mes'), mes, categoria_id }),
  z.object({ funcao: z.literal('casal_mes'), mes, categoria_id }),
  z.object({ funcao: z.literal('itens_mercado'), mes }),
  z.object({ funcao: z.literal('ultimos'), n: z.number().int().min(1).max(20), escopo: z.enum(['todos', 'meus', 'casal', 'pessoal']), categoria_id }),
  z.object({ funcao: z.literal('a_receber') }),
  z.object({ funcao: z.literal('preco_item'), nome: z.string().min(1).max(80) }),
  z.object({ funcao: z.literal('cesta_mes') }),
]) satisfies z.ZodType<Anterior>

const base = { usuario: z.string().uuid() }
const Corpo = z.discriminatedUnion('acao', [
  z.object({ ...base, acao: z.literal('perguntar'), texto: z.string().trim().min(1).max(500, 'Pergunta longa demais. Resuma em uma frase.'), anterior: AnteriorSchema.nullish().catch(null) }),
  z.object({ ...base, acao: z.literal('saldo') }),
  z.object({ ...base, acao: z.literal('precos'), captura_id: z.string().uuid() }),
  // O resto destes é validado pela action
  z.object({ ...base, acao: z.literal('acertar') }).passthrough(),
  z.object({ ...base, acao: z.literal('cancelar') }).passthrough(),
  z.object({
    ...base, acao: z.literal('teto'),
    categoria_id: z.number().int().positive(), valor_centavos: z.number().int().positive().max(5_000_000), mes,
  }),
])

const responder = (corpo: unknown) => Response.json(corpo, { headers: { 'Cache-Control': 'private, no-store' } })
const recusar = (erro: string) => Response.json({ erro }, { status: 422 })

export async function POST(request: Request) {
  const user = await getUser()
  if (!user) return Response.json({ erro: 'Entre de novo.' }, { status: 401 })

  const corpo = Corpo.safeParse(await request.json().catch(() => null))
  if (!corpo.success) {
    const longa = corpo.error.issues.find(i => i.path[0] === 'texto' && i.code === 'too_big')
    return recusar(longa?.message ?? 'Pedido inválido.')
  }
  const pedido = corpo.data
  if (pedido.usuario !== user.id) return Response.json({ erro: 'Outra conta.' }, { status: 409 })

  try {
    const casal = await getCasal()
    if (!casal.casalId || casal.status !== 'active') return recusar('Nenhum casal ativo.')
    const quem: Quem = { db: createClient(), eu: user.id, casalId: casal.casalId, hoje: todayBRTStr() }

    if (pedido.acao === 'saldo') return responder(await buscarSaldo(quem.db))
    if (pedido.acao === 'precos') return responder(await variacoes(quem, pedido.captura_id))
    if (pedido.acao === 'perguntar') {
      const { data, error } = await quem.db.from('categories').select('id, nome, aliases')
        .eq('casal_id', casal.casalId).eq('ativo', true).order('ordem')
      if (error) throw new Error(`banco ${error.code}`)
      const consulta = await escolherConsulta(pedido.texto, quem.hoje, data as CategoriaCaptura[], casal.parceiro?.apelido ?? null, pedido.anterior)
      // A consulta volta para o aparelho poder continuar o assunto
      return responder({ ...await responderConsulta(quem, consulta), ...(continuavel(consulta) && { consulta }) })
    }

    const [ano, doMes] = pedido.acao === 'teto' ? pedido.mes.split('-').map(Number) : []
    const r = pedido.acao === 'teto' ? await salvarMeta(pedido.categoria_id, pedido.valor_centavos, doMes, ano)
      : pedido.acao === 'acertar' ? await acertarSaldo(pedido as unknown as Parameters<typeof acertarSaldo>[0])
      : await mudarCancelado(pedido as unknown as Parameters<typeof mudarCancelado>[0])
    return r.error !== undefined ? recusar(r.error) : responder(r.data)
  } catch (err) {
    // Só o código do banco: a mensagem poderia trazer a pergunta ou um gasto
    console.error('[api/perguntar]', err instanceof Error ? err.message.slice(0, 60) : 'erro')
    return Response.json({ erro: 'Tente de novo.' }, { status: 503 })
  }
}
