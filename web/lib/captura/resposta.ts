import type { Ajuste } from '../fila-local'
import { respostaDeValor, type Campo } from '../cartao'
import { emAlgarismos } from './extenso'
import type { Escopo } from './escopo'
import type { Pessoa } from './regra'
import { categoriaPorLugar, dataValidaOuHoje, normalizar, somarDias, type CategoriaCaptura } from './texto'

/**
 * "mercado", "foi a Bia", "ontem": resposta ao que o cartão está perguntando.
 * Só vale se o texto inteiro for a resposta; com outro assunto, é outra mensagem.
 */

type Contexto = { categorias: CategoriaCaptura[]; eu: Pessoa; parceiro: Pessoa | null }
export type RespostaCampo = { ajuste: Ajuste; sinal?: { escopo: Escopo; duvida: boolean } | null }

/** Palavras que acompanham a resposta sem mudar o que ela diz */
const LIGA = new Set('foi fui e em no na nos nas o a os as de da do das dos com por pra para que quem pagou categoria isso esse essa'.split(' '))
const palavras = (texto: string) => (emAlgarismos(normalizar(texto)).match(/[a-z0-9]+/g) ?? []).filter(p => !LIGA.has(p))

function categoria(texto: string, categorias: CategoriaCaptura[]): number | null {
  const chave = (s: string) => palavras(s).join(' ').replace(/s$/, '')
  const dita = chave(texto)
  if (!dita) return null
  return (categorias.find(c => chave(c.nome) === dita)
    ?? categorias.find(c => c.aliases.some(a => chave(a) === dita)))?.id
    ?? (/^(?:\w+|pet shop)$/.test(dita) ? categoriaPorLugar(texto, categorias) : null)
}

function pagador(texto: string, eu: Pessoa, parceiro: Pessoa | null): string | null {
  const nome = (p: Pessoa | null) => palavras(p?.apelido ?? '')
  const deMim = new Set(['eu', 'mim', 'paguei', ...nome(eu)])
  const doOutro = new Set(['ele', 'ela', ...nome(parceiro)])
  const ditas = palavras(texto)
  if (!ditas.length) return null
  if (ditas.every(p => deMim.has(p))) return eu.id
  return parceiro && ditas.every(p => doOutro.has(p)) ? parceiro.id : null
}

const SEMANA = ['domingo', 'segunda', 'terca', 'quarta', 'quinta', 'sexta', 'sabado']

/** A data mais recente que combina, nunca futura. "dia 30" dito no dia 2 é do mês passado. */
function dia(texto: string, hoje: string): string | null {
  const t = emAlgarismos(normalizar(texto)).replace(/[.!]+\s*$/, '').trim().replace(/^(?:foi|fui|e|em|na|no)\s+/, '')
  if (t === 'hoje') return hoje
  if (t === 'ontem') return somarDias(hoje, -1)
  if (t === 'anteontem' || t === 'antes de ontem') return somarDias(hoje, -2)
  const recente = (serve: (d: string) => boolean, desde: number, ate: number) => {
    for (let n = desde; n <= ate; n++) if (serve(somarDias(hoje, -n))) return somarDias(hoje, -n)
    return null
  }
  const semana = SEMANA.indexOf(t.match(/^(\w+?)(?:[\s-]feira)?(?:\s+passad[oa])?$/)?.[1] ?? '')
  if (semana >= 0) return recente(d => new Date(`${d}T00:00:00Z`).getUTCDay() === semana, 1, 7)
  const so = t.match(/^(?:dia\s+)?(\d{1,2})$/)
  if (so) return recente(d => Number(d.slice(8)) === Number(so[1]), 0, 62)
  const m = t.match(/^(?:dia\s+)?(\d{1,2})\/(\d{1,2})(?:\/(\d{2}|\d{4}))?$/)
  if (!m) return null
  const monta = (ano: number) => `${ano}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`
  const ano = Number(hoje.slice(0, 4))
  const datas = m[3] ? [monta(Number(m[3].padStart(4, '20')))] : [monta(ano), monta(ano - 1)]
  return datas.find(d => dataValidaOuHoje(d, hoje) === d) ?? null
}

/** Tenta os campos que faltam, na ordem em que o cartão pergunta. null = não é resposta. */
export function respostaDoCartao(faltam: Campo[], texto: string, { categorias, eu, parceiro }: Contexto, hoje: string): RespostaCampo | null {
  if (/\?\s*$/.test(texto)) return null
  for (const campo of faltam) {
    if (campo === 'valor') {
      const r = respostaDeValor(texto)
      if (r) return r
    } else if (campo === 'categoria') {
      const id = categoria(texto, categorias)
      if (id !== null) return { ajuste: { categoria_id: id } }
    } else if (campo === 'pagador') {
      const id = pagador(texto, eu, parceiro)
      if (id) return { ajuste: { pagador_id: id } }
    } else {
      const d = dia(texto, hoje)
      if (d) return { ajuste: { data_compra: d } }
    }
  }
  return null
}

const CORRIGE = /^(?:(?:nao|ops|opa|errei|corrig\w+|quer dizer|digo|alias|na verdade)[\s,.:]+)+/

/**
 * "Na verdade foi 45", "foi ontem", "é restaurante", "a Bia pagou": muda um
 * campo do último cartão, mesmo que ele não pergunte nada. Sem uma palavra de
 * correção ("45", "mercado"), é outra mensagem.
 */
export function correcaoDita(texto: string, ctx: Contexto, hoje: string): RespostaCampo | null {
  if (/\?\s*$/.test(texto)) return null
  const t = normalizar(texto).trim()
  const dito = t.replace(CORRIGE, '').replace(/[\s,]+na verdade[.!]*$/, '')
  const resto = dito.replace(/^(?:era|eram|custou|deu|para|pra)\s+/, 'foi ')
  if (dito === t && !/^(?:foi|fui|foram|e)\s/.test(resto)) {
    // "Paguei 45" é um gasto novo; "a Bia pagou", não
    return /\b(?:pagou|paguei)\b/.test(t) ? respostaDoCartao(['pagador'], t, ctx, hoje) : null
  }
  // "E 30" soma outro gasto; "é 30" corrige
  if (/^e\s.*\d/.test(emAlgarismos(t)) && !/^\s*é/i.test(texto.normalize('NFC'))) return null
  return respostaDoCartao(['valor', 'categoria', 'pagador', 'data'], resto, ctx, hoje)
}

const SIM_MAS = /^(?:(?:sim|certo|ok|okay|isso|beleza|blz|pode ser|mas|so que)[\s,.:!]+)+/

/**
 * "Sim, foi 45", "pode ser 60", "certo, mas foi ontem": corrige o gasto que
 * espera. "Ok, 30 no restaurante" tem valor e lugar: é um gasto novo.
 */
export function simMas(texto: string, ctx: Contexto, hoje: string): RespostaCampo | null {
  const t = normalizar(texto).trim()
  const resto = t.replace(SIM_MAS, '')
  return resto === t || !resto ? null : correcaoDita(`errei ${resto}`, ctx, hoje)
}

/** As que o casal mais usa primeiro; as outras na ordem de sempre. */
export function provaveis<C extends { id: number }>(categorias: C[], usadas: number[] = []): C[] {
  const peso = (c: C) => (usadas.includes(c.id) ? usadas.indexOf(c.id) : usadas.length)
  return [...categorias].sort((a, b) => peso(a) - peso(b))
}
