'use client'

import { useEffect, useRef, useState } from 'react'
import { CHAVE_PIX, type DadosCasca } from '@/lib/casca'
import { lerCartao } from '@/lib/cartao'
import { reais } from '@/lib/contas/agrupar'
import { todayBRTStr } from '@/lib/date'
import { chamar, type ItemFila } from '@/lib/fila-local'
import { formatCurrency } from '@/lib/money'
import { paraCampo } from '@/lib/notinha'
import {
  aReceber, amigos, comArtigo, dividir, faltam, MAX_AMIGOS, parteDaCasa, textoCobranca, TITULO_PADRAO,
  type DivisaoCasa, type PlanoRacha, type Racha, type StatusPessoa,
} from '@/lib/racha/dividir'
import { lerRacha } from '@/lib/racha/entender'
import { Assinatura } from './assinatura'
import { CARTAO, Claro, CORES, Erro, Escuro, Texto, valorValido } from './pecas'

/* Rachar com amigos e cobrar, num arquivo só carregado sob demanda (lib/agentes/registro.ts). */

async function pedir<T = Racha | null>(corpo: Record<string, unknown>): Promise<{ ok: T } | { erro: string }> {
  const r = await chamar<T>('/api/racha', corpo)
  if ('ok' in r) return r
  if (r.falha === 'sessao') window.location.replace('/login')
  if (r.falha === 'outra-conta') window.location.reload()
  return { erro: r.falha === 'recusado' ? r.erro : 'Não consegui agora. Confira a internet e tente de novo.' }
}

const juntos = (nomes: string[]) => new Intl.ListFormat('pt-BR').format(nomes)
const CAMPO = 'h-12 min-w-0 rounded-xl border bg-transparent px-3 text-base'
const BORDA = { borderColor: 'var(--border)' }

function Opcao({ marcada, onClick, children }: { marcada: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button" aria-pressed={marcada} onClick={onClick}
      className="min-h-[44px] rounded-full border px-3.5 text-sm font-semibold transition-opacity active:opacity-70"
      style={marcada ? { background: 'var(--ink)', borderColor: 'var(--ink)', color: 'var(--card)' } : { background: 'var(--bg)', ...BORDA }}
    >{children}</button>
  )
}

/* ── A conta, antes de rachar ───────────────────────────────── */

export type GastoParaRachar = {
  total: number
  escopo: 'casal' | 'pessoal'
  pagador_id: string
  divisao: DivisaoCasa | 'customizada'
}
type Amigo = { nome: string; valor: string }

