import { describe, expect, it } from 'vitest'
import { cruzou, mediaDos, notasCabe, tituloCabe, veredito, type Cabe } from './cabe'

const base: Cabe = {
  escopo: 'casal', categoria: { id: 1, nome: 'Restaurante' }, valor: 20000, parcelas: 1, gasto: 38000, fixas: 0, teto: 60000,
  media: null, projecao: null, ultimoDia: 31, mes: '2026-12-01', criar: null,
}
const limpa = (s: string) => s.replace(/\u00a0/g, ' ')
const titulo = (m: Partial<Cabe>) => limpa(tituloCabe({ ...base, ...m }))
const notas = (m: Partial<Cabe>) => notasCabe({ ...base, ...m }).map(limpa)

it('veredito no limite exato', () => {
  expect([[8999, 10000], [9000, 10000], [9001, 10000], [10000, 10000], [10001, 10000]].map(([a, b]) => veredito(a, b))).toEqual(['da', 'da', 'limite', 'limite', 'passa'])
})

describe('frases', () => {
  it('com teto', () => {
    expect(titulo({})).toBe('Dá, mas fecha no limite.')
    expect(notas({})).toEqual(['Sobram R$ 20 até dia 31.'])
    expect(titulo({ valor: 16000 })).toBe('Dá: cabe no teto de Restaurante.')
    expect(titulo({ valor: 30000 })).toBe('Passa R$ 80 do teto.')
    expect(notas({ valor: 30000 })).toEqual([])
    expect(notas({ gasto: 65000 })).toEqual(['Já tinha passado R$ 50 antes desta compra.'])
    expect(titulo({ valor: null })).toBe('Sobram R$ 220 no teto de Restaurante.')
    expect(titulo({ valor: null, gasto: 65000 })).toBe('Restaurante já passou R$ 50 do teto.')
  })
  it('sem teto, compara com a média e diz que não há teto', () => {
    const sem = { teto: null, media: mediaDos([30000, 50000, 40000]) }
    expect(titulo(sem)).toBe('Não há teto definido para Restaurante.')
    expect(notas(sem)).toEqual(['Fica R$ 180 acima da média dos 3 meses anteriores.'])
    expect(notas({ teto: null })).toEqual(['Também não há meses anteriores para comparar.'])
  })
  it('contas fixas, parcelas e projeção à vista', () => {
    expect(notas({ fixas: 5000, parcelas: 3, projecao: 55000 })).toEqual([
      'Inclui R$ 50 de contas fixas do mês.', 'Em 3x, entram R$ 200 neste mês.', 'Sobram R$ 20 até dia 31.',
      'No ritmo de agora, Restaurante fecha o mês em R$ 550, sem contar esta compra.',
    ])
  })
  it('nunca diz que a pessoa pode pagar', () => {
    for (const valor of [1000, 20000, 90000, null]) for (const teto of [60000, null]) expect(titulo({ valor, teto }) + notas({ valor, teto })).not.toMatch(/pode|exager/)
  })
})

it('teto: só quando cruza', () => {
  expect([[80000, 81000], [80000, 80999], [81000, 85000], [80000, 90000], [90000, 95000], [0, 200000]].map(([a, d]) => cruzou(a, d, 90000)))
    .toEqual([90, null, null, 100, null, 100])
  expect(cruzou(0, 100, 0)).toBeNull()
})
