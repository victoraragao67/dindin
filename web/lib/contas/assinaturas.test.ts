import { describe, expect, it } from 'vitest'
import { adiadaAte, horaDeRevisar, pareceAssinatura, tituloRevisao } from './assinaturas'

const a = (valor_centavos: number, revisada_em: string | null = null) => ({ id: 'x', descricao: 'x', valor_centavos, revisada_em })

describe('assinaturas', () => {
  it.each(['Netflix', 'Spotify família', 'Academia', 'Smart Fit', 'iCloud 200 GB', 'Clube do vinho', 'Max', 'Disney+'])('%s parece', n =>
    expect(pareceAssinatura(n)).toBe(true))
  it.each(['Aluguel', 'Água', 'Luz', 'Condomínio', 'Internet', 'Escola do Max', 'Plano de saúde', ''])('%s não parece', n =>
    expect(pareceAssinatura(n)).toBe(false))
  it('título com o total do mês e do ano', () => {
    const cinco = [a(5590), a(3490), a(12000), a(990), a(4930)]
    expect(tituloRevisao(cinco, true)).toBe('Vocês pagam R$\u00a0270 por mês em 5 assinaturas, R$\u00a03.240 por ano. Ainda usam?')
    expect(tituloRevisao([a(1000)], false)).toBe('Você paga R$\u00a010 por mês em 1 assinatura, R$\u00a0120 por ano. Ainda usa?')
  })
  it('na primeira visita e a cada 90 dias', () => {
    expect(horaDeRevisar([], '2026-12-29')).toBe(false)
    expect(horaDeRevisar([a(1)], '2026-12-29')).toBe(true)
    expect(horaDeRevisar([a(1, '2026-10-01')], '2026-12-29')).toBe(false)
    expect(horaDeRevisar([a(1, '2026-09-30')], '2026-12-29')).toBe(true)
    expect(horaDeRevisar([a(1, '2026-12-01'), a(1)], '2026-12-29')).toBe(false)
  })
  it('"Agora não" espera 7 dias', () => expect(adiadaAte('2026-12-29')).toBe('2027-01-05'))
})
