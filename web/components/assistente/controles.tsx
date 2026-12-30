'use client'

import { useState } from 'react'
import type { Campo } from '@/lib/cartao'
import { provaveis } from '@/lib/captura/resposta'
import { somarDias } from '@/lib/captura/texto'
import type { DadosCasca } from '@/lib/casca'
import { todayBRTStr } from '@/lib/date'
import type { Ajuste } from '@/lib/fila-local'
import { paraCampo } from '@/lib/notinha'
import { CampoValor, Erro, Escuro, Texto, valorValido } from './pecas'

/* Um controle por campo, sob demanda: só aparece o que falta ou o que foi tocado. */

const NA_FRENTE = 5
const BORDA = { borderColor: 'var(--border)' }

export function Opcao({ marcada, onClick, children }: { marcada?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button" aria-pressed={marcada} onClick={onClick}
      className="min-h-[44px] rounded-full border px-3.5 text-[15px] font-semibold transition-opacity active:opacity-70"
      style={marcada ? { background: 'var(--ink)', borderColor: 'var(--ink)', color: 'var(--card)' } : { background: 'var(--bg)', ...BORDA }}
    >{children}</button>
  )
}

/** Campo de texto com "OK". `ler` devolve null quando não serve. */
export function Escrever<T>({ rotulo, inicial, focar, tipo = 'texto', ler, recusa, min, max, onPronto }: {
  rotulo: string
  inicial: string
  focar: boolean
  tipo?: 'valor' | 'data' | 'numero' | 'texto'
  ler: (texto: string) => T | null
  recusa: string
  min?: string
  max?: string
  onPronto: (v: T) => void
}) {
  const [texto, setTexto] = useState(inicial)
  const [erro, setErro] = useState(false)
  const mudar = (t: string) => { setTexto(t); setErro(false) }
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={e => {
        e.preventDefault()
        const v = ler(texto)
        if (v === null) setErro(true)
        else onPronto(v)
      }}
    >
      <div className="flex gap-2">
        {tipo === 'valor' ? <CampoValor valor={texto} onMudar={mudar} rotulo={rotulo} autoFocus={focar} className="flex-1" /> : (
          <input
            autoFocus={focar} aria-label={rotulo} value={texto} min={min} max={max}
            type={tipo === 'data' ? 'date' : 'text'} inputMode={tipo === 'numero' ? 'numeric' : undefined} maxLength={tipo === 'numero' ? 2 : 80}
            onChange={e => mudar(e.target.value)}
            className="h-12 min-w-0 flex-1 rounded-xl border bg-transparent px-3 text-base" style={BORDA}
          />
        )}
        <Escuro submeter>OK</Escuro>
      </div>
      {erro && <Erro>{recusa}</Erro>}
    </form>
  )
}

const PERGUNTA: Record<Campo, string> = {
  valor: 'Quanto foi?', categoria: 'Qual é a categoria?', pagador: 'Quem pagou?', data: 'Quando foi?',
}

/** Caixa do controle: recebe o foco quando a pergunta anterior é respondida. */
export function Pergunta({ nome, onFechar, children }: { nome: string; onFechar?: () => void; children: React.ReactNode }) {
  return (
    <div
      role="group" aria-label={nome} tabIndex={-1} data-foco
      className="flex flex-col gap-2 outline-none"
      onKeyDown={e => { if (e.key === 'Escape' && onFechar) { e.preventDefault(); e.stopPropagation(); onFechar() } }}
    >
      <div className="flex items-center justify-between gap-3">
        <p role="status" className="text-[15px]" style={{ color: 'var(--muted)' }}>{nome}</p>
        {onFechar && <Texto onClick={onFechar}>Fechar</Texto>}
      </div>
      {children}
    </div>
  )
}

export function Categorias({ dados, atual, onEscolher }: { dados: DadosCasca; atual: number | null; onEscolher: (id: number) => void }) {
  const [todas, setTodas] = useState(false)
  const lista = provaveis(dados.categorias, dados.usadas)
  // Uma a mais que "Ver todas" ocuparia o mesmo lugar do botão
  const corta = !todas && lista.length > NA_FRENTE + 1
  return (
    <div className="flex flex-wrap gap-2">
      {(corta ? lista.slice(0, NA_FRENTE) : lista).map(c => (
        <Opcao key={c.id} marcada={atual === null ? undefined : c.id === atual} onClick={() => onEscolher(c.id)}>
          <span aria-hidden>{c.emoji}</span> {c.nome}
        </Opcao>
      ))}
      {corta && <span className="px-2"><Texto onClick={() => setTodas(true)}>Ver todas</Texto></span>}
    </div>
  )
}

export function Controle({ campo, dados, valor, categoria, data, onEscolher, onFechar }: {
  campo: Campo
  dados: DadosCasca
  valor: number | null
  categoria: number | null
  data: string
  onEscolher: (a: Ajuste) => void
  /** Presente = aberto por toque, para corrigir */
  onFechar?: () => void
}) {
  const [outroDia, setOutroDia] = useState(false)
  const hoje = todayBRTStr()
  const ontem = somarDias(hoje, -1)
  const corrigindo = !!onFechar
  const escolher = (a: Ajuste, igual: boolean) => (igual && onFechar ? onFechar() : onEscolher(a))
  const pessoas = [dados.eu, dados.parceiro].filter(p => p !== null)

  return (
    <Pergunta nome={PERGUNTA[campo]} onFechar={onFechar}>
      {campo === 'valor' && (
        <Escrever
          tipo="valor" rotulo="Valor em reais" inicial={valor === null ? '' : paraCampo(valor)} focar={corrigindo}
          ler={valorValido} recusa="Escreva só o valor, como 92,50."
          onPronto={v => escolher({ valor_centavos: v }, v === valor)}
        />
      )}
      {campo === 'categoria' && <Categorias dados={dados} atual={categoria} onEscolher={id => escolher({ categoria_id: id }, id === categoria)} />}
      {campo === 'pagador' && (
        <div className="flex flex-wrap gap-2">
          {pessoas.map(p => <Opcao key={p.id} onClick={() => onEscolher({ pagador_id: p.id })}>{p.apelido}</Opcao>)}
        </div>
      )}
      {campo === 'data' && (
        <>
          <div className="flex flex-wrap gap-2">
            <Opcao marcada={corrigindo && !outroDia ? data === hoje : undefined} onClick={() => escolher({ data_compra: hoje }, data === hoje)}>Hoje</Opcao>
            <Opcao marcada={corrigindo && !outroDia ? data === ontem : undefined} onClick={() => escolher({ data_compra: ontem }, data === ontem)}>Ontem</Opcao>
            <Opcao marcada={outroDia || undefined} onClick={() => setOutroDia(true)}>Outro dia</Opcao>
          </div>
          {outroDia && (
            <Escrever
              tipo="data" rotulo="Dia da compra" inicial={data} focar min={somarDias(hoje, -365)} max={hoje}
              ler={t => (t && t <= hoje && t >= somarDias(hoje, -365) ? t : null)} recusa="Escolha um dia até hoje."
              onPronto={d => escolher({ data_compra: d }, d === data)}
            />
          )}
        </>
      )}
    </Pergunta>
  )
}
