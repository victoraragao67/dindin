import { z } from 'zod'
import { adicionarItemLista, fecharCompra, mudarItemLista } from '@/app/(app)/actions'
import type { LinhaLista } from '@/lib/mercado/lista'
import type { RespostaLista } from '@/lib/mercado/sincronizar'
import { createClient } from '@/lib/supabase/server'
import { getUser } from '@/lib/supabase/get-user'
import { getCasal } from '@/lib/supabase/get-casal'

/**
 * POST /api/mercado — a lista de compras do casal: buscar e mudar.
 *
 * Porta fina, como /api/captura/fila: as mutações estão em actions.ts.
 * 409 = outra conta; 422 = recusado, não adianta repetir; 503 = tentar depois.
 */
export const dynamic = 'force-dynamic'

const usuario = z.string().uuid()
// O resto de cada pedido é validado pela action
const Corpo = z.discriminatedUnion('acao', [
  z.object({ acao: z.literal('buscar'), desde: z.string().datetime({ offset: true }).nullable() }),
  z.object({ acao: z.literal('adicionar'), usuario }).passthrough(),
  z.object({ acao: z.literal('mudar'), usuario }).passthrough(),
  z.object({ acao: z.literal('fechar'), usuario }).passthrough(),
])

/** Uma gravação que começou antes da busca pode terminar depois dela */
const FOLGA_MS = 10_000
/** Notinhas que ainda dizem o preço de hoje */
const NOTINHAS = 60

const responder = (corpo: unknown) => Response.json(corpo, { headers: { 'Cache-Control': 'private, no-store' } })

export async function POST(request: Request) {
  const user = await getUser()
  if (!user) return Response.json({ erro: 'Entre de novo.' }, { status: 401 })

  const corpo = Corpo.safeParse(await request.json().catch(() => null))
  if (!corpo.success) return Response.json({ erro: 'Pedido inválido.' }, { status: 422 })
  const pedido = corpo.data
  if (pedido.acao !== 'buscar' && pedido.usuario !== user.id) return Response.json({ erro: 'Outra conta.' }, { status: 409 })

  try {
    if (pedido.acao === 'buscar') return responder(await buscar(user.id, pedido.desde))
    // passthrough: os campos a mais são conferidos pelo schema de cada action
    const dados = pedido as unknown
    const r = pedido.acao === 'adicionar' ? await adicionarItemLista(dados as Parameters<typeof adicionarItemLista>[0])
      : pedido.acao === 'mudar' ? await mudarItemLista(dados as Parameters<typeof mudarItemLista>[0])
      : await fecharCompra(dados as Parameters<typeof fecharCompra>[0])
    if (r.error !== undefined) return Response.json({ erro: r.error }, { status: 422 })
    return responder(pedido.acao === 'mudar' ? { linha: r.data } : r.data)
  } catch (err) {
    // Só o código do banco: a mensagem pode trazer o nome do item
    console.error('[api/mercado]', err instanceof Error ? err.message : 'erro')
    return Response.json({ erro: 'Tente de novo.' }, { status: 503 })
  }
}

async function buscar(eu: string, desde: string | null): Promise<RespostaLista> {
  const proximo = new Date(Date.now() - FOLGA_MS).toISOString()
  const casal = await getCasal()
  // Casal bloqueado ou desfeito: nada a mostrar
  if (!casal.casalId || casal.status !== 'active') {
    return { usuario: eu, desde: proximo, linhas: [], completo: { deSempre: [], precos: [] } }
  }

  const supabase = createClient()
  const lista = supabase
    .from('lista_itens')
    .select('id, nome, chave, quantidade, unidade, grupo, status, origem, criado_por')
    .eq('casal_id', casal.casalId)
    .order('created_at')
  const falhou = (r: { error: { code: string } | null }) => { if (r.error) throw new Error(`buscar ${r.error.code}`) }

  if (desde) {
    const r = await lista.gte('updated_at', desde)
    falhou(r)
    return { usuario: eu, desde: proximo, linhas: r.data as LinhaLista[], completo: null }
  }

  const [itens, deSempre, notas] = await Promise.all([
    lista.in('status', ['falta', 'carrinho']),
    supabase.from('v_itens_de_sempre').select('chave, nome, grupo, ultima_compra, intervalo_dias')
      .eq('casal_id', casal.casalId).not('intervalo_dias', 'is', null),
    // Só do espaço do casal: o preço de uma compra pessoal contaria sobre ela
    supabase.from('capturas').select('data_compra, captura_itens(nome_padrao, quantidade, unidade, valor_centavos)')
      .eq('casal_id', casal.casalId).eq('escopo', 'casal').eq('status', 'confirmada').eq('tipo', 'foto')
      .order('data_compra', { ascending: false }).limit(NOTINHAS),
  ])
  ;[itens, deSempre, notas].forEach(falhou)

  // Um preço por item e unidade: o mais recente
  const vistos = new Set<string>()
  const precos = (notas.data ?? []).flatMap(n => n.captura_itens).flatMap(i => {
    const chave = `${i.nome_padrao.toLowerCase()}|${i.unidade}`
    if (vistos.has(chave) || i.valor_centavos <= 0) return []
    vistos.add(chave)
    return [{ nome: i.nome_padrao, unidade: i.unidade, quantidade: Number(i.quantidade), valor_centavos: i.valor_centavos }]
  })
  return {
    usuario: eu, desde: proximo, linhas: itens.data as LinhaLista[],
    completo: { deSempre: deSempre.data ?? [], precos },
  }
}
