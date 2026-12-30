import type { Aprendido, NovoGastoInput } from '@/app/(app)/actions'
import type { Repetida } from '@/components/pergunta-parecida'
import type { DadosCasca, Pendente, TipoCaptura } from './casca'
import type { TetoCruzado } from './consultor/cabe'
import type { Escopo } from './captura/escopo'
import type { Interpretacao } from './captura/regra'
import { faltaSubir, LISTA_VAZIA, type ListaGuardada } from './mercado/lista'
import type { Correcao, ItemNota } from './notinha'
import type { PlanoRacha, Racha } from './racha/dividir'

/**
 * Fila do aparelho: o gasto é guardado aqui primeiro e sobe por trás.
 * Tudo é chaveado por usuário e some ao sair da conta (apagarTudo).
 */

export type Desfecho = 'confirmada' | 'descartada' | 'desfeita'

/** O que a pessoa mudou no cartão. Vale sobre qualquer leitura. */
export type Ajuste = {
  valor_centavos?: number
  parcelas?: number
  pagador_id?: string
  categoria_id?: number
  data_compra?: string
  /** Gasto só de uma pessoa (id), ou null para 50/50 */
  deQuem?: string | null
}

export type RachaItem = {
  /** "racha com 3 amigos", escrito depois do gasto */
  texto?: string
  /** O que a pessoa confirmou, enquanto não é rachado */
  plano?: PlanoRacha
  feito?: Racha
  erro?: string
}

export type ItemFila = {
  /** UUID criado no aparelho: é também o id da captura no servidor */
  id: string
  /** null = escrito antes de o aparelho saber quem é (primeira abertura) */
  usuario: string | null
  texto: string
  /** Decidido antes de gravar; a IA nunca muda */
  escopo: Escopo
  /** Ficou pessoal porque não deu para saber de quem era */
  duvida: boolean
  /** Uma mensagem pode ter vários gastos: mesmo grupo, um balão só */
  grupo: string
  mensagem: string
  tipo: TipoCaptura
  /** Só notinha */
  loja: string | null
  itens: ItemNota[]
  /** Veio da fila do servidor: quem anotou. null = escrito aqui na conversa */
  autor: string | null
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
  ajuste: Ajuste
  /** Hora da última mudança de escopo ou ajuste, e da última que o servidor recebeu */
  versao: number
  versaoServidor: number
  /**
   * Gasto de "Terminei a compra": depois de confirmado, fecha a lista.
   * Com notinha a pessoa confere os itens; sem, saem os que estavam no carrinho.
   */
  compra: { notinha: true } | { notinha: false; chaves: string[] } | null
  /** O que a pessoa tocou. Vale sobre qualquer sugestão que chegar depois. */
  decisao: { tipo: 'confirmar'; gasto: NovoGastoInput; corrigiu?: boolean; mesmoAssim?: boolean; racha?: boolean }
    | { tipo: 'descartar' } | { tipo: 'juntar'; alvo: string } | { tipo: 'desfazer' } | null
  /** O servidor achou uma compra igual do casal: espera "É a mesma" ou "São duas" */
  parecida: Repetida | null
  /** Categoria que esta correção ensinou */
  aprendido: Aprendido | null
  /** Este gasto fez a categoria chegar a 90% ou 100% do teto. Ausente em item de versão anterior */
  teto?: TetoCruzado
  /** null = o texto decide se a conta do racha aparece; false = não rachar */
  racha: RachaItem | false | null
  feito: Desfecho | null
  erro: string | null
}

export function novoItem(
  id: string, texto: string, data: string, usuario: string | null, criadoEm: number, extra: Partial<ItemFila> = {},
): ItemFila {
  return {
    id, usuario, texto, data, criadoEm,
    escopo: 'casal', duvida: false, grupo: id, mensagem: texto, autor: null,
    tipo: 'texto', loja: null, itens: [],
    tentado: false, enviado: false, refinado: false,
    sugestao: null, ajuste: {}, versao: 0, versaoServidor: 0,
    compra: null, decisao: null, parecida: null, aprendido: null, racha: null, feito: null, erro: null,
    ...extra,
  }
}

/** Captura do servidor em forma de item: ao tocar no cartão, ela entra na fila. */
export function itemDoServidor(p: Pendente, usuario: string): ItemFila {
  return novoItem(p.id, p.texto, p.sugestao.data_compra, usuario, Date.parse(p.em), {
    escopo: p.escopo, autor: p.autor, sugestao: p.sugestao,
    tipo: p.tipo ?? 'texto', loja: p.loja ?? null, itens: p.itens ?? [], tentado: true, enviado: true, refinado: true,
  })
}

