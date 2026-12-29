import { describe, expect, it, vi } from 'vitest'
import {
  adicionar, devolver, faltaSubir, juntar, LISTA_VAZIA, mudar, visiveis, type LinhaLista, type ListaGuardada,
} from './lista'
import { buscarLista, subirLista, type ApiLista } from './sincronizar'

vi.mock('../fila-local', () => ({ chamar: vi.fn(), mudarLista: vi.fn() }))

const linha = (id: string, extra: Partial<LinhaLista> = {}): LinhaLista => ({
  id, nome: id, chave: id, quantidade: 1, unidade: 'un', grupo: 'Outros', status: 'falta', origem: 'manual', criado_por: 'ana', ...extra,
})
const lista = (...linhas: LinhaLista[]) => juntar(LISTA_VAZIA, linhas, true)
const nomes = (l: ListaGuardada) => visiveis(l).map(i => `${i.id}:${i.status}:${i.quantidade}`)

/** Servidor em memória, com a regra da 051: um item aberto por nome */
function servidor(...linhas: LinhaLista[]) {
  const banco = new Map(linhas.map(l => [l.id, l]))
  const abertos = () => Array.from(banco.values()).filter(l => l.status === 'falta' || l.status === 'carrinho')
  const api = {
    buscar: vi.fn(async () => ({ ok: { usuario: 'ana', desde: 'd1', linhas: Array.from(banco.values()), completo: null } })),
    adicionar: vi.fn(async (_u: string, i: LinhaLista) => {
      const igual = banco.get(i.id) ?? abertos().find(l => l.chave === i.chave)
      if (!igual) banco.set(i.id, linha(i.id, { nome: i.nome, chave: i.chave, quantidade: i.quantidade }))
      return { ok: { id: igual?.id ?? i.id } }
    }),
    mudar: vi.fn(async (_u: string, id: string, m: Partial<LinhaLista>) => {
      banco.set(id, { ...banco.get(id)!, ...m })
      return { ok: { linha: banco.get(id)! } }
    }),
    fechar: vi.fn(async (_u: string, f: { ids: string[] }) => {
      f.ids.forEach(id => banco.set(id, { ...banco.get(id)!, status: 'comprado' }))
      return { ok: { fechados: f.ids.length } }
    }),
  }
  return { api: api as unknown as ApiLista, espia: api, banco }
}
function aparelho(l: ListaGuardada) {
  const a = { l, guardar: async (f: (x: ListaGuardada) => ListaGuardada) => (a.l = f(a.l)) }
  return a
}

describe('lista no aparelho', () => {
  it('o mesmo nome não entra duas vezes; do carrinho, volta para a lista', () => {
    const l = lista(linha('cafe', { status: 'carrinho' }))
    const r = adicionar(l, linha('x', { chave: 'cafe', quantidade: 3 }), 10)
    expect(r.jaEstava).toBe(true)
    expect(nomes(r.lista)).toEqual(['cafe:falta:3'])
  })

  it('o que mudou aqui e não subiu não é atropelado; o resto vem do outro', () => {
    const l = mudar(lista(linha('cafe'), linha('sal')), 'cafe', { status: 'carrinho' }, 10)
    expect(nomes(juntar(l, [linha('cafe', { quantidade: 4 }), linha('sal', { status: 'removido' })], false))).toEqual(['cafe:carrinho:4'])
  })

  it('na busca completa, some o que não existe mais, menos o que ainda vai subir', () => {
    const l = adicionar(lista(linha('cafe')), linha('novo'), 10).lista
    expect(nomes(juntar(l, [], true))).toEqual(['novo:falta:1'])
  })

  it('desfazer a remoção, antes ou depois de subir', () => {
    const antes = lista(linha('cafe', { status: 'carrinho' }))
    const item = antes.itens[0]
    const fora = mudar(antes, 'cafe', { status: 'removido' }, 10)
    expect(nomes(fora)).toEqual([])
    expect(nomes(devolver(fora, item, 20))).toEqual(['cafe:carrinho:1'])
    expect(nomes(devolver(LISTA_VAZIA, item, 20))).toEqual(['cafe:carrinho:1'])
    expect(nomes(devolver(lista(linha('outro', { chave: 'cafe' })), item, 20))).toEqual(['outro:falta:1'])
  })
})

