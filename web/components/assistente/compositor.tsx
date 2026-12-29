'use client'

import type { RefObject } from 'react'
import type { Escopo } from '@/lib/captura/escopo'
import { IconeCadeado, IconeEnviar } from './icones'

type Props = {
  campo: RefObject<HTMLInputElement>
  pronto: boolean
  escopo: Escopo
  onEscopo: (e: Escopo) => void
  onEnviar: (texto: string) => void
}

export function Compositor({ campo, pronto, escopo, onEscopo, onEnviar }: Props) {
  return (
    <div className="shrink-0 px-4" style={{ paddingBottom: 'calc(1rem + env(safe-area-inset-bottom))' }}>
      <div role="group" aria-label="Para quem vai o próximo gasto" className="mb-2 flex gap-1.5">
        <Opcao ativa={escopo === 'casal'} cor="var(--acao)" texto="#fff" onClick={() => onEscopo('casal')}>Do casal</Opcao>
        <Opcao ativa={escopo === 'pessoal'} cor="var(--ink)" texto="var(--card)" onClick={() => onEscopo('pessoal')}>
          <IconeCadeado />Só meu
        </Opcao>
      </div>
      <form
        onSubmit={e => { e.preventDefault(); onEnviar(campo.current?.value.trim() ?? '') }}
        className="flex items-center gap-2 rounded-full border border-[var(--border)] p-1.5 pl-4 focus-within:border-[var(--acao)]"
        style={{ background: 'var(--card)' }}
      >
        {/* Não controlado: o que for digitado antes de o React ligar não se perde */}
        <input
          ref={campo}
          type="text"
          aria-label="O que você gastou"
          placeholder={escopo === 'pessoal' ? '60 na academia' : '80 no mercado'}
          maxLength={500}
          autoComplete="off"
          enterKeyHint="send"
          className="h-12 min-w-0 flex-1 bg-transparent text-[17px] outline-none placeholder:text-[var(--muted)]"
        />
        <button
          type="submit"
          aria-label="Enviar"
          disabled={!pronto}
          className="grid h-[52px] w-[52px] shrink-0 place-items-center rounded-full text-white transition-opacity active:opacity-70"
          style={{ background: 'var(--acao)' }}
        ><IconeEnviar /></button>
      </form>
    </div>
  )
}

function Opcao({ ativa, cor, texto, onClick, children }: {
  ativa: boolean
  cor: string
  texto: string
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      aria-pressed={ativa}
      onClick={onClick}
      className="flex min-h-[44px] items-center gap-1.5 rounded-full border px-[18px] text-[15px] font-semibold transition-opacity active:opacity-70"
      style={ativa
        ? { background: cor, borderColor: cor, color: texto }
        : { background: 'var(--bg-2)', borderColor: 'var(--border)', color: 'var(--ink)' }}
    >{children}</button>
  )
}
