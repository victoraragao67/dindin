import { describe, expect, it, vi } from 'vitest'
import {
  itemDoServidor, naoEnviado, novoItem, refinarFila, resolvidosFora, subirFila,
  compraAberta, type ApiFila, type Armazem, type ItemFila,
} from './fila-local'
import type { Interpretacao } from './captura/regra'

const ANA = 'ana', BETO = 'beto'
const lido: Interpretacao = {
  valor_centavos: 8000, categoria_id: 1, pagador_id: ANA, data_compra: '2026-12-29',
  descricao: '80 no mercado', interpretado_por: 'regra',
}
const gasto = {
  valor_total_centavos: 8000, categoria_id: 1, pagador_apelido: 'Ana', parcelas: 1,
  divisao: '50_50' as const, split_pagador_pct: null, data_compra: '2026-12-29', descricao: null,
}

function memoria(...itens: ItemFila[]): Armazem & { ver(id: string): ItemFila | undefined } {
  const m = new Map(itens.map(i => [i.id, i]))
  return {
    listar: async u => Array.from(m.values()).filter(i => i.usuario === u).sort((a, b) => a.criadoEm - b.criadoEm),
    guardar: async i => { m.set(i.id, i) },
    alterar: async (id, x) => { const i = m.get(id); if (i) m.set(id, { ...i, ...x }) },
    apagar: async id => { m.delete(id) },
    ver: id => m.get(id),
  }
}

/** Servidor que grava por id, como o upsert + confirmar_captura. */
function servidor() {
  const linhas = new Map<string, 'pendente' | 'confirmada' | 'descartada'>()
  let gastos = 0
  const api: ApiFila = {
    guardar: vi.fn(async i => {
      if (!linhas.has(i.id)) linhas.set(i.id, 'pendente')
      return { ok: { status: linhas.get(i.id)!, sugestao: lido } }
    }),
    confirmar: vi.fn(async i => {
      if (linhas.get(i.id) === 'pendente') { linhas.set(i.id, 'confirmada'); gastos++ }
      return { ok: { status: linhas.get(i.id) as 'confirmada' } }
    }),
    juntar: vi.fn(async i => { linhas.set(i.id, 'descartada'); return { ok: { status: 'descartada' as const } } }),
    descartar: vi.fn(async i => { linhas.set(i.id, 'descartada'); return { ok: { status: 'descartada' as const } } }),
    ajustar: vi.fn(async () => ({ ok: { status: 'pendente' as const } })),
    desfazer: vi.fn(async () => ({ ok: { status: 'desfeita' as const } })),
    interpretar: vi.fn(async i => ({
      ok: { gastos: [{ id: i.id, texto: i.texto, sugestao: { ...lido, categoria_id: 7, interpretado_por: 'llm' as const } }] },
    })),
  }
  return { api, linhas, gastos: () => gastos }
}

const item = (id: string, extra: Partial<ItemFila> = {}, criadoEm = 1): ItemFila =>
  ({ ...novoItem(id, '80 no mercado', '2026-12-29', ANA, criadoEm), ...extra })
const rede = async () => ({ falha: 'rede' as const })

