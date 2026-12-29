import type { NovoGastoInput } from '@/app/(app)/actions'
import type { DadosCasca } from './casca'
import type { Interpretacao } from './captura/regra'

/**
 * Fila do aparelho: o gasto é guardado aqui primeiro e sobe por trás.
 * Tudo é chaveado por usuário e some ao sair da conta (apagarTudo).
 */

export type Desfecho = 'confirmada' | 'descartada'

export type ItemFila = {
  /** UUID criado no aparelho: é também o id da captura no servidor */
  id: string
  /** null = escrito antes de o aparelho saber quem é (primeira abertura) */
  usuario: string | null
  texto: string
  /** Dia BRT em que foi escrito */
  data: string
  criadoEm: number
  /** Já houve tentativa de envio: o servidor pode ter gravado mesmo sem resposta */
  tentado: boolean
  enviado: boolean
  /** A IA já teve a chance de completar */
  refinado: boolean
  /** Leitura do servidor; até lá, o cartão usa as regras no aparelho */
  sugestao: Interpretacao | null
  /** O que a pessoa tocou. Vale sobre qualquer sugestão que chegar depois. */
  decisao: { tipo: 'confirmar'; gasto: NovoGastoInput } | { tipo: 'descartar' } | null
  feito: Desfecho | null
  erro: string | null
}

export function novoItem(id: string, texto: string, data: string, usuario: string | null, criadoEm: number): ItemFila {
  return {
    id, usuario, texto, data, criadoEm,
    tentado: false, enviado: false, refinado: false,
    sugestao: null, decisao: null, feito: null, erro: null,
  }
}

/** Some ao sair da conta sem ter chegado ao servidor? */
export const naoEnviado = (i: ItemFila) => !i.feito && (!i.enviado || i.decisao !== null)

/** Enviado antes, sem decisão aqui e fora da fila do servidor: resolvido em outro lugar. */
export function resolvidosFora(itens: ItemFila[], enviadosAntes: Set<string>, pendentes: string[]): string[] {
  const noServidor = new Set(pendentes)
  return itens
    .filter(i => enviadosAntes.has(i.id) && !i.feito && !i.decisao && !noServidor.has(i.id))
    .map(i => i.id)
}

/* ── Armazém ────────────────────────────────────────────────── */

export type Armazem = {
  /** Itens do usuário, do mais antigo ao mais novo */
  listar(usuario: string | null): Promise<ItemFila[]>
  guardar(item: ItemFila): Promise<void>
  /** Muda só os campos dados, sobre o que estiver gravado agora */
  alterar(id: string, mudanca: Partial<ItemFila>): Promise<void>
  apagar(id: string): Promise<void>
}

const BANCO = 'dindin'
const ULTIMO = 'ultimo-usuario'
let aberto: Promise<IDBDatabase> | null = null

function banco(): Promise<IDBDatabase> {
  return aberto ??= new Promise<IDBDatabase>((ok, falha) => {
    const req = indexedDB.open(BANCO, 1)
    req.onupgradeneeded = () => {
      req.result.createObjectStore('fila', { keyPath: 'id' })
      req.result.createObjectStore('dados')
    }
    req.onsuccess = () => {
      const db = req.result
      // Não segura a exclusão do banco pedida por outra aba, e reabre se cair
      db.onversionchange = () => { db.close(); aberto = null }
      db.onclose = () => { aberto = null }
      ok(db)
    }
    req.onerror = () => { aberto = null; falha(req.error) }
  })
}

/** Só resolve quando a transação termina: "guardado" quer dizer em disco. */
async function transacao<T>(
  loja: 'fila' | 'dados',
  modo: IDBTransactionMode,
  fazer: (s: IDBObjectStore, devolver: (v: T) => void) => void,
): Promise<T> {
  const db = await banco()
  return new Promise<T>((ok, falha) => {
    let valor: T
    const t = db.transaction(loja, modo)
    t.oncomplete = () => ok(valor)
    t.onerror = t.onabort = () => falha(t.error)
    fazer(t.objectStore(loja), v => { valor = v })
  })
}

export const filaLocal: Armazem = {
  async listar(usuario) {
    const todos = await transacao<ItemFila[]>('fila', 'readonly', (s, devolver) => {
      const r = s.getAll()
      r.onsuccess = () => devolver(r.result)
    })
    return todos.filter(i => i.usuario === usuario).sort((a, b) => a.criadoEm - b.criadoEm)
  },
  guardar: item => transacao<void>('fila', 'readwrite', s => { s.put(item) }),
  // Ler e gravar na mesma transação: o toque da pessoa e a resposta da rede não se atropelam
  alterar: (id, mudanca) => transacao<void>('fila', 'readwrite', s => {
    const r = s.get(id)
    r.onsuccess = () => { if (r.result) s.put({ ...r.result, ...mudanca }) }
  }),
  apagar: id => transacao<void>('fila', 'readwrite', s => { s.delete(id) }),
}

export async function lerUltimosDados(): Promise<DadosCasca | null> {
  return transacao<DadosCasca | null>('dados', 'readonly', (s, devolver) => {
    const u = s.get(ULTIMO)
    u.onsuccess = () => {
      if (!u.result) return devolver(null)
      const d = s.get(u.result)
      d.onsuccess = () => devolver(d.result ?? null)
    }
  })
}

/** Guarda os dados de quem está na sessão e apaga os de qualquer outra pessoa. */
export async function guardarDados(dados: DadosCasca): Promise<void> {
  return transacao<void>('dados', 'readwrite', s => {
    s.clear()
    s.put(dados, dados.eu.id)
    s.put(dados.eu.id, ULTIMO)
  })
}

