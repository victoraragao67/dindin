'use client'

import { useCallback, useEffect, useRef, useState, type ComponentType } from 'react'
import type { RespostaPrecos } from '@/app/api/precos/route'
import { enviarArquivo, reduzirFoto, type EnvioLocal } from '@/lib/arquivo-local'
import type { Escopo } from '@/lib/captura/escopo'
import type { NotaAntiga } from '@/lib/captura/receber'
import { somarDias } from '@/lib/captura/texto'
import type { DadosCasca } from '@/lib/casca'
import { reais } from '@/lib/contas/agrupar'
import { todayBRTStr } from '@/lib/date'
import { chamar } from '@/lib/fila-local'
import { textoQuantidade, type Correcao } from '@/lib/notinha'
import { concluir, porUnidade } from '@/lib/precos/frases'
import type { LojasParecidas, MaisBarato } from '@/lib/precos/lojas'
import { precoMedio, type LinhaPreco, type Mudanca } from '@/lib/precos/variacao'
import { IconeCadeado, IconeCerto, IconeVoltar } from './icones'
import { CARTAO, Claro, CORES, Erro, Escuro, SERIFA, Texto } from './pecas'

/* Tudo dos preços, num arquivo só carregado sob demanda (lib/agentes/registro.ts). */

type Pedir = <T>(corpo: Record<string, unknown>) => Promise<{ ok: T } | { erro: string }>

const SEM_REDE = 'Não consegui agora. Confira a internet e tente de novo.'

const pedirComo = (usuario: string, escopo: Escopo): Pedir => async <T,>(corpo: Record<string, unknown>) => {
  const r = await chamar<T>('/api/precos', { usuario, escopo, ...corpo })
  if ('ok' in r) return r
  if (r.falha === 'sessao') window.location.replace('/login')
  if (r.falha === 'outra-conta') window.location.reload()
  return { erro: r.falha === 'recusado' ? r.erro : SEM_REDE }
}

/** "12/12"; de outro ano, "12/12/25" */
export const dia = (d: string) => {
  const [a, m, x] = d.split('-')
  return a === todayBRTStr().slice(0, 4) ? `${x}/${m}` : `${x}/${m}/${a.slice(2)}`
}

const listar = (nomes: string[]) => new Intl.ListFormat('pt-BR').format(nomes)
const Mudo = ({ children }: { children: React.ReactNode }) => <p className="text-sm" style={{ color: 'var(--muted)' }}>{children}</p>

export function Pct({ pct }: { pct: number }) {
  if (pct === 0) return <span className="shrink-0 text-base">Igual</span>
  return (
    <span className="shrink-0 text-base font-bold" style={{ color: pct > 0 ? 'var(--erro)' : 'var(--ok)' }}>
      <span className="sr-only">{pct > 0 ? 'subiu' : 'caiu'} </span>
      <span aria-hidden="true">{pct > 0 ? '+' : '−'} </span>{Math.abs(pct)}%
    </span>
  )
}

/** Já vistos nesta abertura: trocar de aba e voltar não começa do zero */
const vistos = new Map<string, RespostaPrecos>()