describe('subirFila', () => {
  it('sobe na ordem em que foi escrito', async () => {
    const s = servidor()
    const fila = memoria(item('b', {}, 2), item('a', {}, 1))
    expect(await subirFila(fila, s.api, ANA)).toBe('ok')
    expect(Array.from(s.linhas.keys())).toEqual(['a', 'b'])
    expect(fila.ver('a')).toMatchObject({ enviado: true, sugestao: lido })
  })

  it('sem rede nada se perde; ao voltar sobe uma vez só', async () => {
    const s = servidor()
    const fila = memoria(item('a'))
    expect(await subirFila(fila, { ...s.api, guardar: rede }, ANA)).toBe('rede')
    expect(fila.ver('a')).toMatchObject({ enviado: false, feito: null })
    await subirFila(fila, s.api, ANA)
    await subirFila(fila, s.api, ANA)
    expect(s.api.guardar).toHaveBeenCalledTimes(1)
  })

  it('resposta perdida: reenvia o mesmo id e não duplica o gasto', async () => {
    const s = servidor()
    const fila = memoria(item('a', { decisao: { tipo: 'confirmar', gasto } }))
    const perde = <A extends unknown[]>(f: (...a: A) => unknown) => async (...a: A) => { await f(...a); return { falha: 'rede' as const } }
    await subirFila(fila, { ...s.api, guardar: perde(s.api.guardar) }, ANA)
    await subirFila(fila, { ...s.api, confirmar: perde(s.api.confirmar) }, ANA)
    expect(await subirFila(fila, s.api, ANA)).toBe('ok')
    expect(s.linhas.size).toBe(1)
    expect(s.gastos()).toBe(1)
    expect(fila.ver('a')?.feito).toBe('confirmada')
  })

  it('toque durante a subida vale e não é apagado pela resposta', async () => {
    const s = servidor()
    const fila = memoria(item('a'))
    const guardar: ApiFila['guardar'] = async i => {
      await fila.alterar('a', { decisao: { tipo: 'confirmar', gasto } })
      return s.api.guardar(i)
    }
    await subirFila(fila, { ...s.api, guardar }, ANA)
    expect(s.api.confirmar).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ gasto }))
    expect(fila.ver('a')?.feito).toBe('confirmada')
  })

  it('só sobe o que é de quem está na sessão', async () => {
    const s = servidor()
    await subirFila(memoria(item('a'), item('b', { usuario: BETO }), item('c', { usuario: null })), s.api, ANA)
    expect(Array.from(s.linhas.keys())).toEqual(['a'])
  })

  it.each(['sessao', 'outra-conta'] as const)('%s para a fila', async falha => {
    const s = servidor()
    const guardar = vi.fn(async () => ({ falha }))
    expect(await subirFila(memoria(item('a'), item('b', {}, 2)), { ...s.api, guardar }, ANA)).toBe(falha)
    expect(guardar).toHaveBeenCalledTimes(1)
  })

  it('um recusado não trava os outros', async () => {
    const s = servidor()
    const fila = memoria(item('a'), item('b', {}, 2))
    const guardar: ApiFila['guardar'] = async i => i.id === 'a' ? { falha: 'recusado', erro: 'não' } : s.api.guardar(i)
    expect(await subirFila(fila, { ...s.api, guardar }, ANA)).toBe('ok')
    expect(fila.ver('a')).toMatchObject({ enviado: false, erro: 'não' })
    expect(fila.ver('b')?.enviado).toBe(true)
  })

  it('confirmação recusada volta a perguntar', async () => {
    const s = servidor()
    const fila = memoria(item('a', { decisao: { tipo: 'confirmar', gasto } }))
    await subirFila(fila, { ...s.api, confirmar: async () => ({ falha: 'recusado', erro: 'x' }) }, ANA)
    expect(fila.ver('a')).toMatchObject({ enviado: true, decisao: null, feito: null, erro: 'x' })
  })

  it('descartar antes de tentar enviar nem passa pela rede', async () => {
    const s = servidor()
    const fila = memoria(item('a', { decisao: { tipo: 'descartar' } }))
    await subirFila(fila, s.api, ANA)
    expect(s.linhas.size).toBe(0)
    expect(fila.ver('a')?.feito).toBe('descartada')
  })

  it('descartar depois de uma tentativa avisa o servidor', async () => {
    const s = servidor()
    await subirFila(memoria(item('a', { tentado: true, decisao: { tipo: 'descartar' } })), s.api, ANA)
    expect(s.linhas.get('a')).toBe('descartada')
  })
})

