import { contaCoisas } from '../captura/escopo'
import { categoriaPorRegra, normalizar, numerosDoTexto, type CategoriaCaptura } from '../captura/texto'
import { mencionaRacha } from '../racha/mencao'
import type { AgenteId } from './registro'

/**
 * Para onde vai cada mensagem, decidido no aparelho. A pessoa não escolhe com
 * quem falar: gasto é gasto em qualquer aba.
 * Não importar zod, Supabase ou IA aqui: entra no peso da abertura.
 */

export type Destino = 'registro' | 'conta' | 'lista' | 'pergunta' | 'duvida' | 'papo' | 'falta_lista' | 'falta_contas'

/** "1,5 kg", "500 g", "2 un": quantidade, nunca dinheiro */
const MEDIDA = /\b\d+(?:[.,]\d+)?\s*(?:kg|quilos?|kilos?|g|gramas?|l|lt|litros?|ml|un|unidades?|duzias?)\b/g

const JA_GASTOU = /\b(?:comprei|comprou|compramos|compraram|paguei|pagou|pagamos|gastei|gastou|gastamos|custou|custaram|fui|fomos|abasteci|abasteceu|abastecemos|almocei|almocamos|jantei|jantamos)\b/

/** O que põe um item na lista. Usado também para achar onde o item começa. */
export const PEDE_ITEM = new RegExp(
  '\\b(?:'
  + '(?:(?:ja|ta|esta|tao|estao)\\s+)*(?:acabou|acabaram|acabando|faltando)(?!\\s+(?:de\\s+\\w+r|agora|hoje|cedo)\\b)'
  + '|(?<!nao\\s)faltam?(?!\\s+(?:pagar|pago|acertar|registrar|muito|pouco)\\b)'
  + '|(?<!nao\\s)(?<!nao\\sprecisa\\s)(?:comprar|compre|compra)'
  + '|(?<!nao\\s)precis(?:a|amos|o|ando)\\s+(?:comprar|de)'
  + '|(?:estamos|estou|to|ta|tamos)\\s+sem'
  + ')\\b',
)
export const NA_LISTA = /\b(?:n|pr|par)?a\s+(?:nossa\s+)?lista(?:\s+d[eo]\s+(?:compras?|mercado|supermercado))?\b/
export const MANDA_POR = /\b(?:poe|ponha|por|bota|botar|coloca|coloque|colocar|adiciona|adicionar|inclui|incluir|anota|anotar)\b/

const PERGUNTA = /\?\s*$|^\s*(?:e\s+)?(?:quant[oa]s?|quando|qual|quais|quem|onde|como|cade|por\s+que|sera|posso|podemos|da\s+(?:pra|para)|tem\s+como|vale\s+a\s+pena|o\s+que|devo|devemos|cabe)\b/
/** Pedido sem cara de pergunta: "meus últimos gastos", "saldo", "me mostra os gastos de novembro" */
const CONSULTA = /^(?:(?:me\s+)?(?:mostr[ae]r?|ver|diz|diga|lista[r]?)\s+)?(?:(?:os?|as?|meus?|minhas?|nossos?|nossas?)\s+)*(?:(?:\d+\s+)?ultim[oa]s\s+(?:\w+\s+){0,2}(?:gastos|compras|registros)|ultimo\s+gasto|gastos\s+(?:d[eo]\s+(?:mes|casal|janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)|recentes|pessoais)|saldo|precos?\s+d[oae]s?)\b|^falta(?:m|ndo)?\s+(?:alguem|algum\s+amigo|quem|amigos?)\b.*\bpagar\b|\bconselho$/

/** "Mostra mais", "e em novembro": continua a resposta de cima, mesmo sem "?" */
const CONTINUA = /^(?:(?:me\s+)?(?:mostr[ae]r?|ver|quero(?:\s+ver)?)\s+)?mais$|^e\s+(?:em|n?o|de|n?este|n?esse)?\s*(?:mes(?:\s+(?:passado|anterior|retrasado))?|janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)$/

/** Conversa solta: resposta curta, sem perguntar se é gasto */
const PAPO = /^(?:(?:muito\s+)?(?:obrigad[oa]|brigad[oa])|valeu|vlw|ok|okay|beleza|blz|certo|legal|show|perfeito|oi+e?|ola|opa|e\s+ai|tudo\s+bem|bom\s+dia|boa\s+(?:tarde|noite)|tchau|ate\s+(?:mais|logo|amanha))(?:\s+(?:dindin|xepa|boleto|juizo|mesmo|tudo\s+bem|bom\s+dia|obrigad[oa]|boa\s+(?:tarde|noite)))*$/