export function Conta({ gasto, texto, complemento, plano, dados, botao, ocupado, erro, onPronto, children }: {
  gasto: GastoParaRachar
  /** De onde saem os amigos e o título */
  texto: string
  /** "racha com 3 amigos", escrito depois do gasto */
  complemento?: string
  /** Já preenchido antes */
  plano?: PlanoRacha
  dados: DadosCasca
  botao: string
  ocupado: boolean
  erro?: string | null
  onPronto: (plano: PlanoRacha) => void
  children?: React.ReactNode
}) {
  const { eu, parceiro } = dados
  const { total } = gasto
  const casal = gasto.escopo === 'casal' && !!parceiro
  const outro = gasto.pagador_id === eu.id ? parceiro : eu
  /** Quem participou, se foi um só: o dono do gasto, ou quem está rachando */
  const donoDoGasto = gasto.divisao === 'so_pagador' ? gasto.pagador_id : gasto.divisao === 'so_outro' ? outro?.id : null
  const sozinho = parceiro && donoDoGasto === parceiro.id ? parceiro : eu

  const [inicial] = useState(() => {
    const lido = lerRacha(complemento ?? texto, parceiro?.apelido ?? null)
    return { ...lido, titulo: complemento && lido.titulo === TITULO_PADRAO ? lerRacha(texto, null).titulo : lido.titulo }
  })
  const [titulo, setTitulo] = useState(plano?.titulo ?? inicial.titulo)
  const [lista, setLista] = useState<Amigo[]>(() => plano
    ? plano.pessoas.map(p => ({ nome: p.nome, valor: paraCampo(p.valor_centavos) }))
    : Array.from({ length: inicial.amigos ?? 0 }, (_, i) => ({ nome: inicial.nomes[i] ?? '', valor: '' })))
  const [dupla, setDupla] = useState(casal && (plano?.divisao ? plano.divisao === '50_50' : !donoDoGasto))
  const [lembrar, setLembrar] = useState<PlanoRacha['lembrar']>(plano ? plano.lembrar : 3)
  const [abrir, setAbrir] = useState(false)

  const n = lista.length
  // Valor escrito que não é um valor: a conta não fecha
  const fixos = lista.map(a => (a.valor.trim() ? valorValido(a.valor) ?? 0 : null))
  const conta = n > 0 ? dividir(total, dupla ? 2 : 1, fixos) : null
  const deCasa = dupla ? ['você', parceiro!.apelido] : [sozinho === eu ? 'você' : sozinho.apelido]
  const nomes = lista.map(a => a.nome.trim()).filter(Boolean)
  const quem = juntos([...deCasa, ...(nomes.length === n ? nomes : [amigos(n)])])
  const alterar = (i: number, m: Partial<Amigo>) => setLista(l => l.map((a, k) => (k === i ? { ...a, ...m } : a)))
  const recebedor = casal && gasto.pagador_id !== eu.id ? parceiro : null

  function pronto() {
    if (!conta || !titulo.trim()) return
    const divisao = !casal ? undefined
      : dupla ? (donoDoGasto ? '50_50' as const : undefined)
      : sozinho.id === gasto.pagador_id ? 'so_pagador' as const : 'so_outro' as const
    onPronto({
      titulo: titulo.trim(), lembrar, ...(divisao && { divisao }),
      pessoas: lista.map((a, i) => ({ nome: a.nome.trim() || `Amigo ${i + 1}`, valor_centavos: conta.partes[i] })),
    })
  }

  return (
    <div role="group" aria-label="Rachar com amigos" className="flex flex-col gap-3.5 border-t pt-3.5" style={BORDA}>
      <p className="text-base [overflow-wrap:anywhere]"><strong>{titulo.trim() || 'Sem nome'}</strong> · {formatCurrency(total)}</p>

      <div className="flex flex-wrap items-center gap-2">
        <div role="group" aria-label="Número de amigos" className="flex items-center gap-1 rounded-full border" style={BORDA}>
          <button type="button" aria-label="Um amigo a menos" disabled={n < 1} onClick={() => setLista(l => l.slice(0, -1))} className="h-11 w-11 text-xl transition-opacity active:opacity-70 disabled:opacity-40">−</button>
          <span className="min-w-[72px] text-center text-[15px] font-semibold">{n ? amigos(n) : 'Amigos'}</span>
          <button type="button" aria-label="Um amigo a mais" disabled={n >= MAX_AMIGOS} onClick={() => setLista(l => [...l, { nome: '', valor: '' }])} className="h-11 w-11 text-xl transition-opacity active:opacity-70 disabled:opacity-40">+</button>
        </div>
        {casal && <Opcao marcada={dupla} onClick={() => setDupla(d => !d)}>{sozinho === eu ? parceiro!.apelido : 'Você'} {dupla ? 'participou' : 'não participou'}</Opcao>}
      </div>

      <div role="status" className="space-y-1 text-base">
        {n === 0 ? <p className="font-semibold">Com quantos amigos?</p> : !conta ? (
          <p style={{ color: 'var(--erro)' }}>A conta não fecha. Confira os valores: precisa sobrar uma parte para {dupla ? 'vocês' : deCasa[0]}.</p>
        ) : (
          <>
            <p className="[overflow-wrap:anywhere]">{n + deCasa.length} pessoas: {quem}. <strong>{formatCurrency(conta.cada)} cada{fixos.some(f => f !== null) && ', fora os valores que você escreveu'}.</strong></p>
            <p>
              {dupla ? 'Vocês ficam' : sozinho === eu ? 'Você fica' : `${sozinho.apelido} fica`} com {formatCurrency(conta.casa)}.
              {' '}A receber: {formatCurrency(total - conta.casa)}{recebedor && `, por ${recebedor.apelido}`}.
            </p>
          </>
        )}
      </div>

      {n > 0 && <div><Texto onClick={() => setAbrir(a => !a)}>{abrir ? 'Esconder nomes e valores' : 'Mudar nomes e valores'}</Texto></div>}
      {abrir && n > 0 && (
        <div className="space-y-3">
          <label className="block text-sm">Nome do racha
            <input value={titulo} maxLength={60} onChange={e => setTitulo(e.target.value)} className={`${CAMPO} mt-1 w-full`} style={BORDA} />
          </label>
          <ul className="space-y-2">
            {lista.map((a, i) => (
              <li key={i} className="flex gap-2">
                <input aria-label={`Nome do amigo ${i + 1}`} placeholder={`Amigo ${i + 1}`} value={a.nome} maxLength={40} onChange={e => alterar(i, { nome: e.target.value })} className={`${CAMPO} flex-1`} style={BORDA} />
                <input
                  aria-label={`Valor de ${a.nome.trim() || `Amigo ${i + 1}`}, em reais`} inputMode="decimal" value={a.valor}
                  placeholder={conta ? paraCampo(conta.partes[i]) : ''} onChange={e => alterar(i, { valor: e.target.value })}
                  className={`${CAMPO} w-28`} style={BORDA}
                />
              </li>
            ))}
          </ul>
          <p className="text-sm" style={{ color: 'var(--muted)' }}>Sem valor escrito, divido o resto em partes iguais.</p>
        </div>
      )}

      <div role="group" aria-label="Lembrar de cobrar" className="space-y-2">
        <p className="text-sm" style={{ color: 'var(--muted)' }}>Lembrar de cobrar</p>
        <div className="flex flex-wrap gap-2">
          {([[3, 'Em 3 dias'], [7, 'Em 1 semana'], [null, 'Não lembrar']] as const).map(([v, r]) => (
            <Opcao key={r} marcada={lembrar === v} onClick={() => setLembrar(v)}>{r}</Opcao>
          ))}
        </div>
      </div>

      {erro && <Erro>{erro}</Erro>}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <Escuro certo desligado={ocupado || !conta || !titulo.trim()} onClick={pronto}>{ocupado ? 'Rachando…' : botao}</Escuro>
        {children}
      </div>
    </div>
  )
}