describe('refinarFila', () => {
  it('só o que já subiu, sem decisão e que precisa; uma vez', async () => {
    const s = servidor()
    const fila = memoria(
      item('a', { enviado: true }),
      item('b', { enviado: true, decisao: { tipo: 'confirmar', gasto } }),
      item('c'),
      item('d', { enviado: true, texto: 'completo' }),
    )
    const precisa = (i: ItemFila) => i.texto !== 'completo'
    await refinarFila(fila, s.api, ANA, precisa)
    await refinarFila(fila, s.api, ANA, precisa)
    expect(s.api.interpretar).toHaveBeenCalledTimes(1)
    expect(fila.ver('a')).toMatchObject({ refinado: true, sugestao: { categoria_id: 7 } })
  })
  it('sem rede tenta de novo depois', async () => {
    const fila = memoria(item('a', { enviado: true }))
    await refinarFila(fila, { ...servidor().api, interpretar: rede }, ANA, () => true)
    expect(fila.ver('a')?.refinado).toBe(false)
  })
})

describe('naoEnviado e resolvidosFora', () => {
  it('conta o que se perderia ao sair', () => {
    expect(naoEnviado(item('a'))).toBe(true)
    expect(naoEnviado(item('a', { enviado: true }))).toBe(false)
    expect(naoEnviado(item('a', { enviado: true, decisao: { tipo: 'confirmar', gasto } }))).toBe(true)
    expect(naoEnviado(item('a', { feito: 'descartada' }))).toBe(false)
  })
  it('não some com item que subiu depois da pergunta', () => {
    const itens = [item('a', { enviado: true }), item('b', { enviado: true }), item('c', { enviado: true })]
    expect(resolvidosFora(itens, new Set(['a', 'b']), [{ id: 'a' }])).toEqual(['b'])
  })
})

describe('escopo e ajustes', () => {
  it('sobe já com o escopo certo, e a troca vai antes da confirmação', async () => {
    const s = servidor()
    const ordem: string[] = []
    const fila = memoria(item('a', { escopo: 'pessoal', versao: 5, decisao: { tipo: 'confirmar', gasto } }))
    const api: ApiFila = {
      ...s.api,
      guardar: async i => { ordem.push(`guardar ${i.escopo}`); return s.api.guardar(i) },
      ajustar: async i => { ordem.push(`ajustar ${i.escopo}`); return { ok: { status: 'pendente' } } },
      confirmar: async (i, g) => { ordem.push(`confirmar ${i.escopo}`); return s.api.confirmar(i, g) },
    }
    await subirFila(fila, api, ANA)
    expect(ordem).toEqual(['guardar pessoal', 'ajustar pessoal', 'confirmar pessoal'])
    expect(fila.ver('a')).toMatchObject({ versaoServidor: 5, feito: 'confirmada' })
  })

  it('troca feita durante o envio não se perde', async () => {
    const s = servidor()
    const fila = memoria(item('a', { enviado: true, versao: 1 }))
    const ajustar: ApiFila['ajustar'] = async () => {
      if (fila.ver('a')!.versao === 1) await fila.alterar('a', { escopo: 'pessoal', versao: 2 })
      return { ok: { status: 'pendente' } }
    }
    await subirFila(fila, { ...s.api, ajustar }, ANA)
    expect(naoEnviado(fila.ver('a')!)).toBe(true)
    await subirFila(fila, { ...s.api, ajustar }, ANA)
    expect(naoEnviado(fila.ver('a')!)).toBe(false)
  })

  it('sem conseguir trocar o escopo, não confirma', async () => {
    const s = servidor()
    const fila = memoria(item('a', { enviado: true, escopo: 'pessoal', versao: 1, decisao: { tipo: 'confirmar', gasto } }))
    await subirFila(fila, { ...s.api, ajustar: async () => ({ falha: 'recusado', erro: 'x' }) }, ANA)
    expect(s.api.confirmar).not.toHaveBeenCalled()
    expect(fila.ver('a')).toMatchObject({ decisao: null, feito: null, erro: 'x' })
  })

  it('desfazer: vale quando o servidor confirma; recusado, continua registrado', async () => {
    const s = servidor()
    const pedido = { enviado: true, decisao: { tipo: 'desfazer' as const } }
    const fila = memoria(item('a', pedido))
    await subirFila(fila, s.api, ANA)
    expect(fila.ver('a')?.feito).toBe('desfeita')
    const outra = memoria(item('a', pedido))
    await subirFila(outra, { ...s.api, desfazer: async () => ({ falha: 'recusado', erro: 'x' }) }, ANA)
    expect(outra.ver('a')).toMatchObject({ feito: 'confirmada', decisao: null, erro: 'x' })
  })

  it('separados pela IA herdam o escopo de agora, no mesmo balão', async () => {
    const fila = memoria(item('a', { enviado: true, texto: '80 mercado 60 academia', mensagem: '80 mercado 60 academia' }))
    const interpretar: ApiFila['interpretar'] = async () => {
      await fila.alterar('a', { escopo: 'pessoal', versao: 9 })
      return { ok: { escopo: 'casal', gastos: [
        { id: 'a', texto: '80 mercado', sugestao: lido },
        { id: 'b', texto: '60 academia', sugestao: { ...lido, valor_centavos: 6000 } },
      ] } }
    }
    await refinarFila(fila, { ...servidor().api, interpretar }, ANA, () => true)
    expect(fila.ver('a')).toMatchObject({ texto: '80 mercado', escopo: 'pessoal' })
    // O servidor ainda tem o segundo como do casal: a troca precisa subir
    expect(fila.ver('b')).toMatchObject({ escopo: 'pessoal', grupo: 'a', mensagem: '80 mercado 60 academia', versao: 9, versaoServidor: 0 })
  })

  it('captura do servidor vira item já enviado', () => {
    const i = itemDoServidor({ id: 'x', texto: 'pão', escopo: 'casal', autor: BETO, em: '2026-12-29T12:00:00Z', sugestao: lido }, ANA)
    expect(i).toMatchObject({ usuario: ANA, autor: BETO, enviado: true, refinado: true, mensagem: 'pão' })
    expect(naoEnviado(i)).toBe(false)
  })
})

