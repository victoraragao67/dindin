import type { PersonaId } from '../agentes/registro'
import type { Escopo } from '../captura/escopo'
import { NADA_VISTO, type Vistas } from '../agentes/entradas'
import { diaPorExtenso } from '../contas/agrupar'
import { somarDias } from '../captura/texto'
import { BANCO_CONVERSA } from '../fila-local'

/**
 * A conversa guardada só neste aparelho, em um banco à parte da fila: nunca vai
 * para o servidor, log, IA ou painel. É de uma pessoa só; a outra conta não lê
 * e ainda apaga. Falhar aqui nunca atrapalha registrar um gasto.
 */

/** Uma fala e a resposta dela. `id` é o do gasto, quando é um gasto. */
export type Linha = {
  id: string
  usuario: string
  em: number
  /** Quem respondeu */
  quem: PersonaId
  tipo: 'gasto' | 'pergunta' | 'resposta' | 'entrada'
  /** O que a pessoa disse; vazio = o agente falou sozinho */
  texto: string
  escopo: Escopo
  /** O que foi respondido, em texto. Nunca imagem nem áudio */
  resumo: string
  /** Vários gastos em uma mensagem: um balão só */
  grupo?: string
  /** Cancelado depois, em "últimos gastos" */
  cancelado?: boolean
}

export const DIAS = 30
export const MENSAGENS = 300
const DIA_MS = 86_400_000

const mensagensDe = (l: Linha) => (l.texto ? 2 : 1)

/** O que fica: 30 dias e 300 mensagens, saindo primeiro as mais antigas. */
export function podar(linhas: Linha[], agora: number): Linha[] {
  let total = 0
  return [...linhas].sort((a, b) => b.em - a.em)
    .filter(l => agora - l.em < DIAS * DIA_MS && (total += mensagensDe(l)) <= MENSAGENS)
    .reverse()
}

const emBRT = (em: number, o: Intl.DateTimeFormatOptions) => new Date(em).toLocaleString('en-CA', { timeZone: 'America/Sao_Paulo', ...o })
export const diaDe = (em: number) => emBRT(em, { year: 'numeric', month: '2-digit', day: '2-digit' })

/** "Hoje", "Ontem", "28 de dezembro" */
export function rotuloDia(em: number, hoje: string): string {
  const dia = diaDe(em)
  if (dia === hoje) return 'Hoje'
  if (dia === somarDias(hoje, -1)) return 'Ontem'
  return diaPorExtenso(dia) + (dia.slice(0, 4) === hoje.slice(0, 4) ? '' : ` de ${dia.slice(0, 4)}`)
}

/** "ontem, 14h10" */
export function quandoFoi(em: number, hoje: string): string {
  const [h, m] = emBRT(em, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).split(':')
  const dia = rotuloDia(em, hoje)
  return `${dia[0].toLowerCase()}${dia.slice(1)}, ${Number(h)}h${m}`
}

/* ── Banco do aparelho ──────────────────────────────────────── */

type Extra = Vistas & { apagadaEm: number }
const EXTRA: Extra = { ...NADA_VISTO, apagadaEm: 0 }

let aberto: Promise<IDBDatabase> | null = null
function banco(): Promise<IDBDatabase> {
  return aberto ??= new Promise<IDBDatabase>((ok, falha) => {
    const req = indexedDB.open(BANCO_CONVERSA, 1)
    req.onupgradeneeded = () => {
      req.result.createObjectStore('linhas', { keyPath: ['usuario', 'id'] })
      req.result.createObjectStore('extra')
    }
    req.onsuccess = () => {
      const db = req.result
      // Não segura a exclusão ao sair da conta
      db.onversionchange = () => { db.close(); aberto = null }
      db.onclose = () => { aberto = null }
      ok(db)
    }
    req.onerror = () => falha(req.error)
  }).catch(err => { aberto = null; throw err })
}

