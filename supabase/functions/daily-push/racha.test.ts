import { paraCobrar, textoDoAviso, type RachaAberto } from './racha'

const r = (extra: Partial<RachaAberto> = {}): RachaAberto =>
  ({ racha_id: 'r', escopo: 'casal', titulo: 'Jantar', falta_centavos: 12000, cobrar_em: '2026-12-20', lembretes: 0, ...extra })
const fmt = (c: number) => `R$ ${c / 100}`

describe('paraCobrar', () => {
  it('no dia e a cada 7 dias', () => {
    const dias = Array.from({ length: 20 }, (_, i) => `2026-12-${String(12 + i).padStart(2, '0')}`)
    expect(dias.filter(d => paraCobrar([r()], d).length)).toEqual(['2026-12-20', '2026-12-27'])
  })
  it('no máximo 3 vezes', () => {
    expect(paraCobrar([r({ lembretes: 2 })], '2027-01-03')).toHaveLength(1)
    expect(paraCobrar([r({ lembretes: 3 })], '2027-01-10')).toHaveLength(0)
  })
})

describe('textoDoAviso', () => {
  it('do casal, com o título', () => {
    expect(textoDoAviso([r()], fmt)).toBe('Faltam R$ 120 do jantar. Quer cobrar?')
    expect(textoDoAviso([r({ titulo: 'Confraternização de amigos' })], fmt)).toBe('Faltam R$ 120 da confraternização de amigos. Quer cobrar?')
    expect(textoDoAviso([r({ titulo: 'Sushi' })], fmt)).toBe('Faltam R$ 120 de “Sushi”. Quer cobrar?')
  })
  it('pessoal, ou mais de um: sem título', () => {
    expect(textoDoAviso([r({ escopo: 'pessoal', titulo: 'Bar', falta_centavos: 6000 })], fmt)).toBe('Você tem R$ 60 a receber')
    expect(textoDoAviso([r(), r({ escopo: 'pessoal', titulo: 'Bar', falta_centavos: 6000 })], fmt)).toBe('Você tem R$ 180 a receber')
  })
})
