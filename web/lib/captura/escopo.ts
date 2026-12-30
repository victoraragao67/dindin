import { mencionaRacha } from '../racha/mencao'
import { DITO, emAlgarismos } from './extenso'
import { categoriaPorRegra, normalizar, numerosDoTexto, valorPorRegra, type CategoriaCaptura } from './texto'

/**
 * De quem é cada gasto, decidido por regra ANTES de gravar. Se a decisão viesse
 * depois (da IA), um gasto pessoal ficaria visível para o outro por alguns
 * segundos. Na dúvida entre os dois, é pessoal: exposto não tem volta.
 * Não importar zod, Supabase ou IA aqui: entra no peso da abertura.
 */

export type Escopo = 'casal' | 'pessoal'

export type GastoSeparado = {
  texto: string
  escopo: Escopo
  /** Ficou pessoal por garantia, sem a pessoa dizer com todas as letras: o cartão avisa */
  duvida: boolean
}

export const MAX_GASTOS = 10

const PESSOAL = /\b(?:so|somente|apenas)\s+(?:meu|minha|meus|minhas)\b|\bpessoa(?:l|is)\b|\b(?:pra|para)\s+mim\b/
// "dividir em 3x" é parcela; "da casa da minha mãe" não é a nossa casa
const CASAL = /\bnoss[oa]s?\b|\bda casa\b(?!\s+d[aeo]s?\b)|\bdividir\b(?!\s+em\s+\d)/
/** "Dividir com 3 amigos" não diz que o gasto é do casal */
const ehDoCasal = (t: string, parceiro: string | null | undefined) =>
  CASAL.test(mencionaRacha(t, parceiro) ? t.replace(/\bdividir\b/g, ' ') : t)
/** "esse é só meu" fala de um gasto; "só meu" solto pode falar de todos */
const APONTA_UM = /\b(?:ess[ea]|est[ea]|isso|isto|aquel[ea]|ultim[oa])\b/

/* Sinais que sugerem pessoal sem dizer: perdem para um "nosso" no mesmo gasto. */
const PRESENTE = /\bpresentes?\b/
const SEGREDO = new RegExp(
  '\\b(?:surpresas?|segredos?|particular(?:es)?)\\b'
  // "não conta pra ela", "não é pra falar nada pro Beto"
  // "não pode saber", "ninguém pode nem saber"
  + '|\\b(?:nao|ninguem)\\s+(?:\\w+\\s+){0,3}saber\\b'
  + '|\\bnao\\s+(?:\\w+\\s+){0,2}(?:cont|fal|mostr)(?:a|e|ar|em)\\s+(?:\\w+\\s+){0,2}?(?:pr[ao]s?|para|aos?|as?)\\b',
)
// "meu cartão", "minha parte" e "minha mãe" não dizem de quem é a compra
// Literal de propósito: o build estraga o \\b de um new RegExp(`...`) montado com constante
const MEU = /\b(?:meu|minha)s?\b(?![ \t]+(?:bolso|cartao|cartoes|parte|vez|familia|pai|mae|irmao|irma|avo|tio|tia|prim[oa]|sogr[oa]|cunhad[oa]|genro|nora|filh[oa]|net[oa]|sobrinh[oa]|marido|espos[oa]|mulher|noiv[oa]|namorad[oa]|padrasto|madrasta|entead[oa]|padrinho|madrinha|afilhad[oa])s?\b)(?:[ \t]+([a-z]+))?/

/** "joia pra Bia", "aniversário da Bia". "Bia pagou 45" não tem o "pra" e fica de fora. */
function praParceiro(apelido: string | null | undefined): RegExp | null {
  const nome = normalizar(apelido ?? '').trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return nome ? new RegExp(`\\b(?:pr[ao]|para|d[aeo])\\s+(?:[ao]\\s+)?${nome}(?![a-z0-9])`) : null
}

const sugerePessoal = (t: string, parceiro: RegExp | null) =>
  PRESENTE.test(t) || SEGREDO.test(t) || MEU.test(t) || !!parceiro?.test(t)

/** O que UM gasto diz sobre o escopo: "só meu" > "nosso" > o que só sugere pessoal. */
export function sinalDeEscopo(
  texto: string,
  apelidoParceiro?: string | null,
): { escopo: Escopo; duvida: boolean } | null {
  const t = normalizar(texto)
  if (PESSOAL.test(t)) return { escopo: 'pessoal', duvida: false }
  if (ehDoCasal(t, apelidoParceiro)) return { escopo: 'casal', duvida: false }
  return sugerePessoal(t, praParceiro(apelidoParceiro)) ? { escopo: 'pessoal', duvida: true } : null
}

