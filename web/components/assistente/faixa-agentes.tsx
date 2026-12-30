import { AGENTES, type AgenteId } from '@/lib/agentes/registro'

/** Uma conversa, vários agentes. Em tela estreita, a faixa rola. */
export function FaixaAgentes({ atual, onTrocar }: { atual: AgenteId; onTrocar: (id: AgenteId) => void }) {
  return (
    <nav aria-label="Agentes" className="flex shrink-0 gap-1.5 overflow-x-auto px-4 pb-2.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      {AGENTES.map(a => (
        <button
          key={a.id}
          type="button"
          aria-pressed={a.id === atual}
          onClick={() => onTrocar(a.id)}
          className="min-h-[44px] flex-auto shrink-0 rounded-full border px-2.5 text-[13px] font-semibold transition-opacity active:opacity-70"
          style={a.id === atual
            ? { background: a.cor, borderColor: a.cor, color: '#fff' }
            : { background: 'var(--card)', borderColor: 'var(--border)' }}
        >{a.nome}</button>
      ))}
    </nav>
  )
}