describe('subirLista', () => {
  it('modo avião: cinco marcados sobem uma vez cada', async () => {
    const ids = ['a', 'b', 'c', 'd', 'e']
    const s = servidor(...ids.map(i => linha(i)))
    const a = aparelho(ids.reduce((l, id, k) => mudar(l, id, { status: 'carrinho' }, k + 1), lista(...ids.map(i => linha(i)))))
    expect(faltaSubir(a.l)).toBe(5)
    expect(await subirLista('ana', s.api, a.guardar)).toBe('ok')
    expect(await subirLista('ana', s.api, a.guardar)).toBe('ok')
    expect(s.espia.mudar).toHaveBeenCalledTimes(5)
    expect(faltaSubir(a.l)).toBe(0)
    expect(nomes(a.l)).toEqual(ids.map(i => `${i}:carrinho:1`))
  })

  it('o outro já tinha pedido: vira um só, e a marca segue', async () => {
    const s = servidor(linha('dele', { chave: 'cafe', criado_por: 'beto' }))
    const novo = adicionar(LISTA_VAZIA, linha('meu', { chave: 'cafe' }), 1)
    const a = aparelho(mudar(novo.lista, 'meu', { status: 'carrinho' }, 2))
    expect(await subirLista('ana', s.api, a.guardar)).toBe('ok')
    expect(nomes(a.l)).toEqual(['dele:carrinho:1'])
    expect(s.banco.size).toBe(1)
  })

  it('tocou de novo enquanto subia: o segundo toque também sobe', async () => {
    const s = servidor(linha('cafe'))
    const a = aparelho(mudar(lista(linha('cafe')), 'cafe', { status: 'carrinho' }, 1))
    s.espia.mudar.mockImplementationOnce(async () => {
      a.l = mudar(a.l, 'cafe', { status: 'falta' }, 1)
      return { ok: { linha: linha('cafe', { status: 'carrinho' }) } }
    })
    await subirLista('ana', s.api, a.guardar)
    expect(nomes(a.l)).toEqual(['cafe:falta:1'])
    expect(faltaSubir(a.l)).toBe(1)
  })

  it('a mudança do outro foi depois: fica a dele', async () => {
    const s = servidor(linha('cafe'))
    s.espia.mudar.mockResolvedValueOnce({ ok: { linha: linha('cafe', { quantidade: 5 }) } })
    const a = aparelho(mudar(lista(linha('cafe')), 'cafe', { status: 'carrinho' }, 1))
    await subirLista('ana', s.api, a.guardar)
    expect(nomes(a.l)).toEqual(['cafe:falta:5'])
  })

  it('fechar a compra: some na hora, sobe depois; recusado, volta', async () => {
    const f = { id: 'f', ids: ['cafe'], data: '2026-12-29', captura_id: null }
    const s = servidor(linha('cafe'), linha('sal'))
    const a = aparelho({ ...lista(linha('cafe'), linha('sal')), fechos: [f] })
    expect(nomes(a.l)).toEqual(['sal:falta:1'])
    await subirLista('ana', s.api, a.guardar)
    expect(a.l.itens.map(i => i.id)).toEqual(['sal'])
    expect(a.l.fechos).toEqual([])

    const b = aparelho({ ...lista(linha('cafe')), fechos: [f] })
    s.espia.fechar.mockResolvedValueOnce({ falha: 'recusado', erro: 'x' } as never)
    await subirLista('ana', s.api, b.guardar)
    expect(nomes(b.l)).toEqual(['cafe:falta:1'])
  })

  it('sem rede nada se perde; outra conta não se mistura', async () => {
    const s = servidor()
    const a = aparelho(adicionar(LISTA_VAZIA, linha('cafe'), 1).lista)
    s.espia.adicionar.mockResolvedValueOnce({ falha: 'rede' } as never)
    expect(await subirLista('ana', s.api, a.guardar)).toBe('rede')
    expect(faltaSubir(a.l)).toBe(1)
    expect(await buscarLista('beto', s.api, a.guardar, false)).toBe('outra-conta')
  })
})
