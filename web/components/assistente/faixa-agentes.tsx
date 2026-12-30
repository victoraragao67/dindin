import { TELAS, type AgenteId } from '@/lib/agentes/registro'

/** As telas, com quanto espera em cada uma. Em tela estreita, a faixa rola. */
export function FaixaAgentes({ atual, contagem, onTrocar }: {
  atual: AgenteId
  contagem: Partial<Record<AgenteId, number>>
  onTrocar: (id: AgenteId) => void
}) {
  return (
    <nav aria-label="Telas" className="flex shrink-0 gap-1.5 overflow-x-auto px-4 pb-2.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      {TELAS.map(a => (
        <button
          key={a.id}
          type="button"
          aria-pressed={a.id === atual}
          onClick={() => onTrocar(a.id)}
          className="min-h-[44px] shrink-0 rounded-full border px-4 text-sm font-semibold transition-opacity active:opacity-70"
          style={a.id === atual
            ? { background: a.cor, borderColor: a.cor, color: '#fff' }
            : { background: 'var(--card)', borderColor: 'var(--border)' }}
        >{a.nome}{!!contagem[a.id] && ` · ${contagem[a.id]}`}</button>
      ))}
    </nav>
  )
}
