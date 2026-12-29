'use client'

import { useRef, type RefObject } from 'react'
import type { Escopo } from '@/lib/captura/escopo'
import { IconeCadeado, IconeCamera, IconeEnviar, IconeMicrofone } from './icones'

type Props = {
  campo: RefObject<HTMLInputElement>
  pronto: boolean
  /** Exemplo dentro do campo */
  dica: string
  rotulo: string
  /** null = a aba não escolhe de quem é (a lista é sempre dos dois) */
  escopo: Escopo | null
  onEscopo: (e: Escopo) => void
  onEnviar: (texto: string) => void
  /** Ausente = o aparelho não grava, ou ainda não se sabe quem é: só texto */
  onFalar?: () => void
  onFoto?: (foto: File) => void
}

export function Compositor({ campo, pronto, dica, rotulo, escopo, onEscopo, onEnviar, onFalar, onFoto }: Props) {
  const foto = useRef<HTMLInputElement>(null)
  return (
    <div className="shrink-0 px-4" style={{ paddingBottom: 'calc(1rem + env(safe-area-inset-bottom))' }}>
      {escopo && <div role="group" aria-label="Para quem vai o próximo gasto" className="mb-2 flex gap-1.5">
        <Opcao ativa={escopo === 'casal'} cor="var(--acao)" texto="#fff" onClick={() => onEscopo('casal')}>Do casal</Opcao>
        <Opcao ativa={escopo === 'pessoal'} cor="var(--ink)" texto="var(--card)" onClick={() => onEscopo('pessoal')}>
          <IconeCadeado />Só meu
        </Opcao>
      </div>}
      <form
        onSubmit={e => { e.preventDefault(); onEnviar(campo.current?.value.trim() ?? '') }}
        className="flex items-center gap-2 rounded-full border border-[var(--border)] p-1.5 focus-within:border-[var(--acao)]"
        style={{ background: 'var(--card)' }}
      >
        {onFoto && (
          <>
            {/* Sem `capture`: o iPhone oferece a câmera e a galeria */}
            <input
              ref={foto}
              type="file"
              accept="image/*"
              hidden
              onChange={e => {
                const arquivo = e.target.files?.[0]
                // Limpa para a mesma foto poder ser escolhida de novo
                e.target.value = ''
                if (arquivo) onFoto(arquivo)
              }}
            />
            <button
              type="button"
              aria-label="Fotografar notinha"
              onClick={() => foto.current?.click()}
              className="grid h-12 w-12 shrink-0 place-items-center rounded-full transition-opacity active:opacity-70"
            ><IconeCamera /></button>
          </>
        )}
        {/* Não controlado: o que for digitado antes de o React ligar não se perde */}
        <input
          ref={campo}
          type="text"
          aria-label={rotulo}
          placeholder={dica}
          maxLength={500}
          autoComplete="off"
          enterKeyHint="send"
          className={`peer h-12 min-w-0 flex-1 bg-transparent ${onFoto ? '' : 'pl-3'} text-[17px] outline-none placeholder:text-[var(--muted)]`}
        />
        <button
          type="submit"
          aria-label="Enviar"
          disabled={!pronto}
          className={`h-[52px] w-[52px] shrink-0 place-items-center rounded-full text-white transition-opacity active:opacity-70 ${onFalar ? 'hidden peer-[:not(:placeholder-shown)]:grid' : 'grid'}`}
          style={{ background: 'var(--acao)' }}
        ><IconeEnviar /></button>
        {/* Campo vazio = falar; com texto = enviar. Só CSS, porque o campo não é controlado */}
        {onFalar && (
          <button
            type="button"
            aria-label="Falar"
            onClick={onFalar}
            className="grid h-[52px] w-[52px] shrink-0 place-items-center rounded-full text-white transition-opacity active:opacity-70 peer-[:not(:placeholder-shown)]:hidden"
            style={{ background: '#B4513A' }}
          ><IconeMicrofone /></button>
        )}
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
