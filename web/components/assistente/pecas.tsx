import { centavosDe } from '@/lib/notinha'

/** Peças dos cartões carregados sob demanda (contas e perguntas). */

export const CARTAO = 'shrink-0 rounded-[22px] border p-[18px]'
export const CORES = { background: 'var(--card)', borderColor: 'var(--border)' }
export const SERIFA = { fontFamily: 'var(--font-fraunces), Georgia, serif' }
const VALOR_MAX = 5_000_000

export const valorValido = (texto: string) => {
  const c = centavosDe(texto)
  return c && c <= VALOR_MAX ? c : null
}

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

type Botao = { children: React.ReactNode; onClick?: () => void; desligado?: boolean; submeter?: boolean; rotulo?: string; certo?: boolean }
const PILULA = 'min-h-[46px] rounded-full px-4 text-[15px] font-semibold transition-opacity active:opacity-70 disabled:opacity-60'

/** `certo`: é o que "pode registrar" toca (conversa.tsx) */
export const Escuro = ({ children, onClick, desligado, submeter, certo }: Botao) => (
  <button type={submeter ? 'submit' : 'button'} data-certo={certo} onClick={onClick} disabled={desligado} className={PILULA} style={{ background: 'var(--ink)', color: 'var(--card)' }}>{children}</button>
)
export const Claro = ({ children, onClick, desligado }: Botao) => (
  <button type="button" onClick={onClick} disabled={desligado} className={`${PILULA} border`} style={CORES}>{children}</button>
)
export const Texto = ({ children, onClick, desligado, rotulo }: Botao) => (
  <button type="button" aria-label={rotulo} onClick={onClick} disabled={desligado} className="min-h-[44px] shrink-0 text-[15px] underline transition-opacity active:opacity-70 disabled:opacity-60">{children}</button>
)
export const Erro = ({ children }: { children: React.ReactNode }) => (
  <p role="alert" className="text-sm" style={{ color: 'var(--erro)' }}>{children}</p>
)