export function Precos({ dados }: { dados: DadosCasca }) {
  const usuario = dados.eu.id
  const [escopo, setEscopo] = useState<Escopo>('casal')
  const id = `${usuario}|${escopo}`
  const [, setVez] = useState(0)
  const [erro, setErro] = useState<string | null>(null)
  const r = vistos.get(id)
  const pedir = pedirComo(usuario, escopo)

  const buscar = useCallback(async (de: Escopo) => {
    setErro(null)
    const novo = await pedirComo(usuario, de)<RespostaPrecos>({ acao: 'ver' })
    if ('erro' in novo) setErro(novo.erro)
    else vistos.set(`${usuario}|${de}`, novo.ok)
    setVez(v => v + 1)
  }, [usuario])
  useEffect(() => { void buscar(escopo) }, [buscar, escopo])

  const hoje = todayBRTStr()
  const resumo = r?.resumo
  const fim = resumo && concluir(resumo, hoje)
  return (
    <main className="relative flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto px-5 pb-4 pt-1" aria-busy={!r && !erro}>
      {(r?.temPessoal || escopo === 'pessoal') && (
        <div role="group" aria-label="De quem são os preços" className="flex shrink-0 gap-1.5">
          <Espaco ativo={escopo === 'casal'} onClick={() => setEscopo('casal')}>Do casal</Espaco>
          <Espaco ativo={escopo === 'pessoal'} onClick={() => setEscopo('pessoal')}><IconeCadeado />Só meus</Espaco>
        </div>
      )}
      {erro && <div><Erro>{erro}</Erro><Texto onClick={() => void buscar(escopo)}>Tentar de novo</Texto></div>}
      {!r && !erro && <p className="text-base motion-safe:animate-pulse" style={{ color: 'var(--muted)' }}>Comparando os preços…</p>}
      {r && !resumo && <p className="text-base">Os preços ainda não estão disponíveis. Tente mais tarde.</p>}

      {resumo && fim && (
        <>
          <div className="shrink-0 space-y-1.5">
            <h2 className="text-[27px] font-semibold leading-tight tracking-tight [overflow-wrap:anywhere]" style={SERIFA}>{fim.titulo}</h2>
            <Mudo>{fim.base}</Mudo>
          </div>

          {resumo.mudancas.length > 0 && (
            <section aria-label="O que mais mudou" className={CARTAO} style={CORES}>
              <h3 className="pb-2 text-base font-semibold">O que mais mudou</h3>
              <ul>{resumo.mudancas.map(m => <Item key={`${escopo}|${m.chave}|${m.unidade}`} m={m} pedir={pedir} />)}</ul>
            </section>
          )}

          {resumo.lojas && <Barato l={resumo.lojas} />}
          <Parecidas key={escopo} lojas={resumo.parecidas} pedir={pedir} onUniu={() => void buscar(escopo)} />

          {resumo.conferir.length > 0 && (
            <Mudo>
              Deixei de fora {listar(resumo.conferir)}: o preço mudou mais de 3 vezes, e pode ser erro de leitura. Confira na notinha de papel.
            </Mudo>
          )}

          <LerAntiga dados={dados} escopo={escopo} vazio={resumo.notinhas === 0} onGuardou={onde => { vistos.delete(`${usuario}|${onde}`); setEscopo(onde); void buscar(onde) }} />
        </>
      )}
    </main>
  )
}

function Espaco({ ativo, onClick, children }: { ativo: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={ativo}
      onClick={onClick}
      className="flex min-h-[44px] items-center gap-1.5 rounded-full border px-[18px] text-[15px] font-semibold transition-opacity active:opacity-70"
      style={ativo ? { background: 'var(--ink)', borderColor: 'var(--ink)', color: 'var(--card)' } : CORES}
    >{children}</button>
  )
}

/* ── Um item e a linha do tempo dele ────────────────────────── */

function Item({ m, pedir }: { m: Mudanca; pedir: Pedir }) {
  const [aberto, setAberto] = useState(false)
  const [linhas, setLinhas] = useState<LinhaPreco[] | null>(null)
  const [erro, setErro] = useState<string | null>(null)

  async function abrir() {
    setAberto(!aberto)
    if (aberto || linhas) return
    setErro(null)
    const r = await pedir<LinhaPreco[]>({ acao: 'historico', chave: m.chave, unidade: m.unidade })
    if ('erro' in r) setErro(r.erro)
    else setLinhas(r.ok)
  }

  return (
    <li className="border-t" style={{ borderColor: 'var(--border)' }}>
      <button
        type="button"
        aria-expanded={aberto}
        onClick={() => void abrir()}
        className="flex min-h-[56px] w-full items-baseline justify-between gap-3 py-2.5 text-left transition-opacity active:opacity-70"
      >
        <span className="min-w-0 text-base [overflow-wrap:anywhere]">
          {m.nome}
          <span className="block text-sm" style={{ color: 'var(--muted)' }}>
            {reais(m.agora)}{porUnidade(m.unidade)} em {dia(m.diaAgora)}, {reais(m.antes)} em {dia(m.diaAntes)}
          </span>
        </span>
        <Pct pct={m.pct} />
      </button>
      {aberto && (erro ? <Erro>{erro}</Erro> : linhas
        ? <LinhaDoTempo linhas={linhas} />
        : <p className="pb-3 text-sm motion-safe:animate-pulse" style={{ color: 'var(--muted)' }}>Buscando…</p>)}
    </li>
  )
}

