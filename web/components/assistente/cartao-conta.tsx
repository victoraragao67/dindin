'use client'

import { useState, useSyncExternalStore } from 'react'
import type { DadosCasca } from '@/lib/casca'
import { bemDiferente, chaveConta, ordenar, quandoVence, reais, tituloPendentes, type ContaPendente } from '@/lib/contas/agrupar'
import {
  adiar, cancelarConferencia, confirmar, confirmarTodas, desfazer, lerRegistros, mudarModo, ouvirRegistros, recusarOferta, separar,
  type Quem, type Registro,
} from '@/lib/contas/estado'
import { centavosDe, paraCampo } from '@/lib/notinha'
import { formatCurrency } from '@/lib/money'
import { IconeCerto } from './icones'

export const ID_PENDENTES = 'contas-pendentes'
export const CARTAO = 'shrink-0 rounded-[22px] border p-[18px]'
export const CORES = { background: 'var(--card)', borderColor: 'var(--border)' }
const SERIFA = { fontFamily: 'var(--font-fraunces), Georgia, serif' }
const VALOR_MAX = 5_000_000

export const valorValido = (texto: string) => {
  const c = centavosDe(texto)
  return c && c <= VALOR_MAX ? c : null
}

type Props = { dados: DadosCasca; quem: Quem; titulo?: boolean }

/** O que venceu e espera resposta, e o que acabou de ser respondido. Igual na conversa e na aba. */
export function ContasPendentes({ dados, quem, titulo }: Props) {
  const mapa = useSyncExternalStore(ouvirRegistros, lerRegistros, lerRegistros)
  const { abertas, feitas } = separar(dados.contas ?? [], mapa, quem.hoje)
  if (!abertas.length && !feitas.length) return null
  const contas = ordenar(abertas)
  return (
    <section id={ID_PENDENTES} aria-label="Contas esperando resposta" className="flex shrink-0 scroll-mt-2 flex-col gap-3.5">
      {contas.length > 0 && (
        <h2 className={titulo ? 'text-[27px] font-semibold leading-tight tracking-tight' : 'text-base font-semibold'} style={titulo ? SERIFA : undefined}>
          {tituloPendentes(contas, quem.hoje)}
        </h2>
      )}
      {contas.length === 1 && <Uma key={chaveConta(contas[0])} conta={contas[0]} registro={mapa.get(chaveConta(contas[0]))} dados={dados} quem={quem} />}
      {contas.length > 1 && <Varias contas={contas} mapa={mapa} dados={dados} quem={quem} />}
      {feitas.length > 0 && (
        <ul className={`${CARTAO} space-y-3`} style={CORES}>
          {feitas.map(r => <Feita key={chaveConta(r.conta)} registro={r} quem={quem} />)}
        </ul>
      )}
    </section>
  )
}

function quemPaga(c: ContaPendente, dados: DadosCasca): string {
  const pessoas = [dados.eu, dados.parceiro]
  const pagador = pessoas.find(p => p?.id === c.pagador_id)
  const outro = pessoas.find(p => p && p.id !== c.pagador_id)
  const pct = Number(c.split_pagador_pct)
  const divisao = c.divisao === '50_50' ? '50/50'
    : c.divisao === 'so_pagador' ? `só ${pagador?.apelido ?? 'de quem paga'}`
    : c.divisao === 'so_outro' ? `só ${outro?.apelido ?? 'da outra pessoa'}`
    : `${pct}/${100 - pct}`
  return `${pagador ? `${pagador.apelido} paga, ` : ''}${divisao}`
}

