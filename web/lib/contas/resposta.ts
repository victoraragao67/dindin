import { emAlgarismos } from '../captura/extenso'
import { categoriaPorRegra, normalizar, numerosDoTexto, parceiroPagou, type CategoriaCaptura } from '../captura/texto'
import type { ContaPendente } from './agrupar'

/** "pode", "a água veio 92,50", "água vence dia 5, uns 80 reais". Regras fixas: nada aqui passa pela IA. */

export type RespostaConta =
  /** valor null = o sugerido (ou o que está sendo conferido) */
  | { tipo: 'confirmar'; conta: ContaPendente; valor: number | null }
  | { tipo: 'amanha' | 'pular' | 'nao'; conta: ContaPendente }
  /** Há mais de uma e o texto não diz qual */
  | { tipo: 'qual' }

const SIM     = /\b(?:sim|pode|podem|ok|okay|isso|certo|claro|beleza|blz|confirmo|confirma|confirmar|confirmado|registra|registre|registrar)\b/
const VEIO    = /\b(?:veio|foi|deu|ficou|chegou)\b/
const PAGUEI  = /\b(?:paguei|pagou|pagamos)\b/
const NAO     = /\bnao\b/
const NAO_TEVE = /\bnao\s+(?:teve|tem|veio|houve|vai ter)\b/
const AMANHA  = /\bamanha\b/

/** O que pode sobrar no texto sem virar outro assunto */
const LIGA = new Set(
  ('a o as os e de da do das dos em na no com que ja so eu conta contas valor total reais real r por favor pra para mim'
  + ' sim pode podem ok okay isso certo claro beleza blz confirmo confirma confirmar confirmado registra registre registrar'
  + ' veio foi deu ficou chegou paguei pagou pagamos nao teve tem houve vai ter amanha hoje agora mes este esse nesse neste'
  + ' pergunte pergunta perguntar depois todas tudo mesmo ai la ser vir').split(' '),
)

const palavras = (t: string): string[] => normalizar(t).match(/[a-z0-9]+/g) ?? []
/** Palavras que identificam a conta: "Água + Luz + Eugenio" atende por qualquer uma */
const nomes = (c: ContaPendente) => palavras(c.descricao).filter(p => p.length > 2 && !LIGA.has(p))

/**
 * O texto responde a uma conta que está na tela? null = não é resposta, segue
 * o caminho normal. Com outro assunto ("80 no mercado"), nunca é resposta.
 * Na aba Contas, só o valor já basta.
 */
export function interpretarResposta(texto: string, contas: ContaPendente[], naAbaContas: boolean): RespostaConta | null {
  const t = emAlgarismos(normalizar(texto).trim())
  if (!contas.length || /\?\s*$/.test(t)) return null
  const valores = Array.from(new Set(numerosDoTexto(t).map(n => n.centavos)))
  if (valores.length > 1) return null
  const valor = valores[0] ?? null

  const ditas = palavras(t.replace(/\d[\d.,]*/g, ' '))
  const acertos = contas.map(c => nomes(c).filter(p => ditas.includes(p)).length)
  const melhor = Math.max(...acertos)
  const citadas = melhor > 0 ? contas.filter((_, i) => acertos[i] === melhor) : []

  const conhecidas = new Set(contas.flatMap(nomes))
  if (ditas.some(p => !LIGA.has(p) && !conhecidas.has(p))) return null

  const pagou = PAGUEI.test(t)
  // "paguei 50" pode ser qualquer coisa; "paguei a água", não
  if (pagou && !citadas.length) return null
  const responde = SIM.test(t) || NAO.test(t) || AMANHA.test(t) || pagou
    || (valor !== null && (VEIO.test(t) || naAbaContas))
  if (!responde) return null

  const alvo = citadas.length === 1 ? citadas[0] : !citadas.length && contas.length === 1 ? contas[0] : null
  if (!alvo) return { tipo: 'qual' }
  if (valor !== null) return { tipo: 'confirmar', conta: alvo, valor }
  if (NAO_TEVE.test(t)) return { tipo: 'pular', conta: alvo }
  if (AMANHA.test(t)) return { tipo: 'amanha', conta: alvo }
  if (NAO.test(t)) return { tipo: 'nao', conta: alvo }
  return { tipo: 'confirmar', conta: alvo, valor: null }
}