/* ── Dentro do cartão do gasto ──────────────────────────────── */

export function NoCartao({ item, dados, semRede, onDecidir, onEditar, onMudou }: {
  item: ItemFila
  dados: DadosCasca
  semRede: boolean
  onDecidir: (mudanca: Partial<ItemFila>) => void
  onEditar: () => void
  /** O valor registrado mudou: o saldo também */
  onMudou: () => void
}) {
  const [ocupado, setOcupado] = useState(false)
  const { valor, gasto, pagador, deQuem } = lerCartao(item, dados)
  const { texto, plano, feito, erro } = item.racha || {}
  const registrado = item.feito === 'confirmada'
  const total = valor!

  if (feito) {
    return (
      <Rachado
        racha={feito} dados={dados}
        onRacha={r => { onDecidir({ racha: r ? { feito: r } : false }); onMudou() }}
      />
    )
  }

  async function rachar(p: PlanoRacha) {
    setOcupado(true)
    const r = await pedir<Racha>({ acao: 'rachar', usuario: dados.eu.id, captura_id: item.id, escopo: item.escopo, plano: p })
    setOcupado(false)
    if ('erro' in r) return onDecidir({ racha: { texto, plano: p, erro: r.erro } })
    onDecidir({ racha: { feito: r.ok } })
    onMudou()
  }

  // Registrado, mas ainda inteiro
  if (registrado && plano) {
    return (
      <div className="flex flex-col gap-2 border-t pt-3.5" style={BORDA}>
        <p role="alert" className="text-base font-semibold">Registrei os {reais(total)}, mas {erro === undefined ? 'ainda falta rachar' : 'não consegui rachar'}.</p>
        {erro && <Erro>{erro}</Erro>}
        <div className="flex flex-wrap items-center gap-3">
          <Escuro desligado={ocupado} onClick={() => void rachar(plano)}>{ocupado ? 'Rachando…' : erro === undefined ? 'Rachar agora' : 'Tentar de novo'}</Escuro>
          <Texto desligado={ocupado} onClick={() => onDecidir({ racha: false })}>Não rachar</Texto>
        </div>
      </div>
    )
  }

  const pagadorId = pagador?.id ?? dados.eu.id
  return (
    <Conta
      key={texto}
      gasto={{ total, escopo: item.escopo, pagador_id: pagadorId, divisao: !deQuem ? '50_50' : deQuem.id === pagadorId ? 'so_pagador' : 'so_outro' }}
      texto={item.texto} complemento={texto} plano={plano} dados={dados} ocupado={ocupado} erro={erro}
      botao={registrado ? 'Rachar' : semRede ? 'Registrar e rachar depois' : 'Certo, rachar'}
      onPronto={p => {
        if (registrado) return void rachar(p)
        onDecidir({
          racha: { texto, plano: p },
          // Sem internet, o gasto sobe pela fila e o racha espera outro toque
          decisao: { tipo: 'confirmar', gasto: { ...gasto!, divisao: p.divisao ?? gasto!.divisao }, racha: !semRede },
        })
      }}
    >
      {!registrado && item.enviado && <Claro onClick={onEditar}>Editar gasto</Claro>}
      <Texto desligado={ocupado} onClick={() => onDecidir({ racha: false })}>Não rachar</Texto>
    </Conta>
  )
}

