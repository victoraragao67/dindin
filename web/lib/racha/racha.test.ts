import { describe, expect, it } from 'vitest'
import { separarGastos, sinalDeEscopo } from '../captura/escopo'
import { normalizar, valorPorRegra } from '../captura/texto'
import { aReceber, comArtigo, dividir, parteDaCasa, proporcional, quandoFoi, textoCobranca, type Racha } from './dividir'
import { lerRacha } from './entender'
import { mencionaRacha } from './mencao'

const nada = (n: number) => Array<null>(n).fill(null)
const CATEGORIAS = [{ id: 1, nome: 'Mercado', aliases: ['supermercado'] }, { id: 2, nome: 'Restaurante', aliases: ['jantar', 'bar'] }]

describe('dividir', () => {
  it('R$ 200 para o casal e 3 amigos: R$ 40 cada, R$ 80 em casa', () => {
    expect(dividir(20000, 2, nada(3))).toEqual({ cada: 4000, partes: [4000, 4000, 4000], casa: 8000 })
  })
  it('a sobra dos centavos fica com o casal', () => {
    expect(dividir(10000, 2, nada(1))).toEqual({ cada: 3333, partes: [3333], casa: 6667 })
    expect(dividir(10000, 2, nada(2))).toEqual({ cada: 2500, partes: [2500, 2500], casa: 5000 })
    expect(dividir(10000, 1, nada(2))).toEqual({ cada: 3333, partes: [3333, 3333], casa: 3334 })
  })
  it('fecha com qualquer total e número de pessoas', () => {
    for (let total = 1; total < 4000; total += 37) for (let n = 1; n <= 30; n++) for (const casa of [1, 2]) {
      const c = dividir(total, casa, nada(n))
      if (!c) { expect(total).toBeLessThan(n + casa); continue }
      expect(c.partes.reduce((s, p) => s + p, 0) + c.casa).toBe(total)
      expect(c.casa).toBeGreaterThanOrEqual(c.cada * casa)
    }
  })
  it('valor escrito para um: os outros dividem o resto', () => {
    expect(dividir(20000, 2, [2000, null, null])).toEqual({ cada: 4500, partes: [2000, 4500, 4500], casa: 9000 })
  })
  it('não fecha: valor zero, ou os amigos pagam tudo', () => {
    expect(dividir(20000, 2, [0, null])).toBeNull()
    expect(dividir(20000, 2, [20000])).toBeNull()
    expect(dividir(20000, 1, [25000, null])).toBeNull()
    expect(dividir(3, 2, nada(3))).toBeNull()
  })
})

describe('mencionaRacha', () => {
  const m = (t: string, p: string | null | undefined = 'Bia') => mencionaRacha(normalizar(t), p)
  it('entende o pedido e a citação', () => {
    for (const t of ['racha com Ana, Beto e Caio', 'dividir com 3 amigos', 'rachar a conta com o Beto', 'dividi com minha irmã', '200 no mercado, racha com 2 amigos', 'racha com a Bia e Ana']) expect(m(t), t).toBe('verbo')
    for (const t of ['200 no mercado, jantar com 3 amigos', 'bar com amigos', 'cinema com uma amiga', '90 pizza eu e dois amigos', 'churrasco com os meus amigos']) expect(m(t), t).toBe('amigos')
  })
  it('dividir com quem é do casal não é racha', () => {
    for (const t of ['dividir com a Bia', 'racha com a Bia', 'dividir com ela', 'dividir com minha esposa', 'dividi em 3x com cartão', 'dividir em 3x', '50 presente do amigo secreto', 'presente para o amigo', 'rachei a tela do celular', 'gasolina com desconto']) expect(m(t), t).toBeNull()
  })
  it('sem saber quem é o outro, só o que não deixa dúvida', () => {
    expect(m('dividir com Bia', undefined)).toBeNull()
    expect(m('racha com Ana', undefined)).toBe('verbo')
    expect(m('dividir com 3 amigos', undefined)).toBe('verbo')
  })
})

