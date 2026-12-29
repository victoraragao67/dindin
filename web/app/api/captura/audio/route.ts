import { revalidatePath } from 'next/cache'
import { rotear } from '@/lib/agentes/rotear'
import { lerAudio } from '@/lib/captura/audio'
import { receberArquivo, recusar, salvarLidos, type RespostaArquivo } from '@/lib/captura/receber'
import { respostaDeValor } from '@/lib/cartao'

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

  // "Quanto foi?" respondido em voz alta: a reserva fica descartada
  if (envio.respondendo && respostaDeValor(lido.transcricao)) {
    return Response.json({ resposta: lido.transcricao } satisfies RespostaArquivo)
  }

  // "Acabou o café", ou pergunta: não é gasto, e a reserva fica descartada
  if (envio.agente && ['lista', 'pergunta', 'duvida'].includes(rotear(lido.transcricao, envio.agente, envio.ctx.categorias))) {
    return Response.json({ fala: lido.transcricao } satisfies RespostaArquivo)
  }

  const gastos = await salvarLidos(envio, lido.gastos.map(({ texto, escopo, duvida, ...sugestao }) => ({
    texto, escopo, duvida, sugestao, loja: null, itens: [],
  })))
  if (!gastos) return recusar(503, FALHAS.indisponivel, true)
  revalidatePath('/painel')
  return Response.json({ gastos, mensagem: lido.transcricao } satisfies RespostaArquivo)
}
