import { chamar, type Resposta } from '../fila-local'
import { bemDiferente, chaveConta, type ContaPendente, type MesContas, type Modo } from './agrupar'

/**
 * O que a pessoa respondeu nesta abertura. Fica fora dos componentes para o
 * cartão ser o mesmo na conversa e na aba, e para "pode" valer como o botão.
 * Nunca vai para a fila: sem internet não se sabe se o outro já respondeu.
 */

export type Situacao =
  | { fase: 'enviando' }
  | { fase: 'erro'; erro: string }
  /** Valor bem diferente: espera um segundo toque */
  | { fase: 'confere'; valor: number }
  | { fase: 'registrada'; valor: number; gasto: string; oferecer: boolean }
  /** Outro aparelho respondeu antes */
  | { fase: 'ja-registrada'; valor: number | null }
  | { fase: 'adiada' }
  | { fase: 'pulada' }

export type Registro = { conta: ContaPendente; dia: string; situacao: Situacao }

let registros: ReadonlyMap<string, Registro> = new Map()
const ouvintes = new Set<() => void>()

export const lerRegistros = () => registros
export function ouvirRegistros(f: () => void) {
  ouvintes.add(f)
  return () => { ouvintes.delete(f) }
}

function por(conta: ContaPendente, dia: string, situacao: Situacao | null) {
  const novo = new Map(registros)
  if (situacao) novo.set(chaveConta(conta), { conta, dia, situacao })
  else novo.delete(chaveConta(conta))
  registros = novo
  ouvintes.forEach(f => f())
}

const TERMINADAS = ['registrada', 'ja-registrada', 'adiada', 'pulada']

/** O que ainda pergunta e o que já foi respondido hoje. O dia vira com o app aberto. */
export function separar(pendentes: ContaPendente[], mapa: ReadonlyMap<string, Registro>, hoje: string) {
  const feitas = Array.from(mapa.values()).filter(r => r.dia === hoje && TERMINADAS.includes(r.situacao.fase))
  const chaves = new Set(feitas.map(r => chaveConta(r.conta)))
  return { abertas: pendentes.filter(c => !chaves.has(chaveConta(c))), feitas }
}

export type RespostaConfirmar = { id: string; oferecer: boolean } | { jaRegistrada: true; valor: number | null }

const SEM_REDE = 'Preciso de internet para isto: a outra pessoa pode já ter respondido.'

/** Pedido à rota. Sessão perdida ou outra conta recomeçam a tela. */
export async function pedir<T>(corpo: Record<string, unknown>): Promise<{ ok: T } | { erro: string }> {
  const r: Resposta<T> = await chamar('/api/contas', corpo)
  if ('ok' in r) return r
  if (r.falha === 'sessao') window.location.replace('/login')
  if (r.falha === 'outra-conta') window.location.reload()
  return { erro: r.falha === 'recusado' ? r.erro : SEM_REDE }
}

/** Contexto de quem responde: quem é, que dia é e o que fazer quando algo mudou */
export type Quem = { usuario: string; hoje: string; mudou: () => void }

const enviando = (c: ContaPendente) => registros.get(chaveConta(c))?.situacao.fase === 'enviando'

/**
 * valor null = o sugerido, ou o que está sendo conferido. Um valor bem
 * diferente só grava quando `conferido`.
 */
export async function confirmar(q: Quem, conta: ContaPendente, valor: number | null, conferido = false): Promise<boolean> {
  if (enviando(conta)) return false
  const antes = registros.get(chaveConta(conta))?.situacao
  if (valor === null && antes?.fase === 'confere') { valor = antes.valor; conferido = true }
  const v = valor ?? conta.valor_sugerido_centavos
  if (!conferido && bemDiferente(v, conta.valor_sugerido_centavos)) {
    por(conta, q.hoje, { fase: 'confere', valor: v })
    return false
  }
  por(conta, q.hoje, { fase: 'enviando' })
  const r = await pedir<RespostaConfirmar>({
    acao: 'confirmar', usuario: q.usuario, template_id: conta.template_id, competencia: conta.competencia, valor_centavos: v,
  })
  por(conta, q.hoje, 'erro' in r ? { fase: 'erro', erro: r.erro }
    : 'jaRegistrada' in r.ok ? { fase: 'ja-registrada', valor: r.ok.valor }
    : { fase: 'registrada', valor: v, gasto: r.ok.id, oferecer: r.ok.oferecer })
  if ('erro' in r) return false
  q.mudou()
  return true
}

/** Uma de cada vez: se uma falhar, as outras ficam registradas. */
export async function confirmarTodas(q: Quem, contas: { conta: ContaPendente; valor: number }[]) {
  for (const { conta, valor } of contas) await confirmar({ ...q, mudou: () => {} }, conta, valor, true)
  q.mudou()
}

export async function adiar(q: Quem, conta: ContaPendente, quando: 'amanha' | 'nunca') {
  if (enviando(conta)) return
  por(conta, q.hoje, { fase: 'enviando' })
  const r = await pedir({ acao: 'adiar', usuario: q.usuario, template_id: conta.template_id, competencia: conta.competencia, quando })
  por(conta, q.hoje, 'erro' in r ? { fase: 'erro', erro: r.erro } : { fase: quando === 'amanha' ? 'adiada' : 'pulada' })
  if (!('erro' in r)) q.mudou()
}

/** Volta a perguntar. Devolve o erro, se não deu. */
export async function desfazer(q: Quem, r: Registro): Promise<string | null> {
  const { conta, situacao: s } = r
  const base = { usuario: q.usuario, template_id: conta.template_id }
  const resposta = await pedir(s.fase === 'registrada'
    ? { ...base, acao: 'desfazer', gasto_id: s.gasto, valor_anterior: conta.valor_sugerido_centavos }
    : { ...base, acao: 'adiar', competencia: conta.competencia, quando: 'hoje' })
  if ('erro' in resposta) return resposta.erro
  por(conta, q.hoje, null)
  q.mudou()
  return null
}

export const recusarOferta = (q: Quem, r: Registro) =>
  r.situacao.fase === 'registrada' && por(r.conta, q.hoje, { ...r.situacao, oferecer: false })

export const buscarMes = () => pedir<MesContas>({ acao: 'buscar' })
export const mudarModo = (usuario: string, template_id: string, modo: Modo) =>
  pedir<{ id: string }>({ acao: 'modo', usuario, template_id, modo })
export const cancelarConferencia = (q: Quem, conta: ContaPendente) => por(conta, q.hoje, null)