/* ── Depois de rachar: quem pagou ───────────────────────────── */

const SITUACAO: Record<StatusPessoa, string> = { falta: 'Falta pagar', pago: 'Pagou', perdoado: 'Não vai pagar' }

export function Rachado({ racha, dados, onRacha, titulo }: {
  racha: Racha
  dados: DadosCasca
  /** Como ficou no banco; null = desfeito */
  onRacha: (r: Racha | null) => void
  titulo?: React.ReactNode
}) {
  const [ocupado, setOcupado] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [cobrando, setCobrando] = useState(false)
  const travado = useRef(false)
  const devem = faltam(racha)
  const base = { usuario: dados.eu.id, racha_id: racha.id }
  const casal = racha.escopo === 'casal' && !!dados.parceiro

  /** Um toque de cada vez: o estado do React só trava no próximo desenho */
  async function fazer(corpo: Record<string, unknown>) {
    if (travado.current) return
    travado.current = true
    setOcupado(true)
    setErro(null)
    const r = await pedir({ ...base, ...corpo })
    travado.current = false
    setOcupado(false)
    if ('erro' in r) return setErro(r.erro)
    onRacha(r.ok)
  }
  const marcar = (pessoas: string[], status: StatusPessoa) => void fazer({ acao: 'marcar', pessoas, status })

  return (
    <div role="group" aria-label={`Racha: ${racha.titulo}`} className="flex flex-col gap-2 border-t pt-3.5" style={BORDA}>
      {titulo ?? (
        <p role="status" className="text-base [overflow-wrap:anywhere]">
          <strong>{racha.titulo}</strong> · {casal ? 'Ficou em casa' : 'Ficou com você'}: {formatCurrency(parteDaCasa(racha))}.
          {' '}{devem.length ? `A receber: ${formatCurrency(aReceber(racha))}${casal && racha.dono_id !== dados.eu.id ? `, por ${dados.parceiro!.apelido}` : ''}.` : 'Ninguém mais deve.'}
        </p>
      )}
      <ul>
        {racha.pessoas.map(p => (
          <li key={p.id} className="border-t py-2 first:border-t-0" style={BORDA}>
            <div className="flex justify-between gap-3 text-base">
              <span className="min-w-0 font-semibold [overflow-wrap:anywhere]">{p.nome}</span>
              <span className="shrink-0">{reais(p.valor_centavos)}</span>
            </div>
            <div className="flex min-h-[44px] flex-wrap items-center gap-x-4">
              {p.status === 'falta' ? (
                <>
                  <Texto rotulo={`${p.nome} pagou`} desligado={ocupado} onClick={() => marcar([p.id], 'pago')}>Pagou</Texto>
                  <Texto rotulo={`${p.nome} não vai pagar`} desligado={ocupado} onClick={() => marcar([p.id], 'perdoado')}>Não vai pagar</Texto>
                </>
              ) : (
                <>
                  <span className="text-sm" style={{ color: p.status === 'pago' ? 'var(--ok)' : 'var(--muted)' }}>
                    {SITUACAO[p.status]}{p.status === 'perdoado' && ': voltou para o gasto'}
                  </span>
                  <Texto rotulo={`Desfazer: ${p.nome}`} desligado={ocupado} onClick={() => marcar([p.id], 'falta')}>Desfazer</Texto>
                </>
              )}
            </div>
          </li>
        ))}
      </ul>
      {erro && <Erro>{erro}</Erro>}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        {devem.length > 0 && <Escuro desligado={ocupado} onClick={() => setCobrando(c => !c)}>Cobrar</Escuro>}
        {devem.length > 1 && <Claro desligado={ocupado} onClick={() => marcar(devem.map(p => p.id), 'pago')}>Todos pagaram</Claro>}
        {racha.pessoas.every(p => p.status !== 'pago') && <Texto desligado={ocupado} onClick={() => void fazer({ acao: 'desfazer' })}>Desfazer racha</Texto>}
      </div>
      {cobrando && devem.length > 0 && <Cobrar racha={racha} />}
    </div>
  )
}

