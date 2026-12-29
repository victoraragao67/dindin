import { MANDA_POR, NA_LISTA, PEDE_ITEM } from '../agentes/rotear'
import { normalizar } from '../captura/texto'
import { conhecido, grupoDe, palavras, singular, type Grupo } from './grupos'

/** Do texto para os itens da lista, e quando dois nomes são o mesmo item. Sem I/O. */

export type ItemPedido = { nome: string; quantidade: number; unidade: string; grupo: Grupo }

export const MAX_PEDIDOS = 30

/** Igual a `chave_item` no banco (051): "Café ", "cafe" e "CAFÉ" são o mesmo item */
export const chaveItem = (nome: string) => normalizar(nome).trim().replace(/\s+/g, ' ')

const NUMEROS: Record<string, number> = {
  um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10, doze: 12,
}
const UNIDADE: Record<string, string> = {
  kg: 'kg', quilo: 'kg', quilos: 'kg', kilo: 'kg', kilos: 'kg', g: 'g', grama: 'g', gramas: 'g',
  l: 'l', lt: 'l', litro: 'l', litros: 'l', ml: 'ml', un: 'un', unidade: 'un', unidades: 'un',
}
/** "2 caixas de leite" são 2 leites */
const EMBALAGEM = /^(?:caix(?:a|inha)|pacote|pacotinho|lata|garrafa|pote|vidro|rolo|bandeja|barra|maco|pe|cacho)s?$/
const COMECO = /^(?:e|mais|tambem|ja|so|o|a|os|as|do|da|dos|das|de|que|me|ai|gente|amor|oi)\s+/
const FIM = /\s+(?:hoje|amanha|tambem|ai|em casa|la em casa|ja|ta|esta|tao|estao|pra (?:gente|casa|nos)|no mercado)$/

/** Corta o mesmo trecho no texto original: `normalizar` não muda o tamanho do que já veio em NFC. */
function tirar(texto: string, re: RegExp): { antes: string; depois: string } | null {
  const m = normalizar(texto).match(re)
  return m ? { antes: texto.slice(0, m.index!), depois: texto.slice(m.index! + m[0].length) } : null
}

function limpar(trecho: string): string {
  let t = trecho.replace(/[.!:]+(?=\s|$)/g, ' ').replace(/\s+/g, ' ').trim()
  // "o leite acabou": o item vem antes; "acabou o leite": vem depois
  for (const re of [NA_LISTA, PEDE_ITEM, new RegExp(`${MANDA_POR.source}(?=\\s|$)`)]) {
    for (let c = tirar(t, re); c; c = tirar(t, re)) t = (/[a-z]/i.test(c.depois) ? c.depois : c.antes).trim()
  }
  for (let c = tirar(t, COMECO); c; c = tirar(t, COMECO)) t = c.depois.trim()
  for (let c = tirar(` ${t}`, FIM); c && c.antes.trim(); c = tirar(` ${t}`, FIM)) t = c.antes.trim()
  return t
}

function umItem(trecho: string): ItemPedido | null {
  let t = limpar(trecho)
  let quantidade = 1
  let unidade = 'un'

  const duzia = normalizar(t).match(/^(?:(meia)\s+|uma?\s+|(\d{1,2})\s+)?duzias?\s+(?:de\s+)?/)
  const numero = normalizar(t).match(/^(\d{1,4}(?:[.,]\d{1,3})?)\s*(?:x\s+)?/)
  const palavra = normalizar(t).match(/^([a-z]+)\s+/)
  if (duzia) {
    quantidade = duzia[1] ? 6 : 12 * Number(duzia[2] ?? 1)
    t = t.slice(duzia[0].length)
  } else if (numero) {
    quantidade = Number(numero[1].replace(',', '.'))
    t = t.slice(numero[0].length)
  } else if (palavra && NUMEROS[palavra[1]]) {
    quantidade = NUMEROS[palavra[1]]
    t = t.slice(palavra[0].length)
  }

  const m = normalizar(t).match(/^([a-z]+)\s+(?:de\s+)?/)
  if (m && UNIDADE[m[1]] && (numero || palavra)) {
    unidade = UNIDADE[m[1]]
    t = t.slice(m[0].length)
  } else if (m && / de $/.test(m[0]) && EMBALAGEM.test(m[1])) {
    t = t.slice(m[0].length)
  }

  t = t.trim().slice(0, 80).trim()
  if (!/[a-z]/i.test(normalizar(t)) || !(quantidade > 0)) return null
  // "2 detergentes" e "acabou o detergente" são o mesmo item; marca no plural fica como está
  const noSingular = t.split(' ').map(singular).join(' ')
  if (noSingular !== t && (quantidade > 1 || conhecido(t))) t = noSingular
  const nome = t[0].toLocaleUpperCase('pt-BR') + t.slice(1)
  return { nome, quantidade, unidade, grupo: grupoDe(nome) }
}

/** "Acabou café, leite e 2 detergentes" → três itens. O repetido entra uma vez, com a maior quantidade. */
export function itensDoTexto(texto: string): ItemPedido[] {
  const itens = new Map<string, ItemPedido>()
  const pedido = texto.normalize('NFC').replace(/\b(?:por favor|pfv?|obrigad[oa])\b/gi, ' ')
  for (const trecho of pedido.split(/[\n;]|,(?!\d)|\s+e\s+/i)) {
    const item = umItem(trecho)
    if (!item) continue
    const chave = chaveItem(item.nome)
    const antes = itens.get(chave)
    itens.set(chave, antes ? { ...antes, quantidade: Math.max(antes.quantidade, item.quantidade) } : item)
  }
  return Array.from(itens.values()).slice(0, MAX_PEDIDOS)
}

const TAMANHO = /^\d|^(?:kg|g|l|ml|un|cm|m|de|do|da|com|sem|para|em)$/

/**
 * Quanto `nome` se afasta de `pedido`: 0 = igual, 1 = uma palavra a mais…
 * null = não é o mesmo. A notinha diz "Leite integral 1 L"; a lista, "leite".
 */
export function distancia(pedido: string, nome: string): number | null {
  if (chaveItem(pedido) === chaveItem(nome)) return 0
  const a = palavras(pedido).filter(p => !TAMANHO.test(p))
  const b = palavras(nome).filter(p => !TAMANHO.test(p))
  // A primeira palavra diz o que é: "leite" não é "pão de leite"
  if (!a.length || a[0] !== b[0] || !a.every(p => b.includes(p))) return null
  return 0.5 + b.filter(p => !a.includes(p)).length
}

/** O mais parecido; no empate, o que vier primeiro. */
export function maisParecido<T>(pedido: string, opcoes: T[], nomeDe: (o: T) => string): T | null {
  let melhor: { o: T; d: number } | null = null
  for (const o of opcoes) {
    const d = distancia(pedido, nomeDe(o))
    if (d !== null && (!melhor || d < melhor.d)) melhor = { o, d }
  }
  return melhor?.o ?? null
}