const LARGURA = 300
const ALTURA = 92
const MARGEM = 10
const MAX_PONTOS = 12

/** Uma série só, na cor da aba, com um ponto por dia. A lista embaixo traz cada compra. */
function LinhaDoTempo({ linhas }: { linhas: LinhaPreco[] }) {
  const dias = Array.from(new Set(linhas.map(l => l.dia))).sort().slice(-MAX_PONTOS)
  const compras = linhas.filter(l => l.dia >= dias[0]).sort((a, b) => b.dia.localeCompare(a.dia))
  const t = dias.map(d => Date.parse(d))
  const v = dias.map(d => precoMedio(compras.filter(c => c.dia === d)))
  const [t0, t1, v0, v1] = [Math.min(...t), Math.max(...t), Math.min(...v), Math.max(...v)]
  const escala = (n: number, a: number, b: number, tamanho: number) => (b === a ? tamanho / 2 : MARGEM + ((n - a) / (b - a)) * (tamanho - 2 * MARGEM))
  const xy = dias.map((_, k) => [escala(t[k], t0, t1, LARGURA), ALTURA - escala(v[k], v0, v1, ALTURA)])
  return (
    <div className="space-y-2 pb-3">
      {/* A lista logo abaixo diz o mesmo para quem usa leitor de tela */}
      <svg aria-hidden="true" viewBox={`0 0 ${LARGURA} ${ALTURA}`} className="w-full" style={{ color: 'var(--precos)' }}>
        <line x1={MARGEM} x2={LARGURA - MARGEM} y1={ALTURA - 1} y2={ALTURA - 1} stroke="var(--border)" />
        <polyline points={xy.map(p => p.join()).join(' ')} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
        {xy.map(([x, y], k) => <circle key={k} cx={x} cy={y} r="4.5" fill="currentColor" stroke="var(--card)" strokeWidth="2" />)}
      </svg>
      <ol aria-label="Preço em cada compra" className="text-sm">
        {compras.map(p => (
          <li key={`${p.dia}|${p.loja}`} className="flex justify-between gap-3 py-1">
            <span className="min-w-0 [overflow-wrap:anywhere]" style={{ color: 'var(--muted)' }}>{dia(p.dia)} · {p.loja}</span>
            <span className="shrink-0 font-semibold">{reais(p.preco_centavos)}</span>
          </li>
        ))}
      </ol>
    </div>
  )
}

/* ── Lojas ──────────────────────────────────────────────────── */

function Barato({ l }: { l: MaisBarato }) {
  return (
    <section aria-label="Onde sai mais barato" className={`${CARTAO} space-y-2`} style={CORES}>
      <h3 className="text-base font-semibold [overflow-wrap:anywhere]">{l.loja} sai {reais(l.economia)} mais barato que {l.outra}</h3>
      <Mudo>
        {l.itens.length > 4 ? `Comparei ${l.itens.length} itens` : `Comparei ${listar(l.itens)}`}, uma unidade ou um quilo de cada. Preços das suas notinhas dos últimos 60 dias.
      </Mudo>
    </section>
  )
}

const CHAVE_DIFERENTES = 'dindin-lojas-diferentes'
const lerDiferentes = (): string[] => { try { return JSON.parse(localStorage.getItem(CHAVE_DIFERENTES) ?? '[]') } catch { return [] } }

