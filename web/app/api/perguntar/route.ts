import { z } from 'zod'
import { acertarSaldo, mudarCancelado, registrarConselho, responderConselho, salvarLimite, salvarMeta } from '@/app/(app)/actions'
import type { CategoriaCaptura } from '@/lib/captura/texto'
import { abrirJuizo, ehDoJuizo, responderJuizo, type AcaoConselho } from '@/lib/consultor/ler'
import { todayBRTStr } from '@/lib/date'
import type { Quem } from '@/lib/perguntas/banco'
import { buscarSaldo, responderConsulta, variacoes } from '@/lib/perguntas/buscar'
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
const escopo = z.enum(['casal', 'pessoal'])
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
  z.object({ funcao: z.literal('cabe'), valor: z.number().int().positive().max(5_000_000).nullable(), parcelas: z.number().int().min(1).max(24), categoria_id, escopo }),
  z.object({ funcao: z.literal('sobra'), escopo }),
  z.object({ funcao: z.literal('fechamento'), mes, escopo }),
  z.object({ funcao: z.literal('conselho'), escopo }),
]) satisfies z.ZodType<Anterior>

const base = { usuario: z.string().uuid() }
const Corpo = z.discriminatedUnion('acao', [
  z.object({ ...base, acao: z.literal('perguntar'), texto: z.string().trim().min(1).max(500, 'Pergunta longa demais. Resuma em uma frase.'), anterior: AnteriorSchema.nullish().catch(null), escopo: escopo.default('casal') }),
  z.object({ ...base, acao: z.literal('abrir'), escopo, viu_fechamento: z.boolean() }),
  z.object({ ...base, acao: z.literal('saldo') }),
  z.object({ ...base, acao: z.literal('precos'), captura_id: z.string().uuid() }),
  // O resto destes é validado pela action
  z.object({ ...base, acao: z.literal('acertar') }).passthrough(),
  z.object({ ...base, acao: z.literal('cancelar') }).passthrough(),
  z.object({ ...base, acao: z.literal('limite') }).passthrough(),
  z.object({ ...base, acao: z.literal('conselho') }).passthrough(),
  z.object({
    ...base, acao: z.literal('teto'),
    categoria_id: z.number().int().positive(), valor_centavos: z.number().int().positive().max(5_000_000), mes,
  }),
])

const responder = (corpo: unknown) => Response.json(corpo, { headers: { 'Cache-Control': 'private, no-store' } })
const acoes: AcaoConselho = { registrar: (c, escopo) => registrarConselho({ regra: c.regra, alvo: c.alvo, escopo }) }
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
    if (pedido.acao === 'abrir') return responder(await abrirJuizo(quem, pedido.escopo, pedido.viu_fechamento, acoes))
    if (pedido.acao === 'precos') return responder(await variacoes(quem, pedido.captura_id))
    if (pedido.acao === 'perguntar') {
      const { data, error } = await quem.db.from('categories').select('id, nome, aliases')
        .eq('casal_id', casal.casalId).eq('ativo', true).order('ordem')
      if (error) throw new Error(`banco ${error.code}`)
      const consulta = await escolherConsulta(pedido.texto, quem.hoje, data as CategoriaCaptura[], casal.parceiro?.apelido ?? null, pedido.anterior, pedido.escopo)
      const resposta = ehDoJuizo(consulta) ? await responderJuizo(quem, consulta, acoes) : await responderConsulta(quem, consulta)
      // A consulta volta para o aparelho poder continuar o assunto
      return responder({ ...resposta, ...(continuavel(consulta) && { consulta }) })
    }

    const [ano, doMes] = pedido.acao === 'teto' ? pedido.mes.split('-').map(Number) : []
    const r = pedido.acao === 'teto' ? await salvarMeta(pedido.categoria_id, pedido.valor_centavos, doMes, ano)
      : pedido.acao === 'limite' ? await salvarLimite(pedido as unknown as Parameters<typeof salvarLimite>[0])
      : pedido.acao === 'conselho' ? await responderConselho(pedido as unknown as Parameters<typeof responderConselho>[0])
      : pedido.acao === 'acertar' ? await acertarSaldo(pedido as unknown as Parameters<typeof acertarSaldo>[0])
      : await mudarCancelado(pedido as unknown as Parameters<typeof mudarCancelado>[0])
    return r.error !== undefined ? recusar(r.error) : responder(r.data)
  } catch (err) {
    // Só o código do banco: a mensagem poderia trazer a pergunta ou um gasto
    console.error('[api/perguntar]', err instanceof Error ? err.message.slice(0, 60) : 'erro')
    return Response.json({ erro: 'Tente de novo.' }, { status: 503 })
  }
}
