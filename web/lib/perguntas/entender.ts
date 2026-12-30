import { categoriaPorRegra, normalizar, type CategoriaCaptura } from '../captura/texto'
import { pedidoAoJuizo } from '../consultor/pedido'
import type { Escopo } from '../captura/escopo'
import type { Autoria, Consulta } from './tipos'

/**
 * Da pergunta para uma função da lista fechada, sem IA. null = as regras não
 * sabem. Só escolhe: quem lê o banco e soma é lib/perguntas/buscar.ts.
 */

const MESES = ['janeiro', 'fevereiro', 'marco', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro']

/** Um mês dito, já normalizado: "mes passado", "novembro", "novembro de 2025" */
export const MES_DITO = `(?:mes(?:\\s+(?:passado|anterior|retrasado))?|ultimo\\s+mes|(?:${MESES.join('|')})(?:\\s+(?:de\\s+)?20\\d\\d)?)`
export const falaDeMes = (texto: string) => new RegExp(`\\b${MES_DITO}\\b`).test(normalizar(texto))

/** Soma meses a "2026-12-01", sem fuso */
export function somarMeses(mes: string, n: number): string {
  const [a, m] = mes.split('-').map(Number)
  return new Date(Date.UTC(a, m - 1 + n, 1)).toISOString().slice(0, 10)
}

const OUTRO_PERIODO = /\b(?:hoje|ontem|anteontem|amanha|semanas?|quinzenas?|dias?|anos?|bimestre|trimestre|semestre|media|sempre|meses|(?:mes|proximo mes) que vem|proximo|entre)\b/

/** O mês pedido; o atual, se não disser. null = período que não é um mês só, ou que ainda não veio. */
export function mesDaPergunta(texto: string, hoje: string): string | null {
  const t = normalizar(texto)
  const atual = `${hoje.slice(0, 7)}-01`
  const citados = MESES.filter(m => new RegExp(`\\b${m}\\b`).test(t))
  if (citados.length > 1 || OUTRO_PERIODO.test(t)) return null
  if (citados.length === 0) {
    if (/\b(?:19|20)\d\d\b/.test(t)) return null
    if (/\bretrasado\b/.test(t)) return somarMeses(atual, -2)
    return /\b(?:mes (?:passado|anterior)|ultimo mes)\b/.test(t) ? somarMeses(atual, -1) : atual
  }
  // Sem ano, o mais recente que já começou
  const numero = String(MESES.indexOf(citados[0]) + 1).padStart(2, '0')
  const ano = t.match(/\b(20\d\d)\b/)?.[1]
  const doAno = `${ano ?? hoje.slice(0, 4)}-${numero}-01`
  if (doAno <= atual) return doAno
  return ano ? null : somarMeses(doAno, -12)
}

const SALDO = /\b(?:quant[oa]|quem)\b.*\bdev(?:o|e|em|emos|endo|ia)\b(?!\s+(?!pagar|passar|mandar|transferir)\w+r\b)|\b(?:se|me|te|lhe) deve(?:mos|m)?\b|\b(?:nosso |meu |qual (?:e )?o )?saldo\b(?! (?:da conta|do banco|bancario))|\bquites?\b/
/** Amigos que ainda não pagaram. "Quanto a gente se deve?" continua sendo o saldo do casal */
const A_RECEBER = /\bquem\b.*\bme deve(?:m|ndo)?\b|\bquem\b.*\bfalta(?:m|ndo)?\b.*\bpagar\b|\bfalta(?:m|ndo)?\s+(?:alguem|alg?um|quem|amig[oa]s?)\b.*\bpagar\b|\bamig[oa]s?\b.*\bdeve(?:m|ndo)?\b|\ba receber\b/
const CONSELHO = /^\s*(?:e\s+)?(?:posso|podemos|da (?:pra|para)|devo|devemos|vale a pena|sera que (?:posso|da))\b/
const ULTIMOS = /\bultim[oa]s?\b(?! (?:mes|semana|ano|dia)s?\b).*\b(?:gastos?|compras?|registros?|lancamentos?)\b|\b(?:gastos?|registros?|lancamentos?) (?:mais )?recentes?\b/
const COMPROU = /\bcompr(?:amos|ei|ou|aram|ados?)\b|\bpes(?:ou|aram)\b/
const ITENS = /\b(?:itens|item|produtos?|notinhas?)\b/
const MAIS = /\bmais\b/
const GASTO = /\bgast(?:ei|os?|amos|ou|aram|ando|ado)\b/
const NOS = /\b(?:a gente|nos|gastamos|casal|junt[oa]s|noss[oa]s?)\b/
const EU = /\b(?:eu|gastei|meus?|minhas?)\b/
const SO_MEUS = /\b(?:so (?:meus?|minhas?)|pessoa(?:l|is))\b/

const QUANTOS: Record<string, number> = { dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10 }
export const ULTIMOS_PADRAO = 5
export const ULTIMOS_MAX = 20

export function quantosDaPergunta(texto: string): number {
  const t = normalizar(texto)
  const n = Number(t.match(/\b(\d{1,3})\b/)?.[1]) || QUANTOS[t.match(/[a-z]+/g)?.find(p => QUANTOS[p]) ?? '']
  if (n) return Math.min(n, ULTIMOS_MAX)
  return /\bultim[oa]\b/.test(t) ? 1 : ULTIMOS_PADRAO
}

/** "em…", "com…": palavras que não são um assunto */
const SEM_ALVO = new Set(['ultimo', 'ultimos', 'gasto', 'gastos', 'dinheiro', 'grana', 'mim', 'nossa', 'nosso', 'fato', 'novo', 'mes', 'casa', 'total', 'tudo', 'geral', 'media', 'este', 'esse', 'neste', 'nesse', 'casal', 'ano', 'que', 'mais', 'gente', 'nos', ...MESES])
/** "gastei em farmácia": pediu um recorte, mesmo que a categoria não exista */
export function pediuAssunto(texto: string): boolean {
  return Array.from(normalizar(texto).matchAll(/\b(?:em|no|na|nos|nas|com|de|do|da|dos|das|pra|para)\s+(?:o\s+|a\s+|os\s+|as\s+)?([a-z0-9]+)/g))
    .some(m => !SEM_ALVO.has(m[1]) && !/^\d+$/.test(m[1]))
}

const cita = (t: string, nome: string | null) => !!nome && ` ${t.replace(/[^a-z0-9]+/g, ' ')} `.includes(` ${normalizar(nome).trim()} `)

/** "quanto estava o café?", "qual o preço do leite?" */
const PRECO = /\b(?:quanto\s+(?:e\s+que\s+)?(?:estava|tava|esta|ta|custa|custava|custou)|precos?\s+d[oae]s?)\s+/
/** "o café subiu?", "a ração ficou mais cara?" */
const SUBIU = /^(?:e\s+)?(?:o|a|os|as)\s+(.+?)\s+(?:(?:subiu|subiram|aumentou|aumentaram|baixou|baixaram|caiu|cairam)(?:\s+de\s+preco)?|(?:ficou|ficaram|esta|estao|ta|tao)\s+mais\s+(?:car|barat)[oa]s?)\s*\?*$/
const SOBRA = /\s+(?:subiu|subiram|aumentou|mudou|caiu|baixou|hoje|agora|antes|no mercado|da ultima vez|na ultima (?:vez|compra)|(?:no )?(?:mes passado|ultimo mes))$/
const CESTA = /\bcesta\b|\bprecos\b.*\b(?:subi|aument|mud|cai|baix)\w*|\b(?:subi|aument|mud|baix)\w*\b.*\bprecos\b|\b(?:mercado|compras?)\b.*\b(?:mais car[oa]s?|subiu|subiram|aumentou|aumentaram)\b/
/** Não são itens de notinha */
const NAO_ITEM = /^(?:contas?|fatura|saldo|dividas?|metas?|teto|aluguel|total|gastos?|tudo|isso|cestas?|mercado|compras?|precos?)\b/

/** O item de que se fala, com os acentos da pessoa. null = não é pergunta de preço. */
export function itemDaPergunta(texto: string): string | null {
  const original = texto.normalize('NFC')
  const t = normalizar(original)
  const pede = t.match(PRECO)
  const subiu = pede ? null : t.match(SUBIU)
  if (!pede && !subiu) return null
  let de = pede ? pede.index! + pede[0].length : t.indexOf(subiu![1])
  let ate = pede ? t.length : de + subiu![1].length
  const artigo = t.slice(de, ate).match(/^(?:(?:o|a|os|as|um|uma|do|da|de|dos|das|quilo|kg|litro)\s+)+/)
  if (artigo) de += artigo[0].length
  ate = de + t.slice(de, ate).replace(/[\s?.!]+$/, '').length
  for (let m = t.slice(de, ate).match(SOBRA); m; m = t.slice(de, ate).match(SOBRA)) ate -= m[0].length
  const nome = t.slice(de, ate)
  if (!/[a-z]{2}/.test(nome) || NAO_ITEM.test(nome) || nome.split(' ').length > 6) return null
  // Sem acentos o tamanho pode mudar (emoji): aí as posições não servem
  return t.length === original.length ? original.slice(de, ate) : nome
}

/** `escopo`: o seletor da conversa. Só o Juízo usa */
type Contexto = { texto: string; hoje: string; categorias: CategoriaCaptura[]; parceiro: string | null; escopo?: Escopo }

export function perguntaPorRegra(ctx: Contexto): Consulta | null {
  const { texto, hoje, categorias, parceiro } = ctx
  const t = normalizar(texto)
  const doJuizo = pedidoAoJuizo(ctx, mesDaPergunta(texto, hoje))
  if (doJuizo) return doJuizo
  if (CONSELHO.test(t)) return { funcao: 'fora', motivo: 'assunto' }
  if (A_RECEBER.test(t) && !cita(t, parceiro)) return { funcao: 'a_receber' }
  if (SALDO.test(t) && !GASTO.test(t)) return { funcao: 'saldo_do_casal' }

  const doOutro = cita(t, parceiro) && !NOS.test(t)
  const categoria_id = categoriaPorRegra(texto, categorias, null)
  if (ULTIMOS.test(t)) {
    if (doOutro) return { funcao: 'fora', motivo: 'pessoa' }
    const escopo: Autoria = SO_MEUS.test(t) ? 'pessoal' : NOS.test(t) ? 'casal' : EU.test(t) ? 'meus' : 'todos'
    return { funcao: 'ultimos', n: quantosDaPergunta(texto), escopo, categoria_id }
  }

  const mes = mesDaPergunta(texto, hoje)
  if ((COMPROU.test(t) && MAIS.test(t)) || (ITENS.test(t) && (MAIS.test(t) || COMPROU.test(t)))) {
    if (doOutro) return { funcao: 'fora', motivo: 'pessoa' }
    return mes ? { funcao: 'itens_mercado', mes } : { funcao: 'fora', motivo: 'periodo' }
  }

  if (!GASTO.test(t)) {
    const nome = itemDaPergunta(texto)
    if (nome) return { funcao: 'preco_item', nome }
    return CESTA.test(t) ? { funcao: 'cesta_mes' } : null
  }
  if (doOutro) return { funcao: 'fora', motivo: 'pessoa' }
  const funcao = NOS.test(t) ? 'casal_mes' : EU.test(t) ? 'meu_mes' : null
  if (!funcao) return null
  if (!mes) return { funcao: 'fora', motivo: 'periodo' }
  if (categoria_id === null && pediuAssunto(texto)) return null
  return { funcao, mes, categoria_id }
}
