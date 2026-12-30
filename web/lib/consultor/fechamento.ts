import type { Escopo } from '../captura/escopo'
import { reais } from '../contas/agrupar'
import type { Divida } from '../saldo'

/** O fechamento do mês. Sem I/O, texto pronto. */

export type Mudanca = { nome: string; antes: number; agora: number }
export type Fechamento = {
  escopo: Escopo
  mes: string
  total: number
  /** null = o mês anterior não tem gasto para comparar */
  antes: number | null
  mudancas: Mudanca[]
  divida: Divida | null
  /** Contas do mês ainda sem resposta: enquanto houver, não fecha */
  faltam: number
}

type Linha = { categoria_id: number; nome: string; centavos: number }

/** As três maiores, para cima ou para baixo */
export function maioresMudancas(agora: Linha[], antes: Linha[]): Mudanca[] {
  const soma = (l: Linha[], id: number) => l.filter(x => x.categoria_id === id).reduce((s, x) => s + x.centavos, 0)
  const nomes = new Map([...antes, ...agora].map(l => [l.categoria_id, l.nome]))
  return Array.from(nomes, ([id, nome]) => ({ nome, antes: soma(antes, id), agora: soma(agora, id) }))
    .filter(m => m.agora !== m.antes)
    .sort((a, b) => Math.abs(b.agora - b.antes) - Math.abs(a.agora - a.antes))
    .slice(0, 3)
}

/** Dia 1 ao 5: a janela em que o Juízo fecha o mês sem ninguém pedir */
export const naJanela = (hoje: string) => Number(hoje.slice(8)) <= 5

export function fraseMudanca({ antes, agora }: Mudanca): string {
  const d = agora - antes
  return `${reais(Math.abs(d))} a ${d > 0 ? 'mais' : 'menos'}`
}