/* ── Cadastro ───────────────────────────────────────────────── */

export const DIA_MAX = 28

/** "dia 5", "todo dia dez", "5": quando a conta nova pergunta o dia. 29 a 31 viram 28 */
export function diaDito(texto: string): number | null {
  const m = emAlgarismos(normalizar(texto)).trim().match(/^(?:(?:vence\s+)?(?:(?:no|todo)\s+)?dia\s+)?(\d{1,2})$/)
  const d = Number(m?.[1] ?? 0)
  return d >= 1 && d <= 31 ? Math.min(d, DIA_MAX) : null
}

export type RascunhoConta = {
  nome: string
  /** 1 a 28; null = a pessoa escolhe */
  dia: number | null
  /** Pediu 29, 30 ou 31 */
  diaPedido: number | null
  valor: number | null
  categoria_id: number | null
  parceiroPaga: boolean
}

const TIRAR = [
  /r\$\s*\d[\d.,]*/gi,
  /(?:^|\s)(?:que\s+)?venc(?:em|e|imento|endo)(?=\s|[,.;:]|$)/gi,
  /(?:^|\s)(?:todo\s+)?(?:o\s+)?dia\s+\d{1,2}(?:\s+de\s+(?:cada|todo)\s+m[eê]s)?/gi,
  /(?:^|\s)(?:todo|cada|por)\s+m[eê]s|todos\s+os\s+meses|mensal(?:mente)?/gi,
  /\d[\d.,]*(?:\s*(?:reais|real|contos?))?/gi,
  /(?:^|\s)(?:uns|umas|cerca\s+de|mais\s+ou\s+menos|aproximadamente|em\s+torno\s+de|valor(?:\s+de)?|reais)(?=\s|[,.;:]|$)/gi,
  /(?:^|\s)(?:eu\s+)?(?:pago|paga|pagar)(?=\s|[,.;:]|$)/gi,
  /^\s*(?:cadastr\w+|anot\w+|registr\w+|cri[ae]\w*|nova)\s+/i,
]

/** "água vence dia 5, uns 80 reais" → o cartão já preenchido. O que faltar fica para a pessoa. */
export function contaDoTexto(texto: string, categorias: CategoriaCaptura[], parceiro: string | null): RascunhoConta {
  const t = normalizar(texto)
  const pedido = Number(t.match(/\bdia\s+(\d{1,2})\b/)?.[1] ?? 0)
  const valores = new Set(numerosDoTexto(t).map(n => n.centavos))
  const valor = valores.size === 1 ? Array.from(valores)[0] : null

  let nome = texto
  if (parceiro) nome = nome.split(/\s+/).filter(p => normalizar(p).replace(/[^a-z0-9]/g, '') !== normalizar(parceiro)).join(' ')
  for (const r of TIRAR) nome = nome.replace(r, ' ')
  nome = nome
    .replace(/\s+/g, ' ')
    .replace(/^(?:[\s,.;:-]|(?:conta\s+d[aeo]|conta|d[aeo]|[aoe])\s)+/i, '')
    .replace(/(?:[\s,.;:-]|\s(?:d[aeo]|n[ao]|[aoe]|por|com|em))+$/i, '')
    .slice(0, 80)
  return {
    nome: nome.charAt(0).toUpperCase() + nome.slice(1),
    dia: pedido >= 1 && pedido <= 31 ? Math.min(pedido, DIA_MAX) : null,
    diaPedido: pedido > DIA_MAX && pedido <= 31 ? pedido : null,
    valor,
    categoria_id: categoriaPorRegra(texto, categorias, valor),
    parceiroPaga: parceiroPagou(texto, parceiro),
  }
}
