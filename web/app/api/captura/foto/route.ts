import { revalidatePath } from 'next/cache'
import { lerNotinha } from '@/lib/captura/ler-notinha'
import { lerNomes } from '@/lib/captura/nomes'
import { guardarAntiga, receberArquivo, recusar, salvarLidos, type RespostaArquivo } from '@/lib/captura/receber'
import { createAdminClient } from '@/lib/supabase/admin'

/**
 * POST /api/captura/foto — lê a notinha: loja, data, total e itens.
 * Com `antiga`, só devolve a leitura: quem guarda os preços é arquivarNotinha.
 * Exige sessão. A foto é descartada ao fim do pedido.
 */
export const dynamic = 'force-dynamic'
export const maxDuration = 60

const FALHAS = {
  limite:       'O leitor chegou ao limite de hoje. Pode digitar?',
  cortada:      'Não consegui ler a notinha inteira. Tente de novo ou digite o total.',
  indisponivel: 'Não consegui ler agora. Tente de novo ou digite.',
  ilegivel:     'Não consegui ler esta notinha. Tire outra foto, de perto e com luz.',
}

export async function POST(request: Request) {
  const envio = await receberArquivo(request, 'foto')
  if (envio instanceof Response) return envio

  const usados = await lerNomes(envio.db, { casalId: envio.casalId, usuario: envio.usuario, escopo: envio.escopo })
  const lida = await lerNotinha({ ...envio.ctx, escopo: envio.escopo }, envio.arquivo, usados)
  if ('falha' in lida) return recusar(lida.falha === 'limite' ? 429 : 502, FALHAS[lida.falha], lida.falha !== 'ilegivel')
  if (envio.antiga && lida.itens.length === 0) return recusar(502, FALHAS.ilegivel)

  // captura_itens não tem policy de escrita: a sessão confere a captura, o service_role grava
  const { data: minha } = await envio.db.from('capturas').select('id').eq('id', envio.id).eq('criado_por', envio.usuario).maybeSingle()
  if (!minha) return recusar(503, FALHAS.indisponivel, true)

  // Itens antes de a captura aparecer: ninguém vê uma notinha pela metade
  const admin = createAdminClient()
  const { error: limpar } = await admin.from('captura_itens').delete().eq('captura_id', envio.id)
  const { error } = limpar || lida.itens.length === 0
    ? { error: limpar }
    : await admin.from('captura_itens').insert(lida.itens.map(i => ({ ...i, captura_id: envio.id })))
  if (error) {
    console.error('[foto] itens:', error.code)
    return recusar(503, FALHAS.indisponivel, true)
  }

  const { loja, texto, sugestao, itens } = lida
  if (envio.antiga) {
    const nota = await guardarAntiga(envio, { loja, texto, sugestao, itens })
    return nota ? Response.json(nota) : recusar(503, FALHAS.indisponivel, true)
  }
  const gastos = await salvarLidos(envio, [{ texto, escopo: envio.escopo, duvida: false, sugestao, loja, itens }])
  if (!gastos) return recusar(503, FALHAS.indisponivel, true)
  revalidatePath('/painel')
  return Response.json({ gastos, mensagem: texto } satisfies RespostaArquivo)
}