/** Mudou no cartão e o servidor ainda não sabe */
const ajustePendente = (i: ItemFila) => i.versao !== i.versaoServidor

/** Compra feita (registrada aqui, ou já anotada pelo outro), e a lista ainda não foi fechada */
export const compraAberta = (i: ItemFila) => !!i.compra && i.escopo === 'casal'
  && (i.feito === 'confirmada' || (i.feito === 'descartada' && !!i.parecida))

/** Some ao sair da conta sem ter chegado ao servidor? */
export const naoEnviado = (i: ItemFila) => !i.feito && (!i.enviado || i.decisao !== null || ajustePendente(i))

/** Enviado antes, sem decisão aqui e fora da fila do servidor: resolvido em outro lugar. */
export function resolvidosFora(itens: ItemFila[], enviadosAntes: Set<string>, pendentes: Pick<Pendente, 'id'>[]): string[] {
  const noServidor = new Set(pendentes.map(p => p.id))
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
/** A conversa fica em outro banco: subir a versão deste travaria com o app aberto em duas abas */
export const BANCO_CONVERSA = 'dindin-conversa'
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
    return todos
      .filter(i => i.usuario === usuario)
      // Item guardado por versão anterior não tem os campos novos
      .map(i => novoItem(i.id, i.texto, i.data, i.usuario, i.criadoEm, i))
      .sort((a, b) => a.criadoEm - b.criadoEm)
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
      d.onsuccess = () => {
        const dados = d.result as DadosCasca | undefined
        if (!dados) return devolver(null)
        // Guardado por versão anterior: pendentes eram só os ids
        devolver({
          ...dados,
          parceiroAdmin: dados.parceiroAdmin ?? true,
          pendentes: dados.pendentes.filter(p => typeof p === 'object'),
        })
      }
    }
  })
}

const chaveLista = (usuario: string) => `lista:${usuario}`

/** Guarda os dados de quem está na sessão e apaga os de qualquer outra pessoa. */
export async function guardarDados(dados: DadosCasca): Promise<void> {
  return transacao<void>('dados', 'readwrite', s => {
    const lista = s.get(chaveLista(dados.eu.id))
    lista.onsuccess = () => {
      s.clear()
      s.put(dados, dados.eu.id)
      s.put(dados.eu.id, ULTIMO)
      if (lista.result) s.put(lista.result, chaveLista(dados.eu.id))
    }
  })
}

/** Lê e grava a lista de compras na mesma transação: toque e rede não se atropelam. */
export async function mudarLista(usuario: string, fazer: (l: ListaGuardada) => ListaGuardada): Promise<ListaGuardada> {
  return transacao<ListaGuardada>('dados', 'readwrite', (s, devolver) => {
    const r = s.get(chaveLista(usuario))
    r.onsuccess = () => {
      const nova = fazer((r.result as ListaGuardada | undefined) ?? LISTA_VAZIA)
      s.put(nova, chaveLista(usuario))
      devolver(nova)
    }
  })
}

/** Quantas mudanças da lista ainda não subiram. */
export async function listaPendente(usuario: string): Promise<number> {
  return transacao<number>('dados', 'readonly', (s, devolver) => {
    const r = s.get(chaveLista(usuario))
    r.onsuccess = () => devolver(faltaSubir(r.result as ListaGuardada | undefined))
  })
}

/** Quantos gastos e mudanças da lista se perderiam se o aparelho fosse limpo agora. */
export async function contarNaoEnviados(): Promise<number> {
  const gastos = await transacao<number>('fila', 'readonly', (s, devolver) => {
    const r = s.getAll()
    r.onsuccess = () => devolver((r.result as ItemFila[]).filter(naoEnviado).length)
  })
  const usuario = await transacao<string | undefined>('dados', 'readonly', (s, devolver) => {
    const r = s.get(ULTIMO)
    r.onsuccess = () => devolver(r.result)
  })
  return gastos + (usuario ? await listaPendente(usuario) : 0)
}

const excluirBanco = (nome: string) => new Promise<void>(ok => {
  const r = indexedDB.deleteDatabase(nome)
  // Se outra aba segurar o arquivo, não trava a saída
  r.onsuccess = r.onerror = r.onblocked = () => ok()
})

