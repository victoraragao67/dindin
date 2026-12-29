/**
 * Quem deve a quem, juntando o saldo do dia a dia e o desequilíbrio das contas
 * fixas. Conta única: Painel e conversa precisam mostrar o mesmo número.
 */

export type SaldoVariavel = { devedor_id: string; credor_id: string; valor_centavos: number }
export type PessoaSaldo = { id: string; apelido: string }
export type DesequilibrioFixo = { apelido: string; saldo_liquido_centavos: number }

export type Divida = {
  valor: number
  devedorId: string
  credorId: string
  devedorApelido: string
  credorApelido: string
}

/** Abaixo disso o desequilíbrio das contas fixas não entra na conta (R$ 50). */
const MINIMO_FIXAS_CENTAVOS = 5000

export function calcularSaldo(
  saldo: SaldoVariavel | null,
  pessoas: PessoaSaldo[],
  fixas: DesequilibrioFixo[],
): { divida: Divida | null; imbalanceCentavos: number; nomeCredorRec: string } {
  const credorRec         = fixas.find(r => r.saldo_liquido_centavos > 0)
  const imbalanceCentavos = credorRec?.saldo_liquido_centavos ?? 0
  const nomeCredorRec     = credorRec?.apelido ?? ''
  const nomeDevedorRec    = fixas.find(r => r.apelido !== nomeCredorRec)?.apelido ?? ''

  const apelidoDe      = (id: string) => pessoas.find(p => p.id === id)?.apelido ?? ''
  const variavel       = saldo?.valor_centavos ?? 0
  const nomeCredorVar  = saldo ? apelidoDe(saldo.credor_id) : ''
  const nomeDevedorVar = saldo ? apelidoDe(saldo.devedor_id) : ''

  let valor   = variavel
  let devedor = nomeDevedorVar
  let credor  = nomeCredorVar

  if (imbalanceCentavos >= MINIMO_FIXAS_CENTAVOS) {
    if (!saldo) {
      valor   = imbalanceCentavos
      devedor = nomeDevedorRec
      credor  = nomeCredorRec
    } else if (nomeCredorVar === nomeCredorRec) {
      valor = variavel + imbalanceCentavos
    } else {
      // Sentidos opostos: um abate o outro
      valor = Math.abs(variavel - imbalanceCentavos)
      if (variavel < imbalanceCentavos) {
        devedor = nomeCredorVar
        credor  = nomeDevedorVar
      }
    }
  }

  const idDe = (apelido: string) => pessoas.find(p => p.apelido === apelido)?.id ?? ''
  return {
    divida: valor > 0
      ? { valor, devedorId: idDe(devedor), credorId: idDe(credor), devedorApelido: devedor, credorApelido: credor }
      : null,
    imbalanceCentavos,
    nomeCredorRec,
  }
}
