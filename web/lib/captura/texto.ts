import { emAlgarismos } from './extenso'

/**
 * Leitura determinística do texto de uma captura (sem IA, sem I/O).
 * Usada como plano B da IA e para conferir o que ela devolve.
 */

/** Mesmo teto do formulário de gasto (R$ 50.000). */
export const VALOR_MAX_CENTAVOS = 5_000_000

export type CategoriaCaptura = { id: number; nome: string; aliases: string[] }

type NumeroNoTexto = {
  centavos: number
  /** Texto do número como escrito ("99"), para comparar com aliases */
  bruto: string
  /** Tem cara de preço: "R$ 80", "80 reais", "80,50", "por 80" */
  forte: boolean
}

/** Minúsculas e sem acentos, para comparar "Saúde" com "saude". */
export function normalizar(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
}

function escaparRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export function contemPalavra(textoNorm: string, palavra: string): boolean {
  const p = escaparRegex(normalizar(palavra).trim())
  if (!p) return false
  return new RegExp(`(^|[^a-z0-9])${p}(?![a-z0-9])`).test(textoNorm)
}

/** "1.234,56" → 123456. Sem float: trabalha com os dígitos. */
function paraCentavos(bruto: string): number {
  const m = bruto.match(/^(.*?)(?:[.,](\d{1,2}))?$/)!
  const inteiro = m[1].replace(/\D/g, '')
  const decimal = (m[2] ?? '').padEnd(2, '0')
  return parseInt(inteiro + decimal, 10)
}

/** Números que podem ser um valor. Ignora datas, horas, %, "3x" e o valor da parcela. */
export function numerosDoTexto(texto: string): NumeroNoTexto[] {
  const t = emAlgarismos(normalizar(texto))
    .replace(/\b\d{1,2}\s*x\s*(?:de\s*)?r\$\s*\d[\d.,]*/g, ' ')  // 3x de R$ 50
    .replace(/\b\d{1,2}\s*x\s*de\s*\d[\d.,]*/g, ' ')             // 3x de 50
    .replace(/\b\d{1,2}\s*(?:x|vezes|parcelas)(?![a-z0-9])/g, ' ')
    .replace(/\b\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\b/g, ' ')         // 12/05
    .replace(/\bdia\s+\d{1,2}\b/g, ' ')
    .replace(/\b\d{1,2}\s+(?:outr[oa]s\s+)?(?:amig[oa]s?|pessoas)\b/g, ' ') // jantar com 3 amigos
    .replace(/\b\d{1,2}\s*(?:h\d{0,2}|horas?)\b/g, ' ')
    .replace(/\d+(?:[.,]\d+)?\s*%/g, ' ')

  const re = /(r\$\s*|\bpor\s+)?(?<![\d.,])(\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?)(?![\d]|[.,]\d)(\s*mil\b)?(\s*(?:reais|real|conto|contos|pila)\b)?/g
  const achados: NumeroNoTexto[] = []
  for (const m of Array.from(t.matchAll(re))) {
    const [, prefixo, bruto, mil, sufixo] = m
    const centavos = paraCentavos(bruto) * (mil ? 1000 : 1)
    if (centavos <= 0 || centavos > VALOR_MAX_CENTAVOS) continue
    achados.push({
      centavos,
      bruto,
      forte: Boolean(prefixo || sufixo || mil || /,\d{1,2}$/.test(bruto)),
    })
  }
  return achados
}

/** Valor só quando não há dúvida; com ambiguidade devolve null. */
export function valorPorRegra(texto: string, categorias: CategoriaCaptura[]): number | null {
  const unico = (ns: NumeroNoTexto[]) => {
    const valores = new Set(ns.map(n => n.centavos))
    return valores.size === 1 ? ns[0].centavos : null
  }
  const numeros = numerosDoTexto(texto)
  if (numeros.length === 0) return null

  const fortes = numeros.filter(n => n.forte)
  if (fortes.length > 0) return unico(fortes)
  if (numeros.length === 1) return numeros[0].centavos

  // "20 no 99": o 99 é o app de transporte, não o preço
  const aliases = new Set(categorias.flatMap(c => c.aliases))
  return unico(numeros.filter(n => !aliases.has(n.bruto)))
}

