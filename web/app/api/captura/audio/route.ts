import { revalidatePath } from 'next/cache'
import { interpretarResposta } from '@/lib/contas/resposta'
import { COLUNAS_CONTA } from '@/lib/contas/pendentes'
import type { ContaPendente } from '@/lib/contas/agrupar'
import { confirmaDito } from '@/lib/agentes/confirmar'
import { rotear } from '@/lib/agentes/rotear'
import { pareceRefazer } from '@/lib/consultor/pedido'
import { lerAudio } from '@/lib/captura/audio'
import { receberArquivo, recusar, salvarLidos, type RespostaArquivo } from '@/lib/captura/receber'
import { correcaoDita, respostaDoCartao, simMas } from '@/lib/captura/resposta'
import { todayBRTStr } from '@/lib/date'

/**
 * POST /api/captura/audio — ouve, transcreve e devolve os gastos para confirmar.
 * Exige sessão. O áudio é descartado ao fim do pedido; só a transcrição fica.
 */
export const dynamic = 'force-dynamic'
export const maxDuration = 60

const FALHAS = {
  limite:       'O leitor chegou ao limite de hoje. Pode digitar?',
  cortada:      'Falou bastante coisa de uma vez. Grave em partes ou digite.',
  indisponivel: 'Não consegui ouvir agora. Tente de novo ou digite.',
  vazio:        'Não entendi nada neste áudio. Grave de novo ou digite.',
}

export async function POST(request: Request) {
  const envio = await receberArquivo(request, 'audio')
  if (envio instanceof Response) return envio

  const lido = await lerAudio(envio.ctx, envio.arquivo, envio.escopo)
  if ('falha' in lido) {
    return recusar(lido.falha === 'limite' ? 429 : 502, FALHAS[lido.falha], lido.falha === 'limite' || lido.falha === 'indisponivel')
  }

  // "E por 300?", "sim, foi 45": o aparelho sabe se o Juízo acabou de responder ou se há gasto esperando.
  // Se não for nada disso, é ele que anota o gasto
  if (envio.agente === 'dindin' && (pareceRefazer(lido.transcricao) || simMas(lido.transcricao, envio.ctx, todayBRTStr()))) {
    return Response.json({ fala: lido.transcricao } satisfies RespostaArquivo)
  }

  // Conta nova na tela, ou a pergunta do cartão respondida em voz alta: a reserva fica descartada
  if (envio.respondendo && (envio.agente === 'contas' || respostaDoCartao(envio.respondendo, lido.transcricao, envio.ctx, todayBRTStr())
    || (envio.corrigir && correcaoDita(lido.transcricao, envio.ctx, todayBRTStr())))) {
    return Response.json({ resposta: lido.transcricao } satisfies RespostaArquivo)
  }

  // "Certo", "pode registrar": o aparelho sabe se há um gasto esperando
  if (envio.agente && confirmaDito(lido.transcricao)) return Response.json({ fala: lido.transcricao } satisfies RespostaArquivo)

  // "A água veio 92,50": responde a uma conta. Na aba Mercado elas não estão na tela
  if (envio.agente === 'dindin' || envio.agente === 'contas') {
    const { data } = await envio.db.from('v_contas_pendentes').select(COLUNAS_CONTA).eq('casal_id', envio.casalId)
    if (interpretarResposta(lido.transcricao, (data ?? []) as unknown as ContaPendente[], envio.agente === 'contas')) {
      return Response.json({ fala: lido.transcricao } satisfies RespostaArquivo)
    }
  }

  // "Acabou o café", ou pergunta: não é gasto, e a reserva fica descartada
  if (envio.agente && rotear(lido.transcricao, envio.agente, envio.ctx.categorias, envio.ctx.parceiro?.apelido) !== 'registro') {
    return Response.json({ fala: lido.transcricao } satisfies RespostaArquivo)
  }

  const gastos = await salvarLidos(envio, lido.gastos.map(({ texto, escopo, duvida, ...sugestao }) => ({
    texto, escopo, duvida, sugestao, loja: null, itens: [],
  })))
  if (!gastos) return recusar(503, FALHAS.indisponivel, true)
  revalidatePath('/painel')
  return Response.json({ gastos, mensagem: lido.transcricao } satisfies RespostaArquivo)
}
