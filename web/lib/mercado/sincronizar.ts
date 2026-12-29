import { chamar, mudarLista, type Resposta } from '../fila-local'
import {
  confirmado, faltaSubir, juntar, recebido, type Fecho, type ItemLista, type LinhaLista, type ListaGuardada, type Mudanca,
} from './lista'

/** Sobe as mudanças da lista e busca as do outro. Uma volta por vez. */

export type RespostaLista = {
  usuario: string
  desde: string
  /** Só as mudanças, ou a lista toda (com sugestões e preços) */
  linhas: LinhaLista[]
  completo: Pick<ListaGuardada, 'deSempre' | 'precos'> | null
}

export type ApiLista = {
  buscar(desde: string | null): Promise<Resposta<RespostaLista>>
  adicionar(usuario: string, i: ItemLista): Promise<Resposta<{ id: string }>>
  /** `ha`: quanto tempo faz que a pessoa tocou, em ms. O relógio do aparelho pode estar errado */
  mudar(usuario: string, id: string, m: Mudanca, ha: number): Promise<Resposta<{ linha: LinhaLista | null }>>
  fechar(usuario: string, f: Fecho): Promise<Resposta<{ fechados: number }>>
}

const URL_MERCADO = '/api/mercado'
export const apiLista: ApiLista = {
  buscar: desde => chamar(URL_MERCADO, { acao: 'buscar', desde }),
  adicionar: (usuario, { id, nome, quantidade, unidade, grupo, origem }) =>
    chamar(URL_MERCADO, { acao: 'adicionar', usuario, id, nome, quantidade, unidade, grupo, origem }),
  mudar: (usuario, id, m, ha) => chamar(URL_MERCADO, { acao: 'mudar', usuario, id, ...m, ha }),
  fechar: (usuario, f) => chamar(URL_MERCADO, { acao: 'fechar', usuario, ids: f.ids, data: f.data, captura_id: f.captura_id }),
}

export type Fim = 'ok' | 'rede' | 'sessao' | 'outra-conta'
type Armazem = (fazer: (l: ListaGuardada) => ListaGuardada) => Promise<ListaGuardada>

/** Recusado não melhora tentando de novo: sai da frente dos outros. */
export async function subirLista(usuario: string, api: ApiLista, guardar: Armazem): Promise<Fim> {
  const ler = () => guardar(l => l)
  for (const { id } of (await ler()).itens.filter(i => i.novo)) {
    const item = (await ler()).itens.find(i => i.id === id)
    if (!item?.novo) continue
    const r = await api.adicionar(usuario, item)
    if ('falha' in r) {
      if (r.falha !== 'recusado') return r.falha
      await guardar(l => ({ ...l, itens: l.itens.filter(i => i.id !== id) }))
      continue
    }
    await guardar(l => recebido(l, id, r.ok.id))
  }

  for (const { id } of (await ler()).itens.filter(i => i.pendente)) {
    const item = (await ler()).itens.find(i => i.id === id)
    if (!item?.pendente) continue
    const r = await api.mudar(usuario, id, item.pendente, Math.max(0, Date.now() - item.em))
    if ('falha' in r) {
      if (r.falha !== 'recusado') return r.falha
      await guardar(l => confirmado(l, id, item.em, null))
      continue
    }
    await guardar(l => confirmado(l, id, item.em, r.ok.linha))
  }

  // Por último: fecha com as quantidades e os ids já certos
  for (const f of (await ler()).fechos) {
    const atual = (await ler()).fechos.find(x => x.id === f.id)
    if (!atual) continue
    const r = await api.fechar(usuario, atual)
    if ('falha' in r && r.falha !== 'recusado') return r.falha
    // Recusado: os itens voltam a aparecer
    const fechados = new Set('ok' in r ? atual.ids : [])
    await guardar(l => ({ ...l, fechos: l.fechos.filter(x => x.id !== f.id), itens: l.itens.filter(i => !fechados.has(i.id)) }))
  }
  return 'ok'
}

export async function buscarLista(usuario: string, api: ApiLista, guardar: Armazem, tudo: boolean): Promise<Fim> {
  const { desde } = await guardar(l => l)
  const r = await api.buscar(tudo ? null : desde)
  if ('falha' in r) return r.falha === 'recusado' ? 'rede' : r.falha
  if (r.ok.usuario !== usuario) return 'outra-conta'
  await guardar(l => ({ ...juntar(l, r.ok.linhas, !!r.ok.completo), ...r.ok.completo, desde: r.ok.desde }))
  return 'ok'
}

const ouvintes = new Set<() => void>()
/** Chama quando a lista guardada muda, venha de onde vier */
export function ouvirLista(f: () => void): () => void {
  ouvintes.add(f)
  return () => { ouvintes.delete(f) }
}

export async function guardarLista(usuario: string, fazer: (l: ListaGuardada) => ListaGuardada): Promise<ListaGuardada> {
  let mudou = false
  const l = await mudarLista(usuario, antes => {
    const depois = fazer(antes)
    mudou = depois !== antes
    return depois
  })
  if (mudou) ouvintes.forEach(f => f())
  return l
}

let vez: Promise<unknown> = Promise.resolve()

/** Busca e subida em fila: uma resposta antiga nunca chega depois de uma mudança nova. */
export function sincronizarLista(usuario: string, buscar: 'nada' | 'mudancas' | 'tudo'): Promise<Fim> {
  const volta = vez.then(async (): Promise<Fim> => {
    const guardar: Armazem = fazer => guardarLista(usuario, fazer)
    const fim = faltaSubir(await guardar(l => l)) ? await subirLista(usuario, apiLista, guardar) : 'ok'
    return fim !== 'ok' || buscar === 'nada' ? fim : buscarLista(usuario, apiLista, guardar, buscar === 'tudo')
  })
  vez = volta.catch(() => {})
  return volta
}