/** Ao sair da conta: a conversa, a fila, os dados e os próprios bancos. */
export async function apagarTudo(): Promise<void> {
  // Primeiro, para uma falha na fila não deixar a conversa no aparelho
  await excluirBanco(BANCO_CONVERSA)
  await transacao<void>('fila', 'readwrite', s => { s.clear() })
  await transacao<void>('dados', 'readwrite', s => { s.clear() })
  ;(await banco()).close()
  aberto = null
  await excluirBanco(BANCO)
}

/* ── Subida ─────────────────────────────────────────────────── */

/** Por que a subida parou. `recusado` é do item; os outros param a fila toda. */
export type Falha = { falha: 'rede' | 'sessao' | 'outra-conta' } | { falha: 'recusado'; erro: string }
export type Resposta<T> = { ok: T } | Falha

export type GastoSeparadoIA = { id: string; texto: string; sugestao: Interpretacao }

type Confirmar = Extract<ItemFila['decisao'], { tipo: 'confirmar' }>

export type ApiFila = {
  guardar(i: ItemFila): Promise<Resposta<{ status: 'pendente' | Desfecho; sugestao: Interpretacao }>>
  ajustar(i: ItemFila): Promise<Resposta<{ status: 'pendente' | Desfecho }>>
  confirmar(i: ItemFila, d: Confirmar): Promise<Resposta<{ status: Desfecho; aprendido?: Aprendido; teto?: TetoCruzado; racha?: { data?: Racha | null; error?: string } } | { status: 'parecida'; com: Repetida['com'] }>>
  juntar(i: ItemFila, alvo: string): Promise<Resposta<{ status: Desfecho }>>
  descartar(i: ItemFila): Promise<Resposta<{ status: Desfecho }>>
  desfazer(i: ItemFila): Promise<Resposta<{ status: Desfecho }>>
  /** O primeiro é o próprio item; os outros nasceram da separação. Vazio = nada mudou */
  interpretar(i: ItemFila): Promise<Resposta<{ escopo?: Escopo; gastos: GastoSeparadoIA[] }>>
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
    // Rachar precisa de internet: o gasto espera na fila, e o racha, por outro toque
    const parar = async <F>(falha: F): Promise<F> => {
      if (item?.decisao?.tipo === 'confirmar' && item.decisao.racha) await fila.alterar(id, { decisao: { ...item.decisao, racha: false } })
      return falha
    }

    if (!item.enviado) {
      if (item.decisao?.tipo === 'descartar' && !item.tentado) {
        await fila.alterar(id, { feito: 'descartada' })
        continue
      }
      await fila.alterar(id, { tentado: true })
      const r = await api.guardar(item)
      if ('falha' in r) {
        if (r.falha !== 'recusado') return parar(r.falha)
        await fila.alterar(id, { erro: r.erro })
        continue
      }
      const { status, sugestao } = r.ok
      await fila.alterar(id, { enviado: true, sugestao, erro: null, feito: status === 'pendente' ? null : status })
      item = await ler()
    }

    // Antes de confirmar: o escopo do servidor decide para qual tabela o gasto vai
    if (item && !item.feito && ajustePendente(item) && (!item.decisao || item.decisao.tipo === 'confirmar')) {
      const { versao } = item
      const r = await api.ajustar(item)
      if ('falha' in r) {
        if (r.falha !== 'recusado') return parar(r.falha)
        await fila.alterar(id, { decisao: null, erro: r.erro })
        continue
      }
      await fila.alterar(id, { versaoServidor: versao, erro: null, ...(r.ok.status !== 'pendente' && { feito: r.ok.status }) })
      item = await ler()
    }

    if (!item || item.feito || !item.decisao) continue
    const { decisao } = item
    const { tipo } = decisao
    const r = tipo === 'confirmar' ? await api.confirmar(item, decisao)
      : tipo === 'juntar' ? await api.juntar(item, decisao.alvo)
      : tipo === 'desfazer' ? await api.desfazer(item)
      : await api.descartar(item)
    if ('ok' in r) {
      if (r.ok.status === 'parecida' && tipo === 'confirmar') {
        const { gasto, corrigiu = false } = decisao
        await fila.alterar(id, { decisao: null, erro: null, parecida: { com: r.ok.com, gasto, corrigiu } })
      } else if (r.ok.status !== 'parecida') {
        await fila.alterar(id, { feito: r.ok.status, erro: null, aprendido: ('aprendido' in r.ok && r.ok.aprendido) || null,
          teto: 'teto' in r.ok ? r.ok.teto : undefined,
          // Registrou, mas pode não ter rachado: o cartão oferece tentar de novo
          ...(tipo === 'confirmar' && decisao.racha && item.racha && {
            racha: 'racha' in r.ok && r.ok.racha?.data ? { feito: r.ok.racha.data } : { ...item.racha, erro: ('racha' in r.ok && r.ok.racha?.error) || '' },
          }),
        })
      }
    }
    else if (r.falha !== 'recusado') return parar(r.falha)
    // Não desfez: o gasto continua registrado
    else if (tipo === 'desfazer') await fila.alterar(id, { decisao: null, feito: 'confirmada', erro: r.erro })
    // Recusado: volta a perguntar, com o motivo à vista
    else await fila.alterar(id, { decisao: null, parecida: null, erro: r.erro })
  }
  return 'ok'
}

