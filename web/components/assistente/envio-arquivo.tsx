import { relogio, type EnvioLocal } from '@/lib/arquivo-local'
export { enviarArquivo, reduzirFoto } from '@/lib/arquivo-local'
import { IconeCamera, IconeMicrofone } from './icones'

/** Áudio ou foto na conversa, enquanto não vira cartão. */
export function EnvioArquivo({ envio, onTentar, onDescartar }: {
  envio: EnvioLocal
  onTentar: () => void
  onDescartar: () => void
}) {
  const audio = envio.tipo === 'audio'
  return (
    <div className="flex shrink-0 flex-col gap-2">
      <p
        className="flex items-center gap-2 self-end rounded-[20px] rounded-br-md px-4 py-3 text-base text-white"
        style={{ background: 'var(--acao)' }}
      >{audio ? <><IconeMicrofone />Áudio de {relogio(envio.segundos)}</> : <><IconeCamera />Notinha</>}</p>
      {envio.enviando ? (
        <p role="status" className="text-sm motion-safe:animate-pulse" style={{ color: 'var(--muted)' }}>
          {audio ? 'Entendendo o áudio…' : 'Lendo a notinha… Pode levar até um minuto.'}
        </p>
      ) : (
        <div>
          <p role="alert" className="text-sm" style={{ color: 'var(--erro)' }}>{envio.erro}</p>
          {envio.tentar && (
            <p className="pt-1 text-sm" style={{ color: 'var(--muted)' }}>
              {audio ? 'O áudio' : 'A foto'} fica aqui enquanto esta tela estiver aberta.
            </p>
          )}
          <div className="flex gap-2">
            {envio.tentar && <Botao onClick={onTentar}>Tentar de novo</Botao>}
            <Botao onClick={onDescartar}>Descartar</Botao>
          </div>
        </div>
      )}
    </div>
  )
}

const Botao = ({ children, onClick }: { children: React.ReactNode; onClick: () => void }) => (
  <button
    type="button"
    onClick={onClick}
    className="h-11 pr-3 text-sm underline transition-opacity active:opacity-70"
    style={{ color: 'var(--ink)' }}
  >{children}</button>
)
