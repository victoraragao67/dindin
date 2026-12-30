/**
 * "quarenta reais" → "40 reais". Troca só o que é preço, ou o que as outras
 * regras precisam reconhecer para ignorar ("três vezes", "dia vinte").
 * "Dois pães" continua por extenso: é quantidade.
 * Entra no peso da abertura: as regras valem também sem internet.
 */

const VALOR: Record<string, number> = { uma: 1, duas: 2, catorze: 14, cem: 100, cento: 100, mil: 1000 }
'um dois tres quatro cinco seis sete oito nove dez onze doze treze quatorze quinze dezesseis dezessete dezoito dezenove'
  .split(' ').forEach((p, i) => { VALOR[p] = i + 1 })
'vinte trinta quarenta cinquenta sessenta setenta oitenta noventa'.split(' ').forEach((p, i) => { VALOR[p] = 20 + i * 10 })
'duzent trezent quatrocent quinhent seiscent setecent oitocent novecent'.split(' ')
  .forEach((p, i) => { VALOR[p + 'os'] = VALOR[p + 'as'] = 200 + i * 100 })

const UM = `(?:${Object.keys(VALOR).join('|')})`
/** Palavras de número seguidas. "2 mil" é das regras de algarismos. */
export const DITO = new RegExp(`(?<!\\d\\s*)\\b${UM}(?:\\s+(?:e\\s+)?${UM})*\\b`, 'g')

/** Soma até onde o português deixa: "vinte e cinco" soma, "cinco e vinte" não. */
function somar(ns: number[]): { valor: number; usados: number } {
  let mil = 0, resto = 0, cabe = 1000
  let i = 0
  for (; i < ns.length; i++) {
    const n = ns[i]
    if (n === 1000) {
      if (mil) break
      mil = (resto || 1) * 1000
      resto = 0
      cabe = 1000
    } else if (n < cabe && (cabe !== 10 || n < 10)) {
      resto += n
      cabe = n >= 100 ? 100 : n >= 20 ? 10 : 1
    } else break
  }
  return { valor: mil + resto, usados: i }
}

/** "quarenta e cinco e noventa" → 45,90. null = não forma um número só */
function ler(dito: string): { reais: number; centavos: number } | null {
  // "+" marca o que veio depois de "e": "vinte trinta" não é 20,30
  const ps = dito.replace(/\s+e\s+/g, ' +').split(/\s+/)
  const ns = ps.map(p => VALOR[p.replace('+', '')])
  const { valor, usados } = somar(ns)
  if (usados === ns.length) return { reais: valor, centavos: 0 }
  const c = somar(ns.slice(usados))
  return ps[usados][0] === '+' && usados + c.usados === ns.length && c.valor >= 10 && c.valor < 100 ? { reais: valor, centavos: c.valor } : null
}

const MOEDA = /^\s*(?:reais|real|contos?|pilas?)\b/
/** As regras de algarismos já sabem ignorar estes */
const IGNORADO = /^\s*(?:x|vezes|parcelas|horas?|(?:outr[oa]s\s+)?(?:amig[oa]s?|pessoas))\b/
/** Depois do preço vem o fim ou uma ligação; depois da quantidade, a coisa */
const FIM_DO_PRECO = /^\s*(?:$|[^\sa-z0-9])|^\s+(?:e|n[oa]s?|d[eao]s?|em|com|pra|para|pro|por|foi|hoje|ontem|anteontem|so|pag[oa]|paguei|ess[ea]|noss[oa]|meu|minha)\b/
const NAO_E_PRECO = /^\s+(?:por\s+cento|d[eo]\s+(?:janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro))\b/

/** `t` já normalizado (minúsculas, sem acentos). */
export function emAlgarismos(t: string): string {
  return t.replace(DITO, (dito, em: number) => {
    const n = ler(dito)
    if (!n) return dito
    const antes = t.slice(0, em), depois = t.slice(em + dito.length)
    if (dito === 'cento' && /\bpor\s+$/.test(antes)) return dito
    const claro = FIM_DO_PRECO.test(depois) && !NAO_E_PRECO.test(depois) && !/\b(?:[ao]s|ate|desde)\s+$/.test(antes)
      // Número pequeno solto quase nunca é preço: "nós dois no mercado"
      && (n.centavos > 0 || n.reais >= 10 || /\bpor\s+$/.test(antes))
    if (!MOEDA.test(depois) && !IGNORADO.test(depois) && !claro && !/(?:\bdia|r\$)\s*$/.test(antes)) return dito
    return n.centavos ? `${n.reais},${n.centavos}` : String(n.reais)
  })
}