/** Respondidas com o que já está no aparelho */
const FALTA_LISTA = /^(?:o\s+)?que\s+(?:\w+\s+){0,2}?(?:falta(?:m|ndo)?|precisa(?:mos)?)\s+(?:de\s+)?(?:comprar|(?:n[ao]|d[ao])\s+(?:lista|mercado))$|^(?:o\s+)?que\s+(?:tem|ta|esta)\s+na\s+lista$/
const FALTA_CONTAS = /^(?:que|quais|quantas)\s+(?:sao\s+as\s+)?contas?\s+(?:(?:ainda|que|do\s+mes)\s+)*(?:falta(?:m|ndo)?|(?:estao\s+|tem\s+)?(?:abertas?|em\s+aberto|pendentes?|esperando))(?:\s+(?:pagar|registrar|responder|este\s+mes))?$/

const VERBO = /\b(?:e|esta|estou|ta|to|tem|tenho|temos|vai|vou|vamos|foi|era|quero|queria|quer|posso|pode|sei|acho|gosto|preciso|precisa|deu|fazer|ver|chegar|obrigad[oa]|oi|ola|sim|nao|\w{2,}(?:ei|ou|aram|eram|iram|amos|emos|ando|endo|indo))\b/

/** "água vence dia 5", "aluguel todo dia 10": cadastra uma conta que se repete */
const REPETE = /\bvenc(?:e|em|imento)\b.*\bdia\s+\d|\bdia\s+\d{1,2}\b.*\bvenc(?:e|em|imento)\b|\btodo\s+dia\s+\d|\bdia\s+\d{1,2}\s+de\s+(?:cada|todo)\s+mes\b/
/** Na aba Contas, "todo mês" já basta */
const TODO_MES = /\b(?:(?:todo|cada|por)\s+mes|todos\s+os\s+meses|mensal|vence|vencimento)\b/

export const pedeItem = (t: string) => PEDE_ITEM.test(t) || (MANDA_POR.test(t) && NA_LISTA.test(t))

/** Há um valor em dinheiro? "2 detergentes" e "1 kg de carne" são quantidade. */
function temValor(t: string, agente: AgenteId, categorias: CategoriaCaptura[]): boolean {
  const semMedida = t.replace(MEDIDA, ' ')
  const pedido = pedeItem(t)
  return numerosDoTexto(semMedida).some(n => {
    if (n.forte) return true
    if (pedido) return !contaCoisas(semMedida, n.bruto) && n.centavos >= 1000
    if (!contaCoisas(semMedida, n.bruto)) return true
    // "80 mercado" é preço; "12 ovos", na lista, não
    return n.centavos >= 1000 && (agente !== 'mercado' || categoriaPorRegra(semMedida, categorias, n.centavos) !== null)
  })
}

export function rotear(texto: string, agente: AgenteId, categorias: CategoriaCaptura[], parceiro?: string | null): Destino {
  const t = normalizar(texto).trim()
  const frase = t.replace(/[?!.,\s]+/g, ' ').trim()
  if (PAPO.test(frase)) return 'papo'
  if (FALTA_LISTA.test(frase)) return 'falta_lista'
  if (FALTA_CONTAS.test(frase)) return 'falta_contas'
  if (CONTINUA.test(frase)) return 'pergunta'
  // "Pode pôr café na lista?" é pedido, não pergunta
  const pergunta = (PERGUNTA.test(t) && !(MANDA_POR.test(t) && NA_LISTA.test(t)))
    // "últimos 10 gastos" conta gastos; "saldo do mercado 80" é um gasto
    || (CONSULTA.test(t) && !temValor(t.replace(/\d+(?=\s+ultim)|(ultim[oa]s\s+)\d+/g, '$1'), agente, categorias))
  if (!pergunta && !JA_GASTOU.test(t) && (REPETE.test(t) || (agente === 'contas' && TODO_MES.test(t)))) return 'conta'
  if (!pergunta && temValor(t, agente, categorias)) return 'registro'
  if (pergunta) return 'pergunta'
  if (JA_GASTOU.test(t)) return 'registro'
  if (pedeItem(t)) return 'lista'
  if (mencionaRacha(t, parceiro) === 'verbo') return 'registro'
  if (agente === 'mercado') {
    const curto = t.split(/[,;\n]|\se\s/).every(p => p.trim().split(/\s+/).length <= 6)
    return /[a-z]/.test(t) && curto && !VERBO.test(t.replace(/\s+e\s+/g, ', ')) ? 'lista' : 'duvida'
  }
  // "uber ontem": falta só o valor, e a conversa pergunta
  return categoriaPorRegra(t, categorias, null) !== null ? 'registro' : 'duvida'
}