describe('rachar ao confirmar', () => {
  const plano = { titulo: 'Jantar', pessoas: [{ nome: 'Ana', valor_centavos: 2000 }], lembrar: 3 as const }
  const racha = { id: 'r', titulo: 'Jantar', escopo: 'casal' as const, dono_id: ANA, total: 8000, data_compra: '2026-12-29', cobrar_em: null, pessoas: [] }
  const novo = (extra: Partial<ItemFila> = {}) =>
    memoria(item('a', { enviado: true, racha: { plano }, decisao: { tipo: 'confirmar', gasto, racha: true }, ...extra }))
  const com = (racha?: object): ApiFila => ({ ...servidor().api, confirmar: async () => ({ ok: { status: 'confirmada', racha } }) })

  it('guarda o racha como ficou no banco', async () => {
    const fila = novo()
    await subirFila(fila, com({ data: racha }), ANA)
    expect(fila.ver('a')).toMatchObject({ feito: 'confirmada', racha: { feito: racha } })
  })
  it('registrou e não rachou: fica o plano, para tentar de novo', async () => {
    const fila = novo()
    await subirFila(fila, com({ error: 'x' }), ANA)
    expect(fila.ver('a')).toMatchObject({ feito: 'confirmada', racha: { plano, erro: 'x' } })
    // A primeira resposta se perdeu: o servidor só diz que já está registrado
    const outra = novo()
    await subirFila(outra, com(), ANA)
    expect(outra.ver('a')).toMatchObject({ feito: 'confirmada', racha: { plano, erro: '' } })
  })
  it('sem internet: o gasto fica na fila e o racha espera outro toque', async () => {
    for (const extra of [{}, { enviado: false }, { versao: 2 }]) {
      const fila = novo(extra)
      const cai = async () => ({ falha: 'rede' as const })
      expect(await subirFila(fila, { ...servidor().api, guardar: cai, ajustar: cai, confirmar: cai }, ANA)).toBe('rede')
      expect(fila.ver('a')).toMatchObject({ feito: null, decisao: { tipo: 'confirmar', racha: false }, racha: { plano } })
      await subirFila(fila, com(), ANA)
      expect(fila.ver('a')).toMatchObject({ feito: 'confirmada', racha: { plano } })
    }
  })
})

