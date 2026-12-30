import { PERSONAS, type PersonaId } from '@/lib/agentes/registro'

/** Tocar na assinatura mostra a apresentação. A conversa escuta; quem assina não precisa saber. */
let aoTocar: ((id: PersonaId) => void) | null = null
export const ouvirAssinatura = (f: typeof aoTocar) => { aoTocar = f }

/** Quem está respondendo. Em respostas seguidas do mesmo agente, só a primeira leva. */
export function Assinatura({ id }: { id: PersonaId }) {
  const { nome, funcao, cor, tinta } = PERSONAS[id]
  return (
    <button
      type="button"
      aria-label={funcao ? `${nome}, ${funcao}` : nome}
      onClick={() => aoTocar?.(id)}
      className="-my-2 flex min-h-[44px] shrink-0 items-center gap-2 self-start transition-opacity active:opacity-70"
    >
      <span className="grid h-[26px] w-[26px] shrink-0 place-items-center rounded-full text-[13px] font-bold text-white" style={{ background: cor }}>{nome[0]}</span>
      <span className="text-[15px] font-bold" style={{ color: tinta }}>{nome}</span>
      {funcao && <span className="text-sm" style={{ color: 'var(--muted)' }}>{funcao}</span>}
    </button>
  )
}