function Uma({ conta, registro, dados, quem }: { conta: ContaPendente; registro?: Registro; dados: DadosCasca; quem: Quem }) {
  const [editando, setEditando] = useState(false)
  const [texto, setTexto] = useState(paraCampo(conta.valor_sugerido_centavos))
  const [invalido, setInvalido] = useState(false)
  const s = registro?.dia === quem.hoje ? registro.situacao : undefined
  const ocupado = s?.fase === 'enviando'
  const valor = s?.fase === 'confere' ? s.valor : conta.valor_sugerido_centavos

  return (
    <div className={`${CARTAO} flex flex-col gap-3.5`} style={CORES}>
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-3">
          <p className="shrink-0 text-4xl font-semibold leading-none tracking-tight" style={SERIFA}>{formatCurrency(valor)}</p>
          <span className="min-w-0 text-right text-sm" style={{ color: 'var(--muted)' }}>{quandoVence(conta.vencimento, quem.hoje)}</span>
        </div>
        <p className="text-base font-semibold [overflow-wrap:anywhere]">{conta.descricao}</p>
      </div>
      <p className="text-sm" style={{ color: 'var(--muted)' }}>{quemPaga(conta, dados)}.</p>

      {s?.fase === 'erro' && <Erro>{s.erro}</Erro>}
      {s?.fase === 'confere' ? (
        <>
          <p role="alert" className="text-base">Veio bem diferente do valor de costume ({reais(conta.valor_sugerido_centavos)}). Confere?</p>
          <div className="flex flex-wrap gap-2">
            <Escuro onClick={() => void confirmar(quem, conta, s.valor, true)}>Confere, registrar</Escuro>
            <Claro onClick={() => { setTexto(paraCampo(s.valor)); setEditando(true); cancelarConferencia(quem, conta) }}>Corrigir</Claro>
          </div>
        </>
      ) : editando ? (
        <form
          className="space-y-2"
          onSubmit={e => {
            e.preventDefault()
            const v = valorValido(texto)
            if (!v) return setInvalido(true)
            setEditando(false)
            void confirmar(quem, conta, v)
          }}
        >
          <label className="block text-base">Quanto veio? (R$)
            <span className="mt-1 flex gap-2">
              <CampoValor autoFocus valor={texto} onMudar={t => { setTexto(t); setInvalido(false) }} className="flex-1" />
              <Escuro submeter>Registrar</Escuro>
            </span>
          </label>
          {invalido && <Erro>Escreva só o valor, como 92,50.</Erro>}
          <Texto onClick={() => setEditando(false)}>Voltar</Texto>
        </form>
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            <Escuro desligado={ocupado} onClick={() => void confirmar(quem, conta, null)}>{ocupado ? 'Enviando…' : 'Pode registrar'}</Escuro>
            <Claro desligado={ocupado} onClick={() => { setTexto(paraCampo(conta.valor_sugerido_centavos)); setEditando(true) }}>Veio outro valor</Claro>
          </div>
          <div className="flex gap-5">
            <Texto desligado={ocupado} onClick={() => void adiar(quem, conta, 'amanha')}>Pergunte amanhã</Texto>
            <Texto desligado={ocupado} onClick={() => void adiar(quem, conta, 'nunca')}>Não teve este mês</Texto>
          </div>
        </>
      )}
    </div>
  )
}

function Varias({ contas, mapa, dados, quem }: {
  contas: ContaPendente[]; mapa: ReadonlyMap<string, Registro>; dados: DadosCasca; quem: Quem
}) {
  const [textos, setTextos] = useState<Record<string, string>>({})
  const [aberta, setAberta] = useState<string | null>(null)
  const [conferindo, setConferindo] = useState(false)
  const [ocupado, setOcupado] = useState(false)

  const linhas = contas.map(conta => {
    const chave = chaveConta(conta)
    const r = mapa.get(chave)
    const s = r?.dia === quem.hoje ? r.situacao : undefined
    // "a água veio 300", escrito, também fica à espera de conferência
    const sugerido = s?.fase === 'confere' ? s.valor : conta.valor_sugerido_centavos
    const texto = textos[chave] ?? paraCampo(sugerido)
    const valor = valorValido(texto)
    return { conta, chave, s, texto, valor, diferente: valor !== null && bemDiferente(valor, conta.valor_sugerido_centavos) }
  })
  const algumDiferente = linhas.some(l => l.diferente)
  const invalida = linhas.some(l => l.valor === null)
  const total = linhas.reduce((t, l) => t + (l.valor ?? 0), 0)

  return (
    <form
      className={`${CARTAO} flex flex-col gap-3`}
      style={CORES}
      onSubmit={async e => {
        e.preventDefault()
        if (invalida || ocupado) return
        if (algumDiferente && !conferindo) return setConferindo(true)
        setOcupado(true)
        await confirmarTodas(quem, linhas.map(l => ({ conta: l.conta, valor: l.valor! })))
        setOcupado(false)
        setConferindo(false)
      }}
    >
      <ul className="divide-y divide-[var(--border)]">
        {linhas.map(({ conta, chave, s, texto, valor, diferente }) => (
          <li key={chave} className="space-y-1.5 py-2.5 first:pt-0">
            <div className="flex items-center gap-3">
              <button
                type="button"
                aria-expanded={aberta === chave}
                onClick={() => setAberta(aberta === chave ? null : chave)}
                className="min-h-[48px] min-w-0 flex-1 text-left transition-opacity active:opacity-70"
              >
                <span className="block text-base font-semibold [overflow-wrap:anywhere]">{conta.descricao}</span>
                <span className="block text-sm" style={{ color: 'var(--muted)' }}>{quandoVence(conta.vencimento, quem.hoje)} · {quemPaga(conta, dados)}</span>
              </button>
              <CampoValor
                rotulo={`Valor de ${conta.descricao}, em reais`}
                valor={texto}
                className="w-24 text-right"
                onMudar={t => { setTextos(x => ({ ...x, [chave]: t })); setConferindo(false) }}
              />
            </div>
            {aberta === chave && (
              <div className="flex flex-wrap gap-x-5">
                <Texto desligado={ocupado || valor === null} onClick={() => void confirmar(quem, conta, valor)}>Registrar só esta</Texto>
                <Texto desligado={ocupado} onClick={() => void adiar(quem, conta, 'amanha')}>Pergunte amanhã</Texto>
                <Texto desligado={ocupado} onClick={() => void adiar(quem, conta, 'nunca')}>Não teve este mês</Texto>
              </div>
            )}
            {valor === null && <Erro>Escreva só o valor, como 92,50.</Erro>}
            {s?.fase === 'erro' && <Erro>{s.erro}</Erro>}
            {diferente && (conferindo || s?.fase === 'confere') && (
              <p role="alert" className="text-sm">Bem diferente do valor de costume ({reais(conta.valor_sugerido_centavos)}). Confere?</p>
            )}
            {s?.fase === 'confere' && valor !== null && (
              <Texto desligado={ocupado} onClick={() => void confirmar(quem, conta, valor, true)}>Confere, registrar só esta</Texto>
            )}
          </li>
        ))}
      </ul>
      <Escuro submeter desligado={invalida || ocupado}>
        {ocupado ? 'Registrando…' : `${conferindo ? 'Confere, registrar' : 'Registrar'} as ${contas.length} · ${reais(total)}`}
      </Escuro>
    </form>
  )
}