export const SEM_ASSUNTO = new Set((
  'e o a os as um uma no na nos nas de do da dos das em com por pra para pro mais tambem la aqui '
  + 'r reais real conto contos pila mil centavos foi foram deu custou sao total x vezes parcelas '
  + 'esse essa esses essas este esta estes estas isso isto aquele aquela ultimo ultima tudo todos todas ambos dois duas '
  + 'eu paguei pagou gastei comprei hoje ontem anteontem so somente apenas meu minha meus minhas mim pessoal pessoais '
  + 'nosso nossa nossos nossas dividir'
).split(' '))

/** Sobrou alguma palavra que diga do que se trata? */
export function temAssunto(texto: string): boolean {
  return (emAlgarismos(normalizar(texto)).match(/[a-z]+/g) ?? []).some(p => !SEM_ASSUNTO.has(p))
}

/**
 * Sinais pessoais que podem valer para a mensagem toda, e não só para este gasto.
 * "presente" e "meu tênis" dizem o que foi comprado, então ficam no próprio gasto.
 */
function sinaisSoltos(t: string, parceiro: RegExp | null): { inicio: number; fim: number; frase: boolean }[] {
  const meu = t.match(MEU)
  return [t.match(PESSOAL), t.match(SEGREDO), parceiro && t.match(parceiro), meu && (!meu[1] || SEM_ASSUNTO.has(meu[1])) ? meu : null]
    .filter((m): m is RegExpMatchArray => !!m)
    .map(m => ({ inicio: m.index!, fim: m.index! + m[0].length, frase: /^(?:nao|ninguem)/.test(m[0]) }))
}

/** "2 pizzas e 3 cocas por 90": 2 e 3 são quantidades, não valores */
export const contaCoisas = (texto: string, bruto: string) =>
  new RegExp(`(^|\\s)${bruto.replace(/\./g, '\\.')}\\s+(?!${LIGACAO}\\b)[a-z]`).test(normalizar(texto))

type Trecho = { inicio: number; fim: number; texto: string; preco: boolean }

const SEPARADOR = /[\n;]|,(?=\s)|\.(?=\s|$)|\s(?:e|mais)(?=\s)/gi
const LIGACAO = '(?:n[oa]s?|d[eao]s?|em|com|pra|para|pro|foi|hoje|ontem|anteontem|so|ess[ea]|noss[oa])'

function trechos(texto: string, categorias: CategoriaCaptura[]): Trecho[] {
  // "quarenta e cinco e noventa" é um número só: não se corta no "e"
  const t = normalizar(texto)
  // Sem acentos o tamanho pode mudar (emoji, letra composta): aí as posições não servem
  const ditos = t.length === texto.length ? Array.from(t.matchAll(DITO)) : []
  const cortes = Array.from(texto.matchAll(SEPARADOR))
    .filter(m => !ditos.some(d => m.index! > d.index! && m.index! < d.index! + d[0].length)).map(m => [m.index!, m.index! + m[0].length])
  const lista: Trecho[] = []
  let de = 0
  for (const [ate, depois] of [...cortes, [texto.length, texto.length]]) {
    const cru = texto.slice(de, ate)
    const limpo = cru.trim()
    if (limpo) {
      const inicio = de + cru.indexOf(limpo)
      lista.push({ inicio, fim: inicio + limpo.length, texto: limpo, preco: false })
    }
    de = depois
  }

  const temForte = numerosDoTexto(texto).some(n => n.forte)
  for (const t of lista) {
    const valor = valorPorRegra(t.texto, categorias)
    if (valor === null) continue
    const n = numerosDoTexto(t.texto).find(x => x.centavos === valor)!
    t.preco = n.forte || !contaCoisas(t.texto, n.bruto) || (!temForte && valor >= 1000)
  }
  return lista
}

/** "Beto pagou 80 no mercado e 60 de uber": quem pagou e o dia valem para os dois. */
const PREFIXO = /^\s*((?:hoje|ontem|anteontem)\s+)?((?:[ao]\s+)?[a-zà-ÿ]+\s+pagou\s+)?/i