describe('compra parecida', () => {
  const com = { autor: 'Beto', eu: false, valor_centavos: 8000, categoria: 'Mercado', data_compra: '2026-12-29', alvo: 'x' }
  const pergunta = async () => ({ ok: { status: 'parecida' as const, com } })
  const confirmar = { tipo: 'confirmar' as const, gasto, corrigiu: true }

  it('para na pergunta, não insiste sozinha e guarda o que ia registrar', async () => {
    const s = servidor()
    const fila = memoria(item('a', { decisao: confirmar }))
    const perguntar = vi.fn(pergunta)
    expect(await subirFila(fila, { ...s.api, confirmar: perguntar }, ANA)).toBe('ok')
    await subirFila(fila, { ...s.api, confirmar: perguntar }, ANA)
    expect(perguntar).toHaveBeenCalledTimes(1)
    expect(fila.ver('a')).toMatchObject({ decisao: null, feito: null, parecida: { com, gasto, corrigiu: true } })
    expect(naoEnviado(fila.ver('a')!)).toBe(false)
  })

  it('"São duas" registra uma vez', async () => {
    const s = servidor()
    const fila = memoria(item('a', { enviado: true, decisao: { ...confirmar, mesmoAssim: true } }))
    s.linhas.set('a', 'pendente')
    await subirFila(fila, s.api, ANA)
    expect(s.api.confirmar).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ mesmoAssim: true }))
    expect(fila.ver('a')?.feito).toBe('confirmada')
    expect(s.gastos()).toBe(1)
  })

  it('juntar leva os itens ao outro gasto; recusado, volta ao começo', async () => {
    const s = servidor()
    const parecida = { com, gasto, corrigiu: false }
    const fila = memoria(item('a', { enviado: true, parecida, decisao: { tipo: 'juntar', alvo: 'x' } }))
    await subirFila(fila, { ...s.api, juntar: async () => ({ falha: 'recusado', erro: 'O outro gasto mudou.' }) }, ANA)
    expect(fila.ver('a')).toMatchObject({ decisao: null, parecida: null, feito: null, erro: 'O outro gasto mudou.' })
    await fila.alterar('a', { parecida, decisao: { tipo: 'juntar', alvo: 'x' } })
    await subirFila(fila, s.api, ANA)
    expect(s.api.juntar).toHaveBeenCalledWith(expect.anything(), 'x')
    expect(fila.ver('a')?.feito).toBe('descartada')
  })

  it('"É a mesma" ainda fecha a lista de compras; descartar por outro motivo, não', () => {
    const compra = { notinha: true as const }
    expect(compraAberta(item('a', { compra, feito: 'descartada', parecida: { com, gasto, corrigiu: false } }))).toBe(true)
    expect(compraAberta(item('a', { compra, feito: 'descartada' }))).toBe(false)
  })

  it('guarda o que aprendeu para o cartão avisar', async () => {
    const aprendido = { termo: 'cobasi', categoria: 'Pet', pessoal: false, anterior: null }
    const fila = memoria(item('a', { enviado: true, decisao: confirmar }))
    await subirFila(fila, { ...servidor().api, confirmar: async () => ({ ok: { status: 'confirmada', aprendido } }) }, ANA)
    expect(fila.ver('a')).toMatchObject({ feito: 'confirmada', aprendido })
  })
})