function Feita({ registro, quem }: { registro: Registro; quem: Quem }) {
  const { conta, situacao: s } = registro
  const [erro, setErro] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const [sozinho, setSozinho] = useState(false)
  const texto = s.fase === 'registrada' ? `Registrado: ${conta.descricao}, ${reais(s.valor)}`
    : s.fase === 'ja-registrada' ? `${conta.descricao} já estava registrada${s.valor ? `, ${reais(s.valor)}` : ''}`
    : s.fase === 'adiada' ? `${conta.descricao}: pergunto amanhã`
    : `${conta.descricao}: não teve este mês`

  return (
    <li className="space-y-1.5">
      <div className="flex min-h-[44px] items-center justify-between gap-3">
        <p role="status" className="flex min-w-0 items-center gap-2 text-[15px] font-semibold [overflow-wrap:anywhere]" style={{ color: s.fase === 'registrada' ? 'var(--ok)' : 'var(--muted)' }}>
          {s.fase === 'registrada' && <span className="shrink-0"><IconeCerto /></span>}{texto}
        </p>
        {s.fase !== 'ja-registrada' && (
          <Texto
            desligado={ocupado}
            onClick={() => {
              setOcupado(true)
              void desfazer(quem, registro).then(e => { setErro(e); setOcupado(false) })
            }}
          >Desfazer</Texto>
        )}
      </div>
      {erro && <Erro>{erro}</Erro>}
      {sozinho ? <p role="status" className="text-sm" style={{ color: 'var(--muted)' }}>Combinado. A partir do mês que vem, registro sozinho.</p>
        : s.fase === 'registrada' && s.oferecer && (
          <div className="space-y-2">
            <p className="text-base">{conta.descricao} vem sempre igual. Quer que eu registre sozinho?</p>
            <div className="flex flex-wrap gap-2">
              <Claro
                desligado={ocupado}
                onClick={() => {
                  setOcupado(true)
                  void mudarModo(quem.usuario, conta.template_id, 'automatico').then(r => {
                    setOcupado(false)
                    if ('erro' in r) return setErro(r.erro)
                    setErro(null)
                    setSozinho(true)
                    quem.mudou()
                  })
                }}
              >Registre sozinho</Claro>
              <Claro onClick={() => recusarOferta(quem, registro)}>Continue perguntando</Claro>
            </div>
          </div>
        )}
    </li>
  )
}

/* ── Peças ──────────────────────────────────────────────────── */

export function CampoValor({ valor, onMudar, rotulo, className = '', autoFocus }: {
  valor: string; onMudar: (t: string) => void; rotulo?: string; className?: string; autoFocus?: boolean
}) {
  return (
    <input
      autoFocus={autoFocus}
      aria-label={rotulo}
      inputMode="decimal"
      value={valor}
      onFocus={e => e.target.select()}
      onChange={e => onMudar(e.target.value)}
      className={`h-12 min-w-0 rounded-xl border bg-transparent px-3 text-base ${className}`}
      style={{ borderColor: 'var(--border)' }}
    />
  )
}

type Botao = { children: React.ReactNode; onClick?: () => void; desligado?: boolean; submeter?: boolean }
const PILULA = 'min-h-[46px] rounded-full px-4 text-[15px] font-semibold transition-opacity active:opacity-70 disabled:opacity-60'

export const Escuro = ({ children, onClick, desligado, submeter }: Botao) => (
  <button type={submeter ? 'submit' : 'button'} onClick={onClick} disabled={desligado} className={PILULA} style={{ background: 'var(--ink)', color: 'var(--card)' }}>{children}</button>
)
export const Claro = ({ children, onClick, desligado }: Botao) => (
  <button type="button" onClick={onClick} disabled={desligado} className={`${PILULA} border`} style={CORES}>{children}</button>
)
export const Texto = ({ children, onClick, desligado }: Botao) => (
  <button type="button" onClick={onClick} disabled={desligado} className="min-h-[44px] shrink-0 text-[15px] underline transition-opacity active:opacity-70 disabled:opacity-60">{children}</button>
)
export const Erro = ({ children }: { children: React.ReactNode }) => (
  <p role="alert" className="text-sm" style={{ color: 'var(--erro)' }}>{children}</p>
)