/** Quantos gastos se perderiam se o aparelho fosse limpo agora. */
export async function contarNaoEnviados(): Promise<number> {
  return transacao<number>('fila', 'readonly', (s, devolver) => {
    const r = s.getAll()
    r.onsuccess = () => devolver((r.result as ItemFila[]).filter(naoEnviado).length)
  })
}

/** Ao sair da conta: fila, dados e o próprio banco. */
export async function apagarTudo(): Promise<void> {
  await transacao<void>('fila', 'readwrite', s => { s.clear() })
  await transacao<void>('dados', 'readwrite', s => { s.clear() })
  ;(await banco()).close()
  aberto = null
  await new Promise<void>(ok => {
    const r = indexedDB.deleteDatabase(BANCO)
    // Já está vazio; se outra aba segurar o arquivo, não trava a saída
    r.onsuccess = r.onerror = r.onblocked = () => ok()
  })
}

/* ── Subida ─────────────────────────────────────────────────── */

/** Por que a subida parou. `recusado` é do item; os outros param a fila toda. */
export type Falha = { falha: 'rede' | 'sessao' | 'outra-conta' } | { falha: 'recusado'; erro: string }
export type Resposta<T> = { ok: T } | Falha

export type ApiFila = {
  guardar(i: ItemFila): Promise<Resposta<{ status: 'pendente' | Desfecho; sugestao: Interpretacao }>>
  confirmar(i: ItemFila, gasto: NovoGastoInput): Promise<Resposta<{ status: Desfecho }>>
  descartar(i: ItemFila): Promise<Resposta<{ status: Desfecho }>>
  interpretar(i: ItemFila): Promise<Resposta<{ sugestao: Interpretacao | null }>>
}

/**
 * Sobe tudo o que falta, na ordem. Pode ser repetida à vontade: o servidor
 * ignora o id que já conhece e confirmar duas vezes não cria dois gastos.
 */
export async function subirFila(
  fila: Armazem,
  api: ApiFila,
  usuario: string,
): Promise<'ok' | 'rede' | 'sessao' | 'outra-conta'> {
  for (const { id } of (await fila.listar(usuario)).filter(naoEnviado)) {
    // Relê: a pessoa pode ter tocado no cartão enquanto os anteriores subiam
    const ler = async () => (await fila.listar(usuario)).find(i => i.id === id)
    let item = await ler()
    if (!item) continue

    if (!item.enviado) {
      if (item.decisao?.tipo === 'descartar' && !item.tentado) {
        await fila.alterar(id, { feito: 'descartada' })
        continue
      }
      await fila.alterar(id, { tentado: true })
      const r = await api.guardar(item)
      if ('falha' in r) {
        if (r.falha !== 'recusado') return r.falha
        await fila.alterar(id, { erro: r.erro })
        continue
      }
      const { status, sugestao } = r.ok
      await fila.alterar(id, { enviado: true, sugestao, erro: null, feito: status === 'pendente' ? null : status })
      item = await ler()
    }

    if (!item || item.feito || !item.decisao) continue
    const r = item.decisao.tipo === 'confirmar'
      ? await api.confirmar(item, item.decisao.gasto)
      : await api.descartar(item)
    if ('ok' in r) await fila.alterar(id, { feito: r.ok.status, erro: null })
    else if (r.falha !== 'recusado') return r.falha
    // Recusado: volta a perguntar, com o motivo à vista
    else await fila.alterar(id, { decisao: null, erro: r.erro })
  }
  return 'ok'
}

const refinando = new Set<string>()

/** Pede à IA o que as regras não leram. Fora da subida: até 5 s por item. */
export async function refinarFila(
  fila: Armazem,
  api: ApiFila,
  usuario: string,
  precisa: (i: ItemFila) => boolean,
): Promise<void> {
  const itens = (await fila.listar(usuario))
    .filter(i => i.enviado && !i.refinado && !i.decisao && !i.feito && !refinando.has(i.id) && precisa(i))
  await Promise.all(itens.map(async i => {
    refinando.add(i.id)
    try {
      const r = await api.interpretar(i)
      if ('ok' in r) await fila.alterar(i.id, { refinado: true, ...(r.ok.sugestao && { sugestao: r.ok.sugestao }) })
      else if (r.falha === 'recusado') await fila.alterar(i.id, { refinado: true })
    } finally {
      refinando.delete(i.id)
    }
  }))
}

async function chamar<T>(url: string, corpo: unknown): Promise<Resposta<T>> {
  let res: Response
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(corpo),
      signal: AbortSignal.timeout?.(20_000),
    })
    if (res.ok) return { ok: await res.json() }
  } catch {
    return { falha: 'rede' }
  }
  if (res.status === 401) return { falha: 'sessao' }
  if (res.status === 409) return { falha: 'outra-conta' }
  if (res.status === 422 || res.status === 404 || res.status === 400) {
    const { erro } = await res.json().catch(() => ({ erro: null }))
    return { falha: 'recusado', erro: erro ?? 'Não consegui guardar.' }
  }
  return { falha: 'rede' }
}

const URL_FILA = '/api/captura/fila'
export const apiFila: ApiFila = {
  guardar:     i => chamar(URL_FILA, { acao: 'guardar', usuario: i.usuario, id: i.id, texto: i.texto, data: i.data }),
  confirmar:   (i, gasto) => chamar(URL_FILA, { acao: 'confirmar', usuario: i.usuario, id: i.id, gasto }),
  descartar:   i => chamar(URL_FILA, { acao: 'descartar', usuario: i.usuario, id: i.id }),
  interpretar: i => chamar('/api/captura/interpretar', { id: i.id }),
}
