import type { AgenteId, PersonaId } from '@/lib/agentes/registro'
import { Assinatura } from './assinatura'

/** Mensagem que não virou gasto, e o que o DinDin respondeu. Só na memória da tela. */
export type Fala = {
  id: string
  texto: string
  em: number
  /** Aba em que foi escrita: a resposta aparece lá */
  agente: AgenteId
  /** `privada`: a lista é dos dois, e o texto parece ser só desta pessoa */
  tipo: 'lista' | 'pergunta' | 'duvida' | 'privada' | 'papo' | 'apresentar' | 'falta_lista' | 'falta_contas'
    /** Correção de um gasto que já foi registrado; `alvo` é o id dele */
    | 'registrado'
    /** Resposta pronta em `resumo`: por que o gasto ainda não foi registrado */
    | 'espera'
    /** "Descarto este gasto?"; `alvo` é o id dele */
    | 'descartar'
  alvo?: string
  /** Quem se apresenta */
  personas?: PersonaId[]
  /** O que foi respondido, para o histórico do aparelho, e por quem */
  resumo?: string
  quem?: PersonaId
  novos?: { id: string; nome: string }[]
  repetidos?: string[]
  desfeita?: boolean
}

type Props = {
  fala: Fala
  parceiro: string | undefined
  comBalao: boolean
  onGasto: () => void
  onLista: () => void
  onPergunta: () => void
  onDispensar: () => void
  onDesfazer: () => void
  /** Ausente = o gasto já saiu da espera */
  onDescarte?: (descartar: boolean) => void
  onVerLista?: () => void
  /** A resposta, quando outro arquivo a desenha */
  children?: React.ReactNode
}

/** Quem assina aqui. As outras respostas assinam quando chegam. */
const QUEM: Partial<Record<Fala['tipo'], PersonaId>> = {
  lista: 'xepa', privada: 'xepa', falta_lista: 'xepa', falta_contas: 'boleto', duvida: 'dindin', papo: 'dindin', registrado: 'dindin', espera: 'dindin', descartar: 'dindin',
}

const juntos = (nomes: string[]) => new Intl.ListFormat('pt-BR').format(nomes)

export function FalaCartao({ fala, parceiro, comBalao, onGasto, onLista, onPergunta, onDispensar, onDesfazer, onDescarte, onVerLista, children }: Props) {
  const { novos = [], repetidos = [] } = fala
  return (
    <div className="flex shrink-0 flex-col gap-3">
      {comBalao && fala.texto && (
        <p
          className="max-w-[280px] self-end rounded-[20px] rounded-br-md px-4 py-3 text-base text-white [overflow-wrap:anywhere]"
          style={{ background: 'var(--acao)' }}
        >{fala.texto}</p>
      )}
      {QUEM[fala.tipo] && <Assinatura id={QUEM[fala.tipo]!} />}
      {fala.tipo === 'espera' && <p role="status" className="text-base">{fala.resumo}</p>}
      {fala.tipo === 'descartar' && (
        <div className="space-y-2.5">
          <p role="status" className="text-base">{fala.resumo ?? 'Descarto este gasto?'}</p>
          {!fala.resumo && onDescarte && (
            <div className="flex flex-wrap gap-2">
              <Botao onClick={() => onDescarte(true)}>Descartar</Botao>
              <Botao onClick={() => onDescarte(false)}>Manter</Botao>
            </div>
          )}
        </div>
      )}
      {fala.tipo === 'registrado' && (
        <div>
          <p role="status" className="text-base">{fala.desfeita ? 'Desfazendo o gasto. Pode anotar de novo.' : 'Esse já foi registrado.'}</p>
          {!fala.desfeita && <BotaoTexto onClick={onDesfazer}>Desfazer</BotaoTexto>}
        </div>
      )}
      {fala.tipo === 'duvida' && (
        <div className="space-y-2.5">
          <p role="status" className="text-base">{comBalao ? 'É um gasto ou um item da lista?' : `“${fala.texto}” é um gasto ou um item da lista?`}</p>
          <div className="flex flex-wrap gap-2">
            <Botao onClick={onGasto}>Anotar gasto</Botao>
            <Botao onClick={onLista}>Pôr na lista</Botao>
            <Botao onClick={onPergunta}>É uma pergunta</Botao>
          </div>
        </div>
      )}
      {fala.tipo === 'privada' && (
        <div className="space-y-2.5">
          <p role="status" className="text-base">A lista é dos dois: {parceiro ?? 'a outra pessoa'} também vê. Ponho mesmo assim?</p>
          <div className="flex flex-wrap gap-2">
            <Botao onClick={onLista}>Pôr na lista</Botao>
            <Botao onClick={onDispensar}>Não pôr</Botao>
          </div>
        </div>
      )}
      {fala.tipo === 'lista' && (
        <section aria-label="Lista de compras" className="space-y-1.5 rounded-[22px] border p-[18px]" style={{ background: 'var(--card)', borderColor: 'var(--border)' }}>
          <p role="status" className="text-base [overflow-wrap:anywhere]">
            {fala.desfeita ? 'Tirei da lista.' : [
              novos.length > 0 && `Na lista: ${juntos(novos.map(n => n.nome))}.`,
              repetidos.length > 0 && `Já ${repetidos.length > 1 ? 'estavam' : 'estava'}: ${juntos(repetidos)}.`,
            ].filter(Boolean).join(' ')}
          </p>
          {!fala.desfeita && (
            <div className="flex gap-4">
              {onVerLista && <BotaoTexto onClick={onVerLista}>Ver a lista</BotaoTexto>}
              {novos.length > 0 && <BotaoTexto onClick={onDesfazer}>Desfazer</BotaoTexto>}
            </div>
          )}
        </section>
      )}
      {children}
    </div>
  )
}

const Botao = ({ children, onClick }: { children: React.ReactNode; onClick: () => void }) => (
  <button
    type="button"
    onClick={onClick}
    className="min-h-[46px] rounded-full border px-[18px] text-[15px] font-semibold transition-opacity active:opacity-70"
    style={{ background: 'var(--card)', borderColor: 'var(--border)' }}
  >{children}</button>
)
const BotaoTexto = ({ children, onClick }: { children: React.ReactNode; onClick: () => void }) => (
  <button type="button" onClick={onClick} className="h-11 text-sm underline transition-opacity active:opacity-70">{children}</button>
)