const refinando = new Set<string>()

/** Pede à IA o que as regras não leram. Fora da subida: até 12 s por item. */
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
      if ('ok' in r) {
        const [meu, ...outros] = r.ok.gastos
        await fila.alterar(i.id, { refinado: true, ...(meu && { sugestao: meu.sugestao, texto: meu.texto }) })
        // Se a pessoa trocou o escopo enquanto a IA pensava, as partes seguem a escolha dela
        const agora = outros.length ? (await fila.listar(usuario)).find(x => x.id === i.id) ?? i : i
        const escopoNoServidor = r.ok.escopo ?? i.escopo
        for (const [k, o] of Array.from(outros.entries())) {
          await fila.guardar(novoItem(o.id, o.texto, i.data, usuario, i.criadoEm + (k + 1) / 1000, {
            escopo: agora.escopo,
            versao: agora.escopo === escopoNoServidor ? 0 : agora.versao,
            duvida: i.duvida, grupo: i.grupo, mensagem: i.mensagem,
            sugestao: o.sugestao, tentado: true, enviado: true, refinado: true,
          }))
        }
      }
      else if (r.falha === 'recusado') await fila.alterar(i.id, { refinado: true })
    } finally {
      refinando.delete(i.id)
    }
  }))
}

export async function chamar<T>(url: string, corpo: unknown): Promise<Resposta<T>> {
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
  guardar:     i => chamar(URL_FILA, {
    acao: 'guardar', usuario: i.usuario, id: i.id, texto: i.texto, data: i.data, escopo: i.escopo,
  }),
  ajustar:     i => chamar(URL_FILA, {
    acao: 'ajustar', usuario: i.usuario, id: i.id, escopo: i.escopo,
    valor_centavos: i.ajuste.valor_centavos, pagador_id: i.ajuste.pagador_id,
    categoria_id: i.ajuste.categoria_id, data_compra: i.ajuste.data_compra,
  }),
  confirmar:   (i, d) => chamar(URL_FILA, {
    acao: 'confirmar', usuario: i.usuario, id: i.id, escopo: i.escopo, gasto: d.gasto,
    corrigiu: !!d.corrigiu, mesmo_assim: !!d.mesmoAssim, racha: d.racha && i.racha ? i.racha.plano : undefined,
  }),
  juntar:      (i, alvo) => chamar(URL_FILA, { acao: 'juntar', usuario: i.usuario, id: i.id, alvo }),
  descartar:   i => chamar(URL_FILA, { acao: 'descartar', usuario: i.usuario, id: i.id }),
  desfazer:    i => chamar(URL_FILA, { acao: 'desfazer', usuario: i.usuario, id: i.id }),
  interpretar: i => chamar('/api/captura/interpretar', { id: i.id }),
}

/** Fora da fila: a tela de correção espera a resposta. */
export const corrigirNaRede = (i: ItemFila, notinha: Correcao): Promise<Resposta<{ status: 'pendente' }>> =>
  chamar(URL_FILA, { acao: 'corrigir', usuario: i.usuario, id: i.id, notinha })

/** "Anotado: Cobasi é Pet." → Desfazer */
export const esquecerNaRede = (i: ItemFila, { termo, pessoal, anterior }: Aprendido): Promise<Resposta<{ ok: true }>> =>
  chamar(URL_FILA, { acao: 'esquecer', usuario: i.usuario, id: i.id, termo, pessoal, anterior })