/** O DinDin não envia nada: a pessoa escolhe para quem no compartilhar do aparelho. */
function Cobrar({ racha }: { racha: Racha }) {
  const [pix, setPix] = useState(() => { try { return localStorage.getItem(CHAVE_PIX) ?? '' } catch { return '' } })
  const [escrito, setEscrito] = useState<string | null>(null)
  const [aviso, setAviso] = useState('')
  const caixa = useRef<HTMLDivElement>(null)
  // Abre abaixo do que está à vista
  useEffect(() => { caixa.current?.scrollIntoView({ block: 'nearest' }) }, [])
  const texto = escrito ?? textoCobranca(racha, todayBRTStr(), pix)

  function mudarPix(v: string) {
    setPix(v)
    try { if (v.trim()) localStorage.setItem(CHAVE_PIX, v.trim()); else localStorage.removeItem(CHAVE_PIX) } catch {}
  }

  async function enviar() {
    try {
      if (navigator.share) return await navigator.share({ text: texto })
      await navigator.clipboard.writeText(texto)
      setAviso('Copiei a mensagem. Cole na conversa com os amigos.')
    } catch (err) {
      // Fechou o compartilhar: não é erro
      if (!(err instanceof DOMException && err.name === 'AbortError')) setAviso('Não consegui abrir o compartilhar. Copie o texto acima.')
    }
  }

  return (
    <div ref={caixa} className="scroll-mb-4 space-y-3 rounded-2xl border p-3.5" style={BORDA}>
      <label className="block text-sm">Sua chave PIX (opcional)
        <input value={pix} maxLength={100} autoComplete="off" onChange={e => mudarPix(e.target.value)} className={`${CAMPO} mt-1 w-full`} style={BORDA} />
      </label>
      <p className="text-sm" style={{ color: 'var(--muted)' }}>A chave fica só neste aparelho e some quando você sair da conta.</p>
      <label className="block text-sm">Mensagem
        <textarea value={texto} rows={4} onChange={e => setEscrito(e.target.value)} className="mt-1 w-full rounded-xl border bg-transparent p-3 text-base" style={BORDA} />
      </label>
      {aviso && <p role="status" className="text-sm">{aviso}</p>}
      <Escuro desligado={!texto.trim()} onClick={() => void enviar()}>Compartilhar</Escuro>
    </div>
  )
}

/* ── No topo da conversa, quando chega o dia ────────────────── */

type Mexido = { racha: Racha | null; aviso?: string; dia: string }

export function AReceber({ dados, onMudou }: { dados: DadosCasca; onMudou: () => void }) {
  // Quem já pagou some do servidor; aqui continua à vista, para dar para desfazer
  const [mexidos, setMexidos] = useState<Record<string, Mexido>>({})
  const hoje = todayBRTStr()
  const doServidor = dados.aReceber ?? []
  const deHoje = Object.entries(mexidos).map(([id, m]) => ({ id, ...m })).filter(m => m.dia === hoje)
  const lista = [
    ...doServidor.map(r => deHoje.find(m => m.id === r.id) ?? { racha: r }),
    ...deHoje.filter(m => m.racha && !doServidor.some(r => r.id === m.racha!.id)),
  ] as (Pick<Mexido, 'racha' | 'aviso'>)[]
  const guardar = (id: string, racha: Racha | null, aviso?: string) => {
    setMexidos(m => ({ ...m, [id]: { racha, aviso, dia: hoje } }))
    onMudou()
  }

  return (
    <>
      {lista.some(l => l.racha) && <Assinatura id="dindin" />}
      {lista.map(({ racha, aviso }) => racha && (
        <section key={racha.id} aria-label="A receber" className={`${CARTAO} space-y-3`} style={CORES}>
          <h2 className="text-sm font-semibold" style={{ color: 'var(--muted)' }}>A receber</h2>
          {aviso ? <p role="status" className="text-base">{aviso}</p> : (
            <>
              <Rachado
                racha={racha} dados={dados} onRacha={r => guardar(racha.id, r)}
                titulo={
                  <p role="status" className="text-base font-semibold [overflow-wrap:anywhere]">
                    {faltam(racha).length
                      ? `Já dá para cobrar ${comArtigo(racha.titulo)}: falta${faltam(racha).length > 1 ? 'm' : ''} ${amigos(faltam(racha).length)}, ${reais(aReceber(racha))}.`
                      : `Ninguém mais deve ${comArtigo(racha.titulo)}.`}
                  </p>
                }
              />
              {faltam(racha).length > 0 && <Adiar racha={racha} dados={dados} onAdiado={(r, t) => guardar(racha.id, r, t)} />}
            </>
          )}
        </section>
      ))}
    </>
  )
}