type Lojas = { linhas: IDBObjectStore; extra: IDBObjectStore }
/** Bloqueado, cheio ou apagado pelo sistema: segue sem histórico */
async function usar<T>(padrao: T, fazer: (l: Lojas, devolver: (v: T) => void) => void): Promise<T> {
  try {
    const db = await banco()
    return await new Promise<T>((ok, falha) => {
      let valor = padrao
      const t = db.transaction(['linhas', 'extra'], 'readwrite')
      t.oncomplete = () => ok(valor)
      t.onerror = t.onabort = () => falha(t.error)
      fazer({ linhas: t.objectStore('linhas'), extra: t.objectStore('extra') }, v => { valor = v })
    })
  } catch {
    return padrao
  }
}

/** Só o que é desta pessoa. O que for de outra conta sai do aparelho aqui. */
export const lerLinhas = (usuario: string, agora: number) => usar<Linha[]>([], (s, devolver) => {
  const r = s.linhas.getAll()
  r.onsuccess = () => {
    const todas = r.result as Linha[]
    const minhas = podar(todas.filter(l => l.usuario === usuario), agora)
    const ficam = new Set(minhas)
    for (const l of todas) if (!ficam.has(l)) s.linhas.delete([l.usuario, l.id])
    devolver(minhas)
  }
  const chaves = s.extra.getAllKeys()
  chaves.onsuccess = () => { for (const c of chaves.result) if (c !== usuario) s.extra.delete(c) }
})

/** Regravar a mesma linha atualiza; a hora e o "cancelado" de antes ficam. */
export const guardarLinhas = (linhas: Linha[]) => linhas.length ? usar<void>(undefined, s => {
  const e = s.extra.get(linhas[0].usuario)
  e.onsuccess = () => {
    const { apagadaEm } = { ...EXTRA, ...e.result as Extra | undefined }
    for (const l of linhas) {
      // Ainda na tela, mas de antes de "Apagar conversa"
      if (l.em <= apagadaEm) continue
      const r = s.linhas.get([l.usuario, l.id])
      r.onsuccess = () => {
        const antes = r.result as Linha | undefined
        s.linhas.put({ ...l, em: antes?.em ?? l.em, ...(antes?.cancelado && { cancelado: true }) })
      }
    }
  }
}) : Promise.resolve()

export const tirarLinha = (usuario: string, id: string) => usar<void>(undefined, s => { s.linhas.delete([usuario, id]) })

const ouvintes = new Set<(id: string, cancelado: boolean) => void>()
export function ouvirCancelados(f: (id: string, cancelado: boolean) => void) {
  ouvintes.add(f)
  return () => { ouvintes.delete(f) }
}
export function marcarCancelado(usuario: string, id: string, cancelado: boolean) {
  ouvintes.forEach(f => f(id, cancelado))
  return usar<void>(undefined, s => {
    const r = s.linhas.get([usuario, id])
    r.onsuccess = () => { if (r.result) s.linhas.put({ ...r.result, cancelado }) }
  })
}

/** Só a conversa: a fila de gastos é outro banco. */
export const apagarConversa = (usuario: string, agora: number) => usar<void>(undefined, s => {
  s.linhas.clear()
  mudarExtra(s, usuario, e => ({ ...e, apagadaEm: agora }))
})

function mudarExtra(s: Lojas, usuario: string, fazer: (e: Extra) => Extra) {
  const r = s.extra.get(usuario)
  r.onsuccess = () => { s.extra.put(fazer({ ...EXTRA, ...r.result as Extra | undefined }), usuario) }
}

/* As entradas já mostradas. Em memória também: sem o banco, não se repetem nesta abertura. */
let naMemoria: { usuario: string; v: Vistas } | null = null

export async function lerVistas(usuario: string): Promise<Vistas> {
  if (naMemoria?.usuario === usuario) return naMemoria.v
  const v = await usar<Vistas>(NADA_VISTO, (s, devolver) => {
    const r = s.extra.get(usuario)
    r.onsuccess = () => devolver({ ...EXTRA, ...r.result })
  })
  naMemoria = { usuario, v: { vistas: v.vistas, caladas: v.caladas } }
  return naMemoria.v
}
export async function anotarVista(usuario: string, onde: keyof Vistas, chave: string, hoje: string) {
  const v = await lerVistas(usuario)
  naMemoria = { usuario, v: { ...v, [onde]: { ...v[onde], [chave]: hoje } } }
  const { vistas, caladas } = naMemoria.v
  await usar<void>(undefined, s => mudarExtra(s, usuario, e => ({ ...e, vistas, caladas })))
}
