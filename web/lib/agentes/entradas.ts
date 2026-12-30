import type { Escopo } from '../captura/escopo'
import { normalizar } from '../captura/texto'
import { reais } from '../contas/agrupar'
import type { Variacao } from '../perguntas/tipos'
import { porUnidade } from '../precos/frases'

/**
 * Depois de "Registrado", outro agente pode puxar um assunto. Função pura, no
 * máximo uma entrada por mensagem. O gasto "Só meu" nunca gera entrada.
 */

export type Fato = {
  escopo: Escopo
  categoria: string
  notinha: boolean
  /** O que subiu nesta notinha, se o aparelho já sabe */
  variacoes: Variacao[]
}
export type Entrada = { tipo: 'lista' | 'subiu'; chave: string; texto: string }
/** Dia da última vez de cada entrada, e dia em que cada tipo ouviu "Agora não" */
export type Vistas = { vistas: Record<string, string>; caladas: Record<string, string> }
export const NADA_VISTO: Vistas = { vistas: {}, caladas: {} }

type Contexto = { naLista: number; hoje: string; vistas: Vistas }

export function entrada(fatos: Fato[], { naLista, hoje, vistas }: Contexto): Entrada | null {
  const doCasal = fatos.filter(f => f.escopo === 'casal')
  const candidatas: Entrada[] = []

  const [subiu] = doCasal.filter(f => f.notinha).flatMap(f => f.variacoes)
    .filter(v => v.centavos > 0 && !v.conferir).sort((a, b) => b.centavos - a.centavos)
  if (subiu) {
    candidatas.push({
      tipo: 'subiu', chave: `subiu:${normalizar(subiu.nome)}`,
      texto: `${subiu.nome} subiu ${reais(subiu.centavos)}${porUnidade(subiu.unidade)} desde a última compra.`,
    })
  }
  if (naLista > 0 && doCasal.some(f => !f.notinha && /\b(?:super)?mercado\b/.test(normalizar(f.categoria)))) {
    candidatas.push({
      tipo: 'lista', chave: 'lista',
      texto: `Ainda tem ${naLista === 1 ? '1 coisa' : `${naLista} coisas`} na lista. Comprou alguma?`,
    })
  }
  return candidatas.find(e => vistas.caladas[e.tipo] !== hoje && vistas.vistas[e.chave] !== hoje) ?? null
}