function Adiar({ racha, dados, onAdiado }: { racha: Racha; dados: DadosCasca; onAdiado: (r: Racha, aviso: string) => void }) {
  const [erro, setErro] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)
  async function lembrar(dias: 3 | 7 | null) {
    setOcupado(true)
    const r = await pedir({ acao: 'lembrar', usuario: dados.eu.id, racha_id: racha.id, dias })
    setOcupado(false)
    if ('erro' in r) return setErro(r.erro)
    onAdiado(r.ok ?? racha, dias ? `Certo. Lembro de novo em ${dias} dias.` : 'Certo. Não lembro mais. Pergunte “quem me deve?” quando quiser ver.')
  }
  return (
    <div className="border-t pt-1" style={BORDA}>
      <div className="flex flex-wrap gap-x-4">
        <Texto desligado={ocupado} onClick={() => void lembrar(3)}>Lembrar em 3 dias</Texto>
        <Texto desligado={ocupado} onClick={() => void lembrar(7)}>Em 1 semana</Texto>
        <Texto desligado={ocupado} onClick={() => void lembrar(null)}>Não lembrar</Texto>
      </div>
      {erro && <Erro>{erro}</Erro>}
    </div>
  )
}

/* ── Nas respostas ──────────────────────────────────────────── */

/** "Quem me deve?" */
export function QuemDeve({ rachas, dados, onRacha }: { rachas: Racha[]; dados: DadosCasca; onRacha: (id: string, r: Racha | null) => void }) {
  if (rachas.length === 0) return <p className="text-base">Nenhum amigo te deve por compra rachada.</p>
  const total = rachas.reduce((s, r) => s + aReceber(r), 0)
  return (
    <section aria-label="Quem me deve" className={`${CARTAO} flex flex-col gap-3.5`} style={CORES}>
      <p className="text-[15px]" style={{ color: 'var(--muted)' }}>A receber de amigos</p>
      <p className="text-[40px] font-semibold leading-none tracking-tight" style={{ fontFamily: 'var(--font-fraunces), Georgia, serif' }}>{reais(total)}</p>
      {rachas.map(r => <Rachado key={r.id} racha={r} dados={dados} onRacha={novo => onRacha(r.id, novo)} />)}
    </section>
  )
}

/** Em "últimos gastos": rachar, ou ver o racha que já existe */
export function RacharRecente({ gasto, texto, id, rachaId, dados, onRacha, onFechar }: {
  gasto: GastoParaRachar
  texto: string
  id: string
  rachaId: string | null
  dados: DadosCasca
  onRacha: (r: Racha | null) => void
  onFechar: () => void
}) {
  const [racha, setRacha] = useState<Racha | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const usuario = dados.eu.id

  useEffect(() => {
    if (!rachaId) return
    let vivo = true
    void pedir<Racha>({ acao: 'ver', usuario, racha_id: rachaId }).then(r => {
      if (!vivo) return
      if ('erro' in r) setErro(r.erro)
      else setRacha(r.ok)
    })
    return () => { vivo = false }
  }, [rachaId, usuario])

  const mudou = (r: Racha | null) => { setRacha(r); onRacha(r); if (!r) onFechar() }
  if (racha) return <div className="pb-2"><Rachado racha={racha} dados={dados} onRacha={mudou} /><Texto onClick={onFechar}>Fechar</Texto></div>
  if (rachaId) return erro ? <Erro>{erro}</Erro> : <p className="text-sm" style={{ color: 'var(--muted)' }}>Abrindo…</p>
  return (
    <div className="pb-2">
      <Conta
        gasto={gasto} texto={texto} dados={dados} botao="Rachar" ocupado={ocupado} erro={erro}
        onPronto={async plano => {
          setOcupado(true)
          const r = await pedir<Racha>({ acao: 'rachar', usuario, gasto_id: id, escopo: gasto.escopo, plano })
          setOcupado(false)
          if ('erro' in r) return setErro(r.erro)
          mudou(r.ok)
        }}
      ><Texto desligado={ocupado} onClick={onFechar}>Não rachar</Texto></Conta>
    </div>
  )
}
