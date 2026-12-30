import { sinalDeEscopo, temAssunto, type Escopo } from '../captura/escopo'
import { categoriaPorLugar, categoriaPorRegra, normalizar, numerosDoTexto, parcelasDoTexto, valorPorRegra, type CategoriaCaptura } from '../captura/texto'
import type { Consulta } from '../perguntas/tipos'

/** Da pergunta para uma conta do Juízo, sem IA. null = não é com ele. */

/** O que ele não avalia. "Quanto gastei em seguro?" é gasto, não conselho. */
const PRODUTO = /\b(?:invist\w*|investi\w*|emprestimos?|financiamentos?|financiar|consorcios?|consignado|cheque especial|bitcoin|cripto\w*|poupanca|tesouro direto|renda fixa|cdb|previdencia|bolsa de valores)\b/
const SEGURO = /\bseguros?\b/
const GASTOU = /\bgast(?:ei|os?|amos|ou|aram|ando|ado)\b|\bpag(?:uei|amos|ou|aram)\b/

// Literais de propósito: em new RegExp(`…${X}\\b`) o build troca o \b por outro caractere, e a regra nunca casa
const PODE = /^(?:e\s+)?(?:sera\s+que\s+)?(?:(?:eu|a\s+gente|nos)\s+)?(?:posso|podemos|pode|da|daria|cabe|caberia|consigo|conseguimos|devo|devemos|tem como|vale a pena|dava)\b/
const CABE_NO = /\bcabe(?:m|ria)?\b.*\b(?:orcamento|teto|limite|mes)\b/
const COMPRA = /\b(?:gastar|comprar|jantar|almocar|lanchar|comer|sair|pedir|viajar|pagar|torrar|usar)\b/
/** "Dá para cancelar o último gasto?" não é sobre caber */
const OUTRA_COISA = /\b(?:cancelar|apagar|editar|mudar|corrigir|rachar|dividir|ver|mostrar|anotar|registrar|desfazer)\b/
const QUANTO = /\bquanto\s+(?:que\s+)?(?:(?:eu|a gente|nos|ainda|me|nos)\s+)*(?:posso|podemos|pode|da\s+(?:pra|para)|cabe|sobra|resta|falta\s+(?:pro|para\s+o)\s+(?:teto|limite))\b/
const COMER = /\b(?:jant\w*|almoc\w*|lanch\w*|comer)\b/
const FUTURO = /\b(?:(?:mes|semana|ano)\s+que\s+vem|proxim[oa]s?\s+(?:mes|semana|ano)|janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro|(?:mes|ano)\s+passado|mes\s+anterior)\b/
const FECHOU = /\b(?:como\s+(?:\w+\s+){0,2}?(?:fechou|fechamos|fechei|terminou|terminamos)|(?:fechamento|balanco)\s+d[eo])\b/
const PEDE_CONSELHO = /\b(?:conselhos?|dicas?|sugest(?:ao|oes))\b|\b(?:onde|como|em que)\b.*\b(?:economizar|cortar|poupar)\b/

type Contexto = { texto: string; hoje: string; categorias: CategoriaCaptura[]; parceiro: string | null; escopo?: Escopo }

function categoriaDe(texto: string, categorias: CategoriaCaptura[], valor: number | null): number | null {
  return categoriaPorRegra(texto, categorias, valor) ?? categoriaPorLugar(texto, categorias)
    ?? (COMER.test(normalizar(texto)) ? categoriaPorLugar('lanchonete', categorias) : null)
}

/** `mes`: o que a frase pediu, já lido por mesDaPergunta */
export function pedidoAoJuizo({ texto, hoje, categorias, parceiro, escopo = 'casal' }: Contexto, mes: string | null): Consulta | null {
  const t = normalizar(texto).replace(/[?!.\s]+$/, '').trim()
  const visao = sinalDeEscopo(texto, parceiro)?.escopo ?? escopo
  const gastou = GASTOU.test(t)
  const valor = valorPorRegra(texto, categorias)
  if (!gastou && (PRODUTO.test(t) || (SEGURO.test(t) && valor === null))) return { funcao: 'fora', motivo: 'investir' }
  if (FECHOU.test(t)) {
    if (!mes) return { funcao: 'fora', motivo: 'periodo' }
    // O mês em andamento ainda não fechou: vale o último que terminou
    return { funcao: 'fechamento', mes: mes < `${hoje.slice(0, 7)}-01` ? mes : mesAntes(hoje), escopo: visao }
  }
  if (PEDE_CONSELHO.test(t) && valor === null) return { funcao: 'conselho', escopo: visao }

  const quanto = QUANTO.test(t)
  if (gastou || OUTRA_COISA.test(t) || !(quanto || PODE.test(t) || CABE_NO.test(t))) return null
  const categoria_id = categoriaDe(texto, categorias, valor)
  if (!quanto && valor === null && !COMPRA.test(t)) return null
  if (FUTURO.test(t)) return { funcao: 'fora', motivo: 'este_mes' }
  if (quanto) return categoria_id === null ? { funcao: 'sobra', escopo: visao } : { funcao: 'cabe', valor: null, parcelas: 1, categoria_id, escopo: visao }
  return { funcao: 'cabe', valor, parcelas: valor === null ? 1 : parcelasDoTexto(texto) ?? 1, categoria_id, escopo: visao }
}

function mesAntes(hoje: string): string {
  const [a, m] = hoje.split('-').map(Number)
  return new Date(Date.UTC(a, m - 2, 1)).toISOString().slice(0, 10)
}

/* ── "E por 300?" ───────────────────────────────────────────── */

const REFAZ = /^e\s+(?:se\s+(?:for|fosse|forem|fossem)|por)\s+/
const semFim = (texto: string) => normalizar(texto).replace(/[?!.\s]+$/, '').trim()

/** Pela frase: é o aparelho que sabe se a última resposta foi do Juízo. */
export const pareceRefazer = (texto: string) => REFAZ.test(semFim(texto)) && numerosDoTexto(texto.replace(/^\s*e\s+/i, '')).length > 0

/** A mesma conta com outro valor, e outra categoria se a frase disser. null = não é isso. */
export function refazer(texto: string, categorias: CategoriaCaptura[], anterior: Extract<Consulta, { funcao: 'cabe' }>): Consulta | null {
  const t = semFim(texto)
  if (!REFAZ.test(t) || GASTOU.test(t)) return null
  const resto = t.replace(REFAZ, '')
  const valor = valorPorRegra(resto, categorias)
  if (valor === null) return null
  const categoria_id = categoriaDe(resto, categorias, valor)
  if (categoria_id === null && temAssunto(resto)) return null
  return { ...anterior, valor, parcelas: parcelasDoTexto(resto) ?? 1, categoria_id: categoria_id ?? anterior.categoria_id }
}
