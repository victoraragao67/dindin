'use client'

import type { NovoGastoInput } from '@/app/(app)/actions'
import { textoParecida, type Parecida } from '@/lib/captura/parecida'
import { Claro, Escuro } from './assistente/pecas'

/** Compra igual achada ao confirmar, com o que a pessoa ia registrar */
export type Repetida = { com: Parecida; gasto: NovoGastoInput; corrigiu: boolean }

export function PerguntaParecida({ com, ocupado, onMesma, onJuntar, onDuas }: {
  com: Parecida
  ocupado?: boolean
  onMesma: () => void
  onJuntar: (alvo: string) => void
  onDuas: () => void
}) {
  const { alvo } = com
  return (
    <div role="group" aria-label="Compra parecida" className="flex flex-col gap-3">
      <p role="status" className="text-base font-semibold">{textoParecida(com)}</p>
      {alvo && <p className="text-sm" style={{ color: 'var(--muted)' }}>Posso pôr os itens desta notinha no gasto que já está anotado.</p>}
      <div className="flex flex-wrap gap-2">
        {alvo && <Escuro desligado={ocupado} onClick={() => onJuntar(alvo)}>Juntar os itens</Escuro>}
        {alvo
          ? <Claro desligado={ocupado} onClick={onMesma}>É a mesma</Claro>
          : <Escuro desligado={ocupado} onClick={onMesma}>É a mesma</Escuro>}
        <Claro desligado={ocupado} onClick={onDuas}>São duas</Claro>
      </div>
    </div>
  )
}
