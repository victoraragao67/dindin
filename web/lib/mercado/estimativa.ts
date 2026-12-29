import { chaveItem, distancia, maisParecido } from './itens'

/** Total estimado e "Costuma faltar". Só contas; nada aqui vem da IA. */

/** Última vez que o casal pagou por um item, tirada das notinhas */
export type Preco = { nome: string; unidade: string; quantidade: number; valor_centavos: number }

export type ItemDeSempre = { chave: string; nome: string; grupo: string; ultima_compra: string; intervalo_dias: number | null }

type NaLista = { nome: string; quantidade: number; unidade: string }

/** `precos` do mais recente ao mais antigo. Unidade diferente conta como sem preço. */
export function estimar(itens: NaLista[], precos: Preco[]): { centavos: number; comPreco: number; mostrar: boolean } {
  let centavos = 0
  let comPreco = 0
  for (const i of itens) {
    const p = maisParecido(i.nome, precos.filter(x => x.unidade === i.unidade && x.quantidade > 0), x => x.nome)
    if (!p) continue
    comPreco++
    centavos += Math.round((p.valor_centavos * i.quantidade) / p.quantidade)
  }
  // Abaixo de R$ 1, "uns R$ 0" não diz nada
  return { centavos, comPreco, mostrar: itens.length > 0 && comPreco * 2 >= itens.length && centavos >= 100 }
}

/** "uns R$ 96": sem centavos, porque é estimativa */
export const reaisRedondos = (centavos: number) => `R$\u00a0${Math.round(centavos / 100).toLocaleString('pt-BR')}`

export const diasEntre = (de: string, ate: string) =>
  Math.round((Date.parse(`${ate}T00:00:00Z`) - Date.parse(`${de}T00:00:00Z`)) / 86_400_000)

export type Sugestao = ItemDeSempre & { intervalo_dias: number; dias: number }

export const MAX_SUGESTOES = 3
export const ADIAR_DIAS = 7

/** `adiadas`: chave → dia até quando não sugerir. Primeiro o que está mais atrasado. */
export function sugerir(
  deSempre: ItemDeSempre[], naLista: { nome: string }[], hoje: string, adiadas: Record<string, string>,
): Sugestao[] {
  return deSempre
    .filter((s): s is ItemDeSempre & { intervalo_dias: number } => !!s.intervalo_dias)
    .map(s => ({ ...s, dias: diasEntre(s.ultima_compra, hoje) }))
    .filter(s => s.dias >= s.intervalo_dias * 0.9
      && !(adiadas[s.chave] > hoje)
      && !naLista.some(i => chaveItem(i.nome) === s.chave || distancia(i.nome, s.nome) !== null))
    .sort((a, b) => b.dias / b.intervalo_dias - a.dias / a.intervalo_dias)
    .slice(0, MAX_SUGESTOES)
}
