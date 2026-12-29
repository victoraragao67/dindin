/**
 * "Já dá para cobrar": quando avisar e o que dizer. Sem I/O.
 * comArtigo espelha web/lib/racha/dividir.ts: mudar juntos.
 */

/** Linha de v_a_receber, já filtrada por casal e por quem recebe */
export type RachaAberto = {
  racha_id: string
  escopo: 'casal' | 'pessoal'
  titulo: string
  falta_centavos: number
  cobrar_em: string
  lembretes: number
}

export const MAX_LEMBRETES = 3
const REPETE_DIAS = 7

/** No dia de cobrar e a cada 7 dias, até 3 vezes. */
export function paraCobrar(rachas: RachaAberto[], hoje: string): RachaAberto[] {
  return rachas.filter(r => {
    const dias = Math.round((Date.parse(hoje) - Date.parse(r.cobrar_em)) / 86_400_000)
    return dias >= 0 && dias % REPETE_DIAS === 0 && r.lembretes < MAX_LEMBRETES
  })
}

/** "do jantar", "da festa"; título escrito pela pessoa fica entre aspas */
function deQue(titulo: string): string {
  const t = titulo[0].toLowerCase() + titulo.slice(1)
  if (/^(?:confraternização|festa|pizza|viagem|cerveja|comemoração|ceia)(?=\s|$)/.test(t)) return `da ${t}`
  if (/^(?:jantar|almoço|churrasco|aniversário|happy hour|bar|café)(?=\s|$)/.test(t)) return `do ${t}`
  return `de “${titulo}”`
}

/** O título só aparece quando é um racha só, e do casal: o aviso fica à vista na tela bloqueada. */
export function textoDoAviso(rachas: RachaAberto[], fmt: (centavos: number) => string): string {
  const total = fmt(rachas.reduce((s, r) => s + r.falta_centavos, 0))
  return rachas.length === 1 && rachas[0].escopo === 'casal'
    ? `Faltam ${total} ${deQue(rachas[0].titulo)}. Quer cobrar?`
    : `Você tem ${total} a receber`
}
