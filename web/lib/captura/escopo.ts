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
  /** Não deu para saber de quem era cada um: ficou tudo pessoal, e o cartão avisa */
  duvida: boolean
}

export const MAX_GASTOS = 10

const PESSOAL = /\b(?:so|somente|apenas)\s+(?:meu|minha|meus|minhas)\b|\bpessoa(?:l|is)\b|\b(?:pra|para)\s+mim\b/
// "dividir em 3x" é parcela; "da casa da minha mãe" não é a nossa casa
const CASAL = /\bnoss[oa]s?\b|\bda casa\b(?!\s+d[aeo]s?\b)|\bdividir\b(?!\s+em\s+\d)/
/** "esse é só meu" fala de um gasto; "só meu" solto pode falar de todos */
const APONTA_UM = /\b(?:ess[ea]|est[ea]|isso|isto|aquel[ea]|ultim[oa])\b/

/** O que o texto diz sobre o escopo. Com os dois sinais, pessoal. */
export function escopoDoTexto(texto: string): Escopo | null {
  const t = normalizar(texto)
  return PESSOAL.test(t) ? 'pessoal' : CASAL.test(t) ? 'casal' : null
}

const SEM_ASSUNTO = new Set((
  'e o a os as um uma no na nos nas de do da dos das em com por pra para pro mais tambem la aqui '
  + 'r reais real conto contos pila mil centavos foi foram deu custou sao total x vezes parcelas '
  + 'esse essa esses essas este esta estes estas isso isto aquele aquela ultimo ultima tudo todos todas ambos dois duas '
  + 'eu paguei pagou gastei comprei hoje ontem anteontem so somente apenas meu minha meus minhas mim pessoal pessoais '
  + 'nosso nossa nossos nossas dividir'
).split(' '))

/** Sobrou alguma palavra que diga do que se trata? */
export function temAssunto(texto: string): boolean {
  return (normalizar(texto).match(/[a-z]+/g) ?? []).some(p => !SEM_ASSUNTO.has(p))
}

type Trecho = { inicio: number; fim: number; texto: string; preco: boolean }

const SEPARADOR = /[\n;]|,(?=\s)|\.(?=\s|$)|\s(?:e|mais)(?=\s)/gi
const LIGACAO = '(?:n[oa]s?|d[eao]s?|em|com|pra|para|pro|foi|hoje|ontem|anteontem|so|ess[ea]|noss[oa])'

function trechos(texto: string, categorias: CategoriaCaptura[]): Trecho[] {
  const cortes = Array.from(texto.matchAll(SEPARADOR)).map(m => [m.index!, m.index! + m[0].length])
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
    // "2 pizzas e 3 cocas por 90": 2 e 3 são quantidades
    const contaCoisas = !n.forte
      && new RegExp(`(^|\\s)${n.bruto.replace(/\./g, '\\.')}\\s+(?!${LIGACAO}\\b)[a-z]`).test(normalizar(t.texto))
    t.preco = !contaCoisas || (!temForte && valor >= 1000)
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
export function separarGastos(texto: string, seletor: Escopo, categorias: CategoriaCaptura[]): GastoSeparado[] {
  const inteiro = texto.trim()
  const lista = trechos(inteiro, categorias)
  const dito = escopoDoTexto(inteiro)
  const juntos = (): GastoSeparado[] => [{
    texto: inteiro,
    escopo: dito ?? seletor,
    duvida: dito === 'pessoal' && lista.filter(t => numerosDoTexto(t.texto).length > 0).length > 1,
  }]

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

  const proprio = partes.map(escopoDoTexto)
  const ultimo = grupos.length - 1
  // "só meu" que pode estar falando da mensagem toda
  const falaDeTodos = grupos.some((g, i) => {
    if (g.antes.some(t => escopoDoTexto(t.texto) === 'pessoal')) return true
    if (g.depois.some(t => escopoDoTexto(t.texto) === 'pessoal' && !APONTA_UM.test(normalizar(t.texto)))) return true
    if (escopoDoTexto(g.preco.texto) !== 'pessoal') return false
    const t = normalizar(g.preco.texto)
    const marca = t.match(PESSOAL)!
    if (i === 0 && marca.index! < t.search(/\d/)) return true
    const noFim = i === ultimo && g.depois.length === 0 && marca.index! + marca[0].length === t.length
    return noFim && !APONTA_UM.test(t) && proprio.some((p, j) => j !== i && p === null)
  })

  const escopos = proprio.map(p => p ?? seletor)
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
      duvida: tudoPessoal && escopos.includes('casal'),
    }
  })
}
