import { useEffect, useRef, useState } from 'react'

/** Perguntar um campo por vez e corrigir com um toque: gasto, notinha e conta nova. */

export function useCampo<C extends string>(faltam: C[]) {
  const caixa = useRef<HTMLElement>(null)
  const respondeu = useRef(false)
  const [tocado, setTocado] = useState<C | null>(null)
  const campo = tocado ?? faltam[0] ?? null
  // O controle some ao responder: o foco vai para o próximo, ou para o "Certo"
  useEffect(() => {
    if (!respondeu.current) return
    respondeu.current = false
    caixa.current?.querySelector<HTMLElement>('[data-foco]')?.focus({ preventScroll: true })
  }, [campo])
  return {
    caixa,
    campo,
    /** Aberto por toque: pode ser fechado sem mudar nada */
    tocado: tocado !== null,
    tocar: (c: C) => setTocado(t => (t === c ? null : c)),
    fechar: () => { respondeu.current = true; setTocado(null) },
  }
}

export const maiuscula = (t: string) => t.charAt(0).toUpperCase() + t.slice(1)

/** Texto do cartão que abre o próprio controle. Sem ação, só informa. */
export function Tocavel({ children, onClick, rotulo, aberto, className = '', style }: {
  children: React.ReactNode
  onClick?: () => void
  rotulo: string
  aberto: boolean
  className?: string
  style?: React.CSSProperties
}) {
  return onClick ? (
    <button
      type="button"
      aria-label={rotulo}
      aria-expanded={aberto}
      onClick={onClick}
      className={`block min-h-[44px] min-w-[44px] text-left underline decoration-dotted decoration-1 underline-offset-[6px] transition-opacity active:opacity-70 ${className}`}
      style={style}
    >{children}</button>
  ) : <p className={`flex min-h-[44px] items-center ${className}`} style={style}>{children}</p>
}

/** Tempo em que o segundo toque de um toque duplo ainda pode chegar */
const TOQUE_DUPLO_MS = 400

/**
 * O "Certo" aparece onde estava o controle que a pessoa acabou de tocar. Um
 * toque duplo nele não pode registrar.
 */
export function BotaoCerto({ children, onClick, className, style }: {
  children: React.ReactNode; onClick: () => void; className: string; style: React.CSSProperties
}) {
  const desde = useRef(Infinity)
  useEffect(() => { desde.current = performance.now() }, [])
  return (
    <button
      type="button"
      data-foco
      data-certo
      onClick={() => { if (performance.now() - desde.current > TOQUE_DUPLO_MS) onClick() }}
      className={className}
      style={style}
    >{children}</button>
  )
}