/**
 * Uma mensagem → um ou mais gastos, cada um com seu texto e escopo.
 * Só separa quando cada parte tem um valor e um assunto; senão devolve a
 * mensagem inteira. `seletor` vale para o que o texto não disser.
 */
export function separarGastos(
  texto: string,
  seletor: Escopo,
  categorias: CategoriaCaptura[],
  apelidoParceiro?: string | null,
): GastoSeparado[] {
  const parceiro = praParceiro(apelidoParceiro)
  const inteiro = texto.trim()
  const lista = trechos(inteiro, categorias)
  const juntos = (): GastoSeparado[] => {
    const t = normalizar(inteiro)
    const sinal = sinalDeEscopo(inteiro, apelidoParceiro)
    // "80 no mercado nosso e 40 meu": o "nosso" é de um valor, não dos dois
    const misturado = numerosDoTexto(inteiro).length > 1 && ehDoCasal(t, apelidoParceiro) && (PESSOAL.test(t) || sugerePessoal(t, parceiro))
    const escopo = misturado ? 'pessoal' : sinal?.escopo ?? seletor
    const varios = lista.filter(x => numerosDoTexto(x.texto).length > 0).length > 1
    return [{
      texto: inteiro,
      escopo,
      duvida: misturado || !!sinal?.duvida || (sinal?.escopo === 'pessoal' && varios),
    }]
  }

  // O que não tem preço acompanha o gasto anterior (ou o primeiro)
  const grupos: { preco: Trecho; antes: Trecho[]; depois: Trecho[] }[] = []
  const soltos: Trecho[] = []
  for (const t of lista) {
    if (t.preco) grupos.push({ preco: t, antes: grupos.length ? [] : soltos.splice(0), depois: [] })
    else if (grupos.length) grupos[grupos.length - 1].depois.push(t)
    else soltos.push(t)
  }
  if (grupos.length < 2 || grupos.length > MAX_GASTOS) return juntos()

  const partes = grupos.map(g => {
    const inicio = (g.antes[0] ?? g.preco).inicio
    const fim = (g.depois[g.depois.length - 1] ?? g.preco).fim
    return inteiro.slice(inicio, fim)
  })
  const inteira = (p: string) => {
    const valor = valorPorRegra(p, categorias)
    // "20 no 99": o assunto pode ser só um número conhecido
    return valor !== null && (temAssunto(p) || categoriaPorRegra(p, categorias, valor) !== null)
  }
  if (!partes.every(inteira)) return juntos()

  const proprio = partes.map(p => sinalDeEscopo(p, apelidoParceiro))
  const pessoal = (t: Trecho) => PESSOAL.test(normalizar(t.texto)) || sugerePessoal(normalizar(t.texto), parceiro)
  const ultimo = grupos.length - 1
  // "só meu" que pode estar falando da mensagem toda
  const falaDeTodos = grupos.some((g, i) => {
    if (g.antes.some(pessoal)) return true
    if (g.depois.some(t => pessoal(t) && !APONTA_UM.test(normalizar(t.texto)))) return true
    const t = emAlgarismos(normalizar(g.preco.texto))
    const marcas = sinaisSoltos(t, parceiro)
    if (i === 0 && marcas.some(m => m.inicio < t.search(/\d/))) return true
    const noFim = i === ultimo && g.depois.length === 0 && marcas.some(m => m.frase || m.fim === t.length)
    return noFim && !APONTA_UM.test(t) && proprio.some((p, j) => j !== i && p === null)
  })

  const escopos = proprio.map(p => p?.escopo ?? seletor)
  // "…, foi o presente dela" pendurado num gasto do casal pode ser do pessoal
  const sobrou = escopos.includes('pessoal')
    && grupos.some((g, i) => escopos[i] === 'casal' && [...g.antes, ...g.depois].some(t => temAssunto(t.texto)))
  const tudoPessoal = falaDeTodos || sobrou

  const [, dia = '', quem = ''] = inteiro.match(PREFIXO)!
  return partes.map((parte, i) => {
    const t = normalizar(parte)
    const herda = i === 0 ? '' :
      (/\b(?:hoje|ontem|anteontem)\b/.test(t) ? '' : dia) + (/\bpag(?:ou|uei)\b/.test(t) ? '' : quem)
    return {
      texto: herda + parte,
      escopo: tudoPessoal ? 'pessoal' : escopos[i],
      duvida: tudoPessoal
        ? escopos.includes('casal') || proprio.some(p => p?.duvida)
        : !!proprio[i]?.duvida,
    }
  })
}