/** Nunca une sozinho: uma pergunta de cada vez, e o "não" fica guardado neste aparelho. */
function Parecidas({ lojas, pedir, onUniu }: { lojas: LojasParecidas[]; pedir: Pedir; onUniu: () => void }) {
  const [diferentes, setDiferentes] = useState(lerDiferentes)
  const [erro, setErro] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const par = lojas.find(l => !diferentes.includes(`${l.curta}|${l.longa}`))
  if (!par) return null
  return (
    <section aria-label="Lojas parecidas" className={`${CARTAO} space-y-3`} style={CORES}>
      <p className="text-base font-semibold [overflow-wrap:anywhere]">“{par.curta}” e “{par.longa}” são a mesma loja?</p>
      <Mudo>Se for, as notinhas das duas passam a usar o nome “{par.curta}”.</Mudo>
      {erro && <Erro>{erro}</Erro>}
      <div className="flex flex-wrap gap-2">
        <Claro
          desligado={ocupado}
          onClick={async () => {
            setOcupado(true)
            const r = await pedir({ acao: 'unir', de: par.longa, para: par.curta })
            setOcupado(false)
            if ('erro' in r) setErro(r.erro)
            else onUniu()
          }}
        >{ocupado ? 'Juntando…' : 'É a mesma'}</Claro>
        <Claro
          desligado={ocupado}
          onClick={() => {
            const todas = [...diferentes, `${par.curta}|${par.longa}`]
            try { localStorage.setItem(CHAVE_DIFERENTES, JSON.stringify(todas)) } catch {}
            setDiferentes(todas)
          }}
        >São diferentes</Claro>
      </div>
    </section>
  )
}

/* ── Notinha antiga ─────────────────────────────────────────── */

type Fase = 'fechada' | 'explicar' | 'lendo'