/** Categoria pelo nome ou alias; o termo mais longo vence. */
export function categoriaPorRegra(
  texto: string,
  categorias: CategoriaCaptura[],
  valorCentavos: number | null,
): number | null {
  const t = normalizar(texto)
  let melhor: { id: number; tamanho: number } | null = null
  for (const c of categorias) {
    for (const termo of [c.nome, ...c.aliases]) {
      // Alias numérico ("99") não conta quando ele é o próprio valor
      if (/^\d+$/.test(termo) && paraCentavos(termo) === valorCentavos) continue
      if (contemPalavra(t, termo) && (!melhor || termo.length > melhor.tamanho)) {
        melhor = { id: c.id, tamanho: termo.length }
      }
    }
  }
  return melhor?.id ?? null
}

/** Lugares que quase todo mundo escreve, por nome de categoria padrão */
const LUGARES: [string, RegExp][] = [
  ['mercado',     /\b(?:padaria|acougue|hortifruti)s?\b/],
  ['restaurante', /\b(?:lanchonete|cafe|pizza|pizzaria)s?\b/],
  ['transporte',  /\b(?:estacionamento|pedagio|posto)s?\b/],
  ['pet',         /\b(?:racao|racoes|veterinari[oa]|pet\s?shop)s?\b/],
  ['saude',       /\b(?:exame|remedio)s?\b/],
]

/** Último recurso das regras: só se a categoria existir com esse nome. */
export function categoriaPorLugar(texto: string, categorias: CategoriaCaptura[]): number | null {
  const t = normalizar(texto)
  for (const [nome, lugares] of LUGARES) {
    const c = lugares.test(t) && categorias.find(x => normalizar(x.nome).trim().replace(/s$/, '') === nome)
    if (c) return c.id
  }
  return null
}

/** Quem pagou: só é o outro se o apelido dele aparecer como quem pagou. */
export function parceiroPagou(texto: string, apelidoParceiro: string | null): boolean {
  if (!apelidoParceiro) return false
  const t = normalizar(texto)
  if (/\b(eu paguei|paguei|eu que paguei)\b/.test(t)) return false
  // "presente para a Gaia" cita, mas não diz que ela pagou
  const semDestino = t.replace(
    new RegExp(`\\b(?:para|pra|pro)\\s+(?:a\\s+|o\\s+)?${escaparRegex(normalizar(apelidoParceiro))}(?![a-z0-9])`, 'g'),
    ' ',
  )
  return contemPalavra(semDestino, apelidoParceiro)
}

/** Soma dias a "YYYY-MM-DD" sem passar por fuso. */
export function somarDias(data: string, dias: number): string {
  const [y, m, d] = data.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + dias)).toISOString().slice(0, 10)
}

/** Aceita só data real, não futura e de até 1 ano atrás; senão, hoje. */
export function dataValidaOuHoje(data: string | null | undefined, hoje: string): string {
  if (!data || !/^\d{4}-\d{2}-\d{2}$/.test(data)) return hoje
  const d = new Date(`${data}T00:00:00Z`)
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== data) return hoje
  if (data > hoje || data < somarDias(hoje, -365)) return hoje
  return data
}

export function dataPorRegra(texto: string, hoje: string): string {
  const t = normalizar(texto)
  if (/\b(anteontem|antes de ontem)\b/.test(t)) return somarDias(hoje, -2)
  if (/\bontem\b/.test(t)) return somarDias(hoje, -1)
  return hoje
}

/** "em 3x", "3 vezes" → 3. A captura não guarda parcelas; a revisão usa isto. */
export function parcelasDoTexto(texto: string): number | null {
  const m = emAlgarismos(normalizar(texto)).match(/\b(\d{1,2})\s*(?:x|vezes|parcelas)(?![a-z0-9])/)
  const n = m ? parseInt(m[1], 10) : 0
  return n >= 2 && n <= 24 ? n : null
}
