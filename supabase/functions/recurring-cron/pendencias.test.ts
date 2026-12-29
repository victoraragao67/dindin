// Roda com o Vitest de web/ (describe, it e expect são globais)
import { avisoDe, deveAvisar, mesAnterior, pendencias, type Conta, type Excecao } from './pendencias'

const conta = (id: string, dia: number, extra: Partial<Conta> = {}): Conta => ({
  id, casal_id: 'c', pagador_id: 'ana', descricao: id, valor_centavos: 8000, dia_do_mes: dia, perguntar_desde: '2026-01-01', ...extra,
})
const excecao = (template_id: string, competencia: string, extra: Partial<Excecao> = {}): Excecao => ({
  template_id, competencia, pulada: false, perguntar_em: null, lembretes: 0, updated_at: '2027-01-01T11:00:00Z', ...extra,
})
const venc = (...a: Parameters<typeof pendencias>) => pendencias(...a).map(p => `${p.conta.id} ${p.vencimento}`)

describe('pendencias', () => {
  it('virada do ano: a do mês anterior sem resposta continua, com a data dela', () => {
    expect(mesAnterior('2027-01-01')).toBe('2026-12-01')
    expect(venc([conta('Água', 1), conta('Luz', 28)], [], [], '2027-01-01'))
      .toEqual(['Água 2026-12-01', 'Luz 2026-12-28', 'Água 2027-01-01'])
  })
  it('registrada, pulada, adiada, futura e anterior ao "perguntar desde" ficam fora', () => {
    const contas = [
      conta('paga', 5), conta('pulada', 5), conta('adiada', 5), conta('volta', 5), conta('futura', 11),
      conta('reativada', 5, { perguntar_desde: '2027-01-08' }),
    ].map(c => ({ ...c, perguntar_desde: c.id === 'reativada' ? c.perguntar_desde : '2027-01-01' }))
    expect(venc(contas, [{ recurring_template_id: 'paga', data_compra: '2027-01-05' }], [
      excecao('pulada', '2027-01-01', { pulada: true }),
      excecao('adiada', '2027-01-01', { perguntar_em: '2027-01-11' }),
      excecao('volta', '2027-01-01', { perguntar_em: '2027-01-10' }),
    ], '2027-01-10')).toEqual(['volta 2027-01-05'])
  })
})

it('avisa no dia, 1 e 3 dias depois, e para', () => {
  let e: Excecao[] = []
  const avisados: string[] = []
  for (let d = 5; d <= 20; d++) {
    const hoje = `2027-01-${String(d).padStart(2, '0')}`
    const [p] = pendencias([conta('Água', 5, { perguntar_desde: '2027-01-01' })], [], e, hoje)
    if (!deveAvisar(p, hoje)) continue
    avisados.push(hoje)
    e = [excecao('Água', '2027-01-01', { lembretes: p.lembretes + 1, updated_at: `${hoje}T11:00:00Z` })]
  }
  expect(avisados).toEqual(['2027-01-05', '2027-01-06', '2027-01-08'])
})

it('"pergunte amanhã" volta no dia pedido, mesmo depois do último lembrete', () => {
  const e = [excecao('Água', '2027-01-01', { lembretes: 3, perguntar_em: '2027-01-12', updated_at: '2027-01-11T15:00:00Z' })]
  const contas = [conta('Água', 5, { perguntar_desde: '2027-01-01' })]
  expect(pendencias(contas, [], e, '2027-01-11')).toEqual([])
  expect(deveAvisar(pendencias(contas, [], e, '2027-01-12')[0], '2027-01-12')).toBe(true)
  expect(deveAvisar(pendencias(contas, [], e, '2027-01-13')[0], '2027-01-13')).toBe(false)
})

it('texto do aviso', () => {
  const p = (hoje: string, ...c: Conta[]) => avisoDe(pendencias(c.map(x => ({ ...x, perguntar_desde: '2027-01-01' })), [], [], hoje), hoje)
  expect(p('2027-01-05', conta('Água', 5))).toBe('Hoje vence: Água, R$ 80. Posso registrar?')
  expect(p('2027-01-06', conta('Água', 5, { valor_centavos: 123456 }))).toBe('Água venceu em 05/01, R$ 1.234,56. Posso registrar?')
  expect(p('2027-01-05', conta('Água', 5), conta('Luz', 5))).toBe('Hoje vencem 2 contas. Posso registrar?')
  expect(p('2027-01-06', conta('Água', 5), conta('Luz', 6))).toBe('2 contas esperando resposta. Posso registrar?')
})
