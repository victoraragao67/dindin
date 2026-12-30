import { normalizar, type CategoriaCaptura } from '../captura/texto'
import { refazer } from '../consultor/pedido'
import { mesDaPergunta, MES_DITO, ULTIMOS_MAX } from './entender'
import type { Anterior, Consulta } from './tipos'

/**
 * "E em novembro?", "e restaurante?", "mostra mais": a pergunta de antes com
 * uma parte trocada. Só regras, e só a frase inteira. null = não é continuação.
 * O aparelho guarda função e filtros por 10 minutos, nunca valores.
 */

export const VALE_MS = 10 * 60_000

const SO_MES = new RegExp(`^(?:(?:em|n?o|d[eo]|n?est[ea]|n?ess[ea])\\s+)*${MES_DITO}$`)
const MAIS = /^(?:(?:me\s+)?(?:mostr[ae]r?|ver|quero(?:\s+ver)?)\s+)?mais$/
const EU = /^(?:so\s+)?(?:eu|meus?|minhas?|(?:o|a|d[oa])\s+(?:meu|minha)|pra\s+mim)$/
const CASAL = /^(?:so\s+)?(?:(?:o|a|d[oa])\s+)?(?:casal|gente|nos(?:\s+dois)?|noss[oa]s?)$/
const TUDO = /^(?:(?:no|o|de)\s+)?(?:total|tudo|geral)$/
const LIGA = /^(?:(?:so|em|n[oa]s?|d[eoa]s?|com|os?|as?)\s+)+/

const semS = (s: string) => normalizar(s).trim().replace(/s$/, '')

type Contexto = { texto: string; hoje: string; categorias: CategoriaCaptura[]; parceiro: string | null }

export function continuar({ texto, hoje, categorias, parceiro }: Contexto, anterior: Anterior | null): Consulta | null {
  const t = normalizar(texto).replace(/[?!.,\s]+/g, ' ').trim().replace(/^e\s+/, '')
  if (!t) return null

  if (anterior?.funcao === 'cabe') {
    const outra = refazer(texto, categorias, anterior)
    if (outra) return outra
  }
  if (SO_MES.test(t)) {
    const mes = mesDaPergunta(texto, hoje)
    if (!mes) return { funcao: 'fora', motivo: 'periodo' }
    if (!anterior || !('mes' in anterior)) return { funcao: 'de_que', mes }
    if (anterior.funcao === 'itens_mercado') return { funcao: 'itens_mercado', mes }
    if (anterior.funcao === 'fechamento') return { ...anterior, mes: mes < `${hoje.slice(0, 7)}-01` ? mes : anterior.mes }
    return { ...anterior, mes, ...(mes !== anterior.mes && { comparar: anterior.mes }) }
  }

  const alvo = t.replace(LIGA, '')
  // Do outro, só ele sabe: a recusa de sempre
  if (parceiro && (alvo === normalizar(parceiro).trim() || /^(?:ele|ela)$/.test(alvo))) return { funcao: 'fora', motivo: 'pessoa' }
  if (!anterior) return null

  if (MAIS.test(t)) {
    return anterior.funcao === 'ultimos' ? { ...anterior, n: Math.min(Math.max(anterior.n * 2, 10), ULTIMOS_MAX) } : null
  }
  if (EU.test(t) || CASAL.test(t)) {
    const eu = EU.test(t)
    if (anterior.funcao === 'cabe' || anterior.funcao === 'sobra' || anterior.funcao === 'fechamento') return { ...anterior, escopo: eu ? 'pessoal' : 'casal' }
    if (anterior.funcao === 'ultimos') return { ...anterior, escopo: eu ? 'meus' : 'casal' }
    if (anterior.funcao !== 'casal_mes' && anterior.funcao !== 'meu_mes') return null
    return { funcao: eu ? 'meu_mes' : 'casal_mes', mes: anterior.mes, categoria_id: anterior.categoria_id }
  }
  if (!('categoria_id' in anterior)) return null
  if (TUDO.test(t)) return { ...anterior, categoria_id: null }
  const categoria = categorias.find(c => [c.nome, ...c.aliases].some(n => semS(n) === semS(alvo)))
  return categoria ? { ...anterior, categoria_id: categoria.id } : null
}
