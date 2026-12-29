import { describe, expect, it } from 'vitest'
import { calcularSaldo } from './saldo'

const pessoas = [{ id: 'a', apelido: 'Ana' }, { id: 'b', apelido: 'Beto' }]
const anaDeve = (valor_centavos: number) => ({ devedor_id: 'a', credor_id: 'b', valor_centavos })
const fixas = (ana: number) => [
  { apelido: 'Ana', saldo_liquido_centavos: ana },
  { apelido: 'Beto', saldo_liquido_centavos: -ana },
]

describe('calcularSaldo', () => {
  it('sem nada, ninguém deve', () => {
    expect(calcularSaldo(null, pessoas, []).divida).toBeNull()
  })
  it('só gastos do dia a dia', () => {
    expect(calcularSaldo(anaDeve(1234), pessoas, []).divida).toEqual({
      valor: 1234, devedorId: 'a', credorId: 'b', devedorApelido: 'Ana', credorApelido: 'Beto',
    })
  })
  it('ignora desequilíbrio das fixas abaixo de R$ 50', () => {
    expect(calcularSaldo(anaDeve(1000), pessoas, fixas(4999)).divida?.valor).toBe(1000)
  })
  it('só contas fixas', () => {
    expect(calcularSaldo(null, pessoas, fixas(5000)).divida).toMatchObject({ valor: 5000, devedorApelido: 'Beto' })
  })
  it('mesmo credor soma', () => {
    expect(calcularSaldo(anaDeve(1000), pessoas, fixas(-6000)).divida).toMatchObject({ valor: 7000, devedorApelido: 'Ana' })
  })
  it('sentidos opostos abatem e podem inverter', () => {
    expect(calcularSaldo(anaDeve(9000), pessoas, fixas(6000)).divida).toMatchObject({ valor: 3000, devedorApelido: 'Ana' })
    expect(calcularSaldo(anaDeve(1000), pessoas, fixas(6000)).divida).toMatchObject({ valor: 5000, devedorApelido: 'Beto' })
    expect(calcularSaldo(anaDeve(6000), pessoas, fixas(6000)).divida).toBeNull()
  })
})
