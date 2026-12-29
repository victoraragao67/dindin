import { describe, expect, it } from 'vitest'
import { separarGastos } from './escopo'
import { porRegra } from './regra'
import { categoriaPorLugar, numerosDoTexto, parcelasDoTexto, valorPorRegra } from './texto'
import { palavrasDe } from './aprender'
import { rotear } from '../agentes/rotear'

const eu = { id: 'a', apelido: 'Ana' }, parceiro = { id: 'b', apelido: 'Beto' }
const nomes = ['Mercado', 'Restaurante', 'Saúde', 'Transporte', 'Pet']
const categorias = nomes.map((nome, i) => ({ id: i + 1, nome, aliases: nome === 'Transporte' ? ['uber'] : [] }))
const ler = (texto: string, extra = {}) => porRegra({ texto, hoje: '2026-12-29', categorias, eu, parceiro, ...extra })
const valor = (t: string) => valorPorRegra(t, categorias)

describe('o caso real', () => {
  it.each([
    'Quarenta reais de padaria pago por mim', 'quarenta reais de padaria', 'padaria quarenta reais', 'Gastei quarenta na padaria',
    'paguei quarenta conto na padaria', '40 reais de padaria pago por mim', 'QUARENTA REAIS NA PADARIA',
  ])('%s', t => {
    expect(ler(t)).toMatchObject({ valor_centavos: 4000, categoria_id: 1, pagador_id: 'a', interpretado_por: 'regra' })
    expect(rotear(t, 'dindin', categorias, 'Beto')).toBe('registro')
  })
})

describe('valor por extenso', () => {
  it.each([
    ['quarenta na padaria', 4000], ['cento e vinte no mercado', 12000], ['quarenta e cinco e noventa', 4590],
    ['quarenta e cinco e noventa e nove de uber', 4599], ['mil e duzentos', 120000], ['mil duzentos e cinquenta reais', 125000],
    ['dois mil reais', 200000], ['mil reais de passagem', 100000], ['trezentas pratas, trezentos reais', 30000],
    ['cinco e cinquenta de café', 550], ['cento e noventa e noventa no mercado', 19090], ['dois reais', 200], ['um real', 100],
    ['vinte pila', 2000], ['três contos', 300], ['dois pães por dez reais', 1000], ['três cafés por quinze', 1500],
    ['jantar com três amigos, duzentos reais', 20000], ['trezentos reais em três vezes', 30000], ['dia vinte, oitenta reais no mercado', 8000],
    ['novecentos e noventa e nove reais', 99900], ['catorze reais', 1400],
  ])('%s', (t, centavos) => expect(valor(t)).toBe(centavos))

  it.each([
    'dois pães', 'três amigos', 'comprei doze ovos', 'nós dois no mercado', 'vinte e cinco de dezembro', 'às dez da noite', 'cem por cento', 'por cento',
    'uma pizza', 'mercado dia dez', 'jantar às oito', 'vinte trinta', 'vinte minutos de estacionamento', 'cinquenta centavos', 'até vinte de janeiro',
  ])('não é valor: %s', t => expect(numerosDoTexto(t)).toEqual([]))

  it('dois valores diferentes: não escolhe', () => expect(valor('mercado trinta reais e uber quarenta reais')).toBeNull())
  it('algarismos continuam iguais', () => {
    expect(numerosDoTexto('10 por cento').map(n => n.centavos)).toEqual([1000])
    expect(valor('2 mil de passagem')).toBe(200000)
    expect(valor('45,90 na padaria')).toBe(4590)
  })
  it('parcelas', () => expect(parcelasDoTexto('trezentos reais em três vezes')).toBe(3))
  it('o número não entra no que se aprende', () => expect(palavrasDe('trezentos reais na petz', [])).toEqual(['petz']))
})

describe('separar por extenso', () => {
  const partes = (t: string) => separarGastos(t, 'casal', categorias, 'Beto').map(g => [g.texto, g.escopo, valor(g.texto)])
  it('o "e" do número não corta; o dos gastos, sim', () => {
    expect(partes('quarenta e cinco e noventa na padaria e trinta reais de uber')).toEqual([
      ['quarenta e cinco e noventa na padaria', 'casal', 4590], ['trinta reais de uber', 'casal', 3000],
    ])
  })
  it('"só meu" antes do primeiro valor vale para todos, como nos algarismos', () => {
    for (const t of ['só meu quarenta reais de tênis e trinta reais de uber', 'só meu 40 reais de tênis e 30 reais de uber']) {
      expect(partes(t).map(p => p[1])).toEqual(['pessoal', 'pessoal'])
    }
  })
})

describe('lugares comuns', () => {
  it.each([
    ['padaria', 1], ['açougue', 1], ['hortifruti', 1], ['lanchonete', 2], ['café', 2], ['pizza', 2], ['duas pizzas', 2],
    ['estacionamento', 4], ['pedágio', 4], ['posto', 4], ['ração', 5], ['veterinária', 5], ['petshop', 5], ['pet shop', 5], ['exame', 3], ['remédios', 3],
  ])('%s', (t, id) => expect(categoriaPorLugar(t, categorias)).toBe(id))

  it('só se a categoria existir', () => {
    expect(ler('80 de ração', { categorias: categorias.filter(c => c.nome !== 'Pet') }).categoria_id).toBeNull()
    expect(categoriaPorLugar('80 de ração', [{ id: 9, nome: 'pets', aliases: [] }])).toBe(9)
  })
  it('perde para o que foi ensinado, para os apelidos e para o nome da categoria', () => {
    expect(ler('40 na padaria', { aprendizados: [{ termo: 'padaria', categoria_id: 2, pessoal: false }] }).categoria_id).toBe(2)
    expect(ler('40 na padaria', { categorias: [...categorias, { id: 9, nome: 'Lanches', aliases: ['padaria'] }] }).categoria_id).toBe(9)
    expect(ler('40 no posto de saúde').categoria_id).toBe(3)
  })
  it('"café" sozinho não vira gasto: pode ser item da lista', () => {
    expect(rotear('café', 'dindin', categorias, 'Beto')).toBe('duvida')
    expect(rotear('café', 'mercado', categorias, 'Beto')).toBe('lista')
    expect(rotear('dois pães', 'mercado', categorias, 'Beto')).toBe('lista')
  })
})