function LerAntiga({ dados, escopo, vazio, onGuardou }: {
  dados: DadosCasca; escopo: Escopo; vazio: boolean; onGuardou: (onde: Escopo) => void
}) {
  const [fase, setFase] = useState<Fase>('fechada')
  const [onde, setOnde] = useState<Escopo>(escopo)
  const [nota, setNota] = useState<NotaAntiga | null>(null)
  const [falhou, setFalhou] = useState<{ erro: string; envio: EnvioLocal | null } | null>(null)
  const [feito, setFeito] = useState<string | null>(null)
  const foto = useRef<HTMLInputElement>(null)
  const caixa = useRef<HTMLDivElement>(null)
  useEffect(() => { if (fase !== 'fechada') caixa.current?.scrollIntoView({ block: 'end' }) }, [fase, falhou])

  async function ler(envio: EnvioLocal) {
    setFalhou(null)
    setFase('lendo')
    const r = await enviarArquivo<NotaAntiga>(envio, dados.eu.id)
    setFase('explicar')
    if ('ok' in r) return setNota(r.ok)
    if (r.falha === 'sessao') return window.location.replace('/login')
    if (r.falha === 'outra-conta') return window.location.reload()
    // Reenviar com o mesmo id: se já foi lida, a leitura volta sem gastar outra
    if (r.falha === 'recusado') return setFalhou({ erro: r.erro, envio: r.tentar ? envio : null })
    setFalhou({ erro: 'Sem internet para ler agora.', envio })
  }

  async function escolheu(arquivo: File) {
    setFeito(null)
    try {
      await ler({
        id: crypto.randomUUID(), tipo: 'foto', arquivo: await reduzirFoto(arquivo), segundos: 0, data: todayBRTStr(), escopo: onde,
        agente: 'precos', compra: false, respondendo: null, antiga: true, enviando: true, erro: null, tentar: true,
      })
    } catch (err) {
      console.error('[precos] foto:', err)
      setFalhou({ erro: 'Não consegui abrir esta foto. Tire outra.', envio: null })
    }
  }

  return (
    <div ref={caixa} className="shrink-0 space-y-3">
      {feito && <p role="status" className="flex items-start gap-2 text-base font-semibold" style={{ color: 'var(--ok)' }}><span className="shrink-0"><IconeCerto /></span>{feito}</p>}
      {fase === 'fechada' && (vazio
        ? <Escuro onClick={() => { setOnde(escopo); setFase('explicar') }}>Ler notinha antiga</Escuro>
        : <Claro onClick={() => { setOnde(escopo); setFase('explicar') }}>Ler notinha antiga</Claro>)}
      {fase === 'lendo' && <p role="status" className="text-base motion-safe:animate-pulse" style={{ color: 'var(--muted)' }}>Lendo a notinha… Pode levar até um minuto.</p>}
      {fase === 'explicar' && (
        <section aria-label="Ler notinha antiga" className={`${CARTAO} space-y-3`} style={CORES}>
          <p className="text-base">Leio os itens, a loja e a data, só para comparar preços. <strong>Não vira gasto</strong> e não mexe no saldo nem nas metas.</p>
          {dados.parceiro && (
            <div role="group" aria-label="De quem é a notinha" className="flex flex-wrap gap-1.5">
              <Espaco ativo={onde === 'casal'} onClick={() => setOnde('casal')}>Do casal</Espaco>
              <Espaco ativo={onde === 'pessoal'} onClick={() => setOnde('pessoal')}><IconeCadeado />Só minha</Espaco>
            </div>
          )}
          {falhou && <Erro>{falhou.erro}</Erro>}
          <input
            ref={foto}
            type="file"
            accept="image/*"
            hidden
            onChange={e => {
              const arquivo = e.target.files?.[0]
              e.target.value = ''
              if (arquivo) void escolheu(arquivo)
            }}
          />
          <div className="flex flex-wrap gap-2">
            {falhou?.envio && <Escuro onClick={() => void ler({ ...falhou.envio!, escopo: onde })}>Tentar de novo</Escuro>}
            <Escuro onClick={() => foto.current?.click()}>{falhou ? 'Outra foto' : 'Escolher foto'}</Escuro>
            <Claro onClick={() => { setFalhou(null); setFase('fechada') }}>Agora não</Claro>
          </div>
        </section>
      )}
      {nota && (
        <Conferir
          nota={nota}
          pedir={pedirComo(dados.eu.id, onde)}
          onFechar={() => setNota(null)}
          onGuardou={n => {
            setNota(null)
            setFase('fechada')
            setFeito(`Guardei ${n === 1 ? 'o preço de 1 item' : `os preços de ${n} itens`}. Não virou gasto.`)
            onGuardou(onde)
          }}
        />
      )}
    </div>
  )
}

type TelaCorrecoes = ComponentType<{ inicial: Correcao; onSalvar: (c: Correcao) => Promise<string | null> }>

