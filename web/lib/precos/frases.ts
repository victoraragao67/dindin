import type { Cesta } from './cesta'
import type { ResumoPrecos } from './resumo'

/**
 * As frases dos preços. Separado das contas: a tela carrega só isto, e um
 * pedaço comum grande sairia sem nome do build e faltaria sem internet.
 */

/** "dezembro" */
export const nomeDoMes = (mes: string) =>
  new Intl.DateTimeFormat('pt-BR', { month: 'long', timeZone: 'UTC' }).format(new Date(`${mes.slice(0, 7)}-01T00:00:00Z`))

/** "A mesma cesta ficou 6% mais cara que em novembro." */
export function fraseDaCesta({ mes, anterior, pct }: Cesta, hoje: string): string {
  const deste = mes.slice(0, 7) === hoje.slice(0, 7)
  const comeco = deste ? 'A mesma cesta' : `Em ${nomeDoMes(mes)}, a mesma cesta`
  if (pct === 0) return `${comeco} custou o mesmo que em ${nomeDoMes(anterior)}.`
  return `${comeco} ficou ${Math.abs(pct)}% mais ${pct > 0 ? 'cara' : 'barata'} que em ${nomeDoMes(anterior)}.`
}

export type Conclusao = { titulo: string; base: string }

/** O título é sempre a conclusão, e embaixo vem de onde ela saiu. */
export function concluir(r: ResumoPrecos, hoje: string): Conclusao {
  if (r.notinhas === 0) {
    return { titulo: 'Preciso de duas notinhas para comparar. Tem alguma guardada?', base: 'As próximas que você fotografar também contam.' }
  }
  if (r.cesta) {
    return { titulo: fraseDaCesta(r.cesta, hoje), base: `Comparei os ${r.cesta.itens} itens comprados nos dois meses, pelas suas notinhas.` }
  }
  const [m] = r.mudancas
  if (r.comparados > 0) {
    return {
      titulo: m ? `${m.nome} ${m.pct > 0 ? 'subiu' : 'caiu'} ${Math.abs(m.pct)}%.` : 'Nenhum preço mudou.',
      base: `Comparei ${r.comparados === 1 ? '1 item comprado' : `${r.comparados} itens comprados`} mais de uma vez. Para comparar a cesta, preciso de 5 itens em dois meses seguidos.`,
    }
  }
  return r.notinhas === 1
    ? { titulo: 'Já tenho uma notinha. Com mais uma, comparo os preços.', base: 'Precisa ser de outro dia e ter algum item igual.' }
    : { titulo: 'Ainda não dá para comparar.', base: 'Nenhum item apareceu igual em duas compras. Com mais notinhas, isso muda.' }
}

/** "R$ 39,90 o quilo" */
export const porUnidade = (unidade: string) => ({ kg: ' o quilo', l: ' o litro', g: ' o grama', ml: ' o ml' }[unidade] ?? '')