describe('lerRacha', () => {
  const l = (t: string) => lerRacha(t, 'Bia')
  it('quantos, quem e o quê', () => {
    expect(l('200 no mercado, jantar com 3 amigos')).toEqual({ amigos: 3, nomes: [], titulo: 'Jantar' })
    expect(l('racha com Ana, Beto e Caio')).toEqual({ amigos: 3, nomes: ['Ana', 'Beto', 'Caio'], titulo: 'Confraternização de amigos' })
    expect(l('racha com ana, beto e caio, 200 no churrasco')).toEqual({ amigos: 3, nomes: ['Ana', 'Beto', 'Caio'], titulo: 'Churrasco' })
    expect(l('racha com Ana ontem').nomes).toEqual(['Ana'])
    expect(l('racha com João Silva e a Inês').nomes).toEqual(['João Silva', 'Inês'])
    expect(l('racha com Ana e mais 2 amigos').amigos).toBe(3)
    expect(l('pizza com dois amigos')).toEqual({ amigos: 2, nomes: [], titulo: 'Pizza' })
    expect(l('cinema com uma amiga').amigos).toBe(1)
  })
  it('o par não é amigo', () => expect(l('racha com a Bia e Ana')).toMatchObject({ amigos: 1, nomes: ['Ana'] }))
  it('sem número, pergunta', () => expect(l('200 no bar com amigos')).toMatchObject({ amigos: null, titulo: 'Bar' }))
  it('acentos em forma separada não deslocam os nomes', () => expect(l('racha do almoço, racha com Inês'.normalize('NFD')).nomes).toEqual(['Inês']))
})

describe('no texto do gasto', () => {
  it('o número de amigos não é valor nem outro gasto', () => {
    expect(valorPorRegra('200 no mercado, jantar com 3 amigos', CATEGORIAS)).toBe(20000)
    expect(valorPorRegra('jantar com 3 amigos', CATEGORIAS)).toBeNull()
    expect(separarGastos('200 no mercado, jantar com 3 amigos', 'casal', CATEGORIAS, 'Bia')).toHaveLength(1)
  })
  it('"dividir com amigos" não torna do casal um gasto só meu', () => {
    expect(sinalDeEscopo('60 no bar, dividir com 3 amigos', 'Bia')).toBeNull()
    expect(sinalDeEscopo('60 no bar, dividir com Ana', 'Bia')).toBeNull()
    expect(separarGastos('60 no bar, dividir com 3 amigos', 'pessoal', CATEGORIAS, 'Bia')[0].escopo).toBe('pessoal')
    expect(sinalDeEscopo('60 no bar, dividir com a Bia', 'Bia')?.escopo).toBe('casal')
    expect(sinalDeEscopo('60 no bar, dividir', 'Bia')?.escopo).toBe('casal')
  })
})

const racha = (extra: Partial<Racha> = {}): Racha => ({
  id: 'r', titulo: 'Jantar', escopo: 'casal', dono_id: 'a', total: 20000, data_compra: '2026-12-26', cobrar_em: '2026-12-29',
  pessoas: ['Amigo 1', 'Amigo 2', 'Amigo 3'].map((nome, i) => ({ id: String(i), nome, valor_centavos: 4000, status: 'falta' as const })), ...extra,
})

describe('racha registrado', () => {
  it('parte de casa e a receber', () => {
    const r = racha()
    expect([aReceber(r), parteDaCasa(r)]).toEqual([12000, 8000])
    r.pessoas[0].status = 'pago'
    expect([aReceber(r), parteDaCasa(r)]).toEqual([8000, 8000])
    r.pessoas[1].status = 'perdoado'
    expect([aReceber(r), parteDaCasa(r)]).toEqual([4000, 12000])
  })
  it('mensagem para os amigos', () => {
    const t = (r: Racha, pix = '') => textoCobranca(r, '2026-12-29', pix).replace(/\u00a0/g, ' ')
    expect(t(racha(), ' 11999 ')).toBe('Oi! O jantar de sábado ficou R$ 40 para cada. Meu PIX: 11999')
    expect(t(racha({ titulo: 'Boteco', data_compra: '2026-12-01' }))).toBe('Oi! “Boteco” de 01/12 ficou R$ 40 para cada.')
    const r = racha({ titulo: 'Festa', data_compra: '2026-12-28' })
    r.pessoas[0].status = 'pago'
    r.pessoas[2].valor_centavos = 2550
    expect(t(r)).toBe('Oi! A festa de ontem ficou assim: Amigo 2, R$ 40; Amigo 3, R$ 25,50.')
  })
  it('artigo e dia', () => {
    expect(comArtigo('Confraternização de amigos')).toBe('a confraternização de amigos')
    expect(comArtigo('Sushi')).toBe('“Sushi”')
    expect(quandoFoi('2026-12-29', '2026-12-29')).toBe('de hoje')
  })
})

describe('proporcional', () => {
  it('a soma fecha com a parte de casa', () => {
    const p = proporcional([3333, 3333, 3334, 10000], 8000, 20000)
    expect(p.reduce((s, n) => s + n, 0)).toBe(8000)
    expect(proporcional([500, 700], 1200, 1200)).toEqual([500, 700])
  })
})