/** A data diz quando cada preço valia: ninguém guarda sem olhar para ela. */
function Conferir({ nota, pedir, onFechar, onGuardou }: {
  nota: NotaAntiga; pedir: Pedir; onFechar: () => void; onGuardou: (itens: number) => void
}) {
  const caixa = useRef<HTMLDialogElement>(null)
  const [c, setC] = useState<Correcao>({ loja: nota.loja, valor_centavos: nota.valor_centavos, data_compra: nota.data ?? '', itens: nota.itens })
  const [Corrigir, setCorrigir] = useState<TelaCorrecoes | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)
  useEffect(() => {
    const d = caixa.current
    if (d && !d.open) d.showModal()
    return () => d?.close()
  }, [])
  const voltar = () => (Corrigir ? setCorrigir(null) : onFechar())
  const hoje = todayBRTStr()

  async function guardar() {
    if (ocupado) return
    if (!c.data_compra) return setErro('Escolha a data que está na notinha.')
    setOcupado(true)
    setErro(null)
    const r = await pedir({ acao: 'arquivar', id: nota.id, ...c })
    setOcupado(false)
    if ('erro' in r) setErro(r.erro)
    else onGuardou(c.itens.length)
  }

  return (
    <dialog
      ref={caixa}
      aria-labelledby="titulo-antiga"
      onCancel={e => { e.preventDefault(); voltar() }}
      className="m-0 h-[100dvh] max-h-none w-full max-w-none"
      style={{ background: 'var(--bg)', color: 'var(--ink)' }}
    >
      <div className="flex h-full flex-col" style={{ paddingTop: 'env(safe-area-inset-top)' }}>
        <header className="flex shrink-0 items-center gap-2 pb-2 pl-3 pr-5 pt-4">
          <button type="button" aria-label={Corrigir ? 'Voltar sem salvar' : 'Sair sem guardar'} onClick={voltar} className="grid h-11 w-11 place-items-center transition-opacity active:opacity-70"><IconeVoltar /></button>
          <h1 id="titulo-antiga" className="text-lg font-semibold">{Corrigir ? 'Corrigir notinha' : 'Notinha antiga'}</h1>
        </header>
        {Corrigir ? (
          <Corrigir inicial={{ ...c, data_compra: c.data_compra }} onSalvar={async novo => { setC(novo); setCorrigir(null); return null }} />
        ) : (
          <>
            <div className="shrink-0 space-y-3 px-6 pb-5 pt-2">
              <p className="text-[27px] font-semibold leading-tight tracking-tight [overflow-wrap:anywhere]" style={SERIFA}>{c.loja ?? 'Sem loja'}</p>
              <label className="block space-y-1.5 text-base">{nota.data ? 'A data está certa?' : 'Não consegui ler a data. Qual é?'}
                <input
                  type="date"
                  value={c.data_compra}
                  min={somarDias(hoje, -365)}
                  max={hoje}
                  onChange={e => { setC({ ...c, data_compra: e.target.value }); setErro(null) }}
                  className="block h-12 w-full min-w-0 rounded-xl border px-3 text-base"
                  style={CORES}
                />
              </label>
              <Mudo>Ela diz quando estes preços valiam. Não vira gasto.</Mudo>
            </div>
            <ul aria-label="Itens" className="min-h-0 flex-1 overflow-y-auto border-t px-6 pb-4" style={CORES}>
              {c.itens.map((i, k) => (
                <li key={k} className="flex justify-between gap-4 border-b py-2.5 text-base" style={{ borderColor: 'var(--border)' }}>
                  <span className="min-w-0 [overflow-wrap:anywhere]">{i.nome_padrao} <span className="text-sm" style={{ color: 'var(--muted)' }}>{textoQuantidade(i)}</span></span>
                  <span className="shrink-0">{reais(i.valor_centavos)}</span>
                </li>
              ))}
            </ul>
            <div className="shrink-0 space-y-2 border-t px-5 pt-3.5" style={{ ...CORES, paddingBottom: 'calc(1rem + env(safe-area-inset-bottom))' }}>
              {erro && <Erro>{erro}</Erro>}
              <div className="flex gap-2.5">
                <button
                  type="button"
                  disabled={ocupado}
                  onClick={() => void guardar()}
                  className="h-14 flex-1 rounded-2xl text-[17px] font-semibold text-white transition-opacity active:opacity-70 disabled:opacity-60"
                  style={{ background: 'var(--acao)' }}
                >{ocupado ? 'Guardando…' : 'Guardar preços'}</button>
                <button
                  type="button"
                  onClick={() => void import(/* webpackChunkName: "notinha" */ './notinha').then(m => setCorrigir(() => m.Correcoes)).catch(() => setErro(SEM_REDE))}
                  className="h-14 rounded-2xl border px-5 text-base font-medium transition-opacity active:opacity-70"
                  style={{ borderColor: 'var(--border)' }}
                >Corrigir</button>
              </div>
            </div>
          </>
        )}
      </div>
    </dialog>
  )
}
