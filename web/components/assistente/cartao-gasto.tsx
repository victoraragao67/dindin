'use client'

import type { NovoGastoInput } from '@/app/(app)/actions'
import type { Escopo } from '@/lib/captura/escopo'
import { lerCartao, proximaDivisao, textoPrivacidade, type Campo } from '@/lib/cartao'
import type { DadosCasca } from '@/lib/casca'
import { formatDate } from '@/lib/date'
import type { Ajuste, ItemFila } from '@/lib/fila-local'
import { formatCurrency } from '@/lib/money'
import { conferirSoma } from '@/lib/notinha'
import type { Controle as TelaControle } from './controles'
import { IconeCadeado, IconeCerto } from './icones'
import { BotaoCerto, maiuscula, Tocavel, useCampo } from './tocavel'

type Props = {
  item: ItemFila
  dados: DadosCasca | null
  semRede: boolean
  /** É o último da conversa: o próximo valor escrito no campo completa este */
  perguntando: boolean
  onAjustar: (mudanca: { escopo?: Escopo; ajuste?: Ajuste }) => void
  onConfirmar: (gasto: NovoGastoInput) => void
  onEditar: () => void
  /** Os controles de cada campo, quando já carregaram */
  Controle: typeof TelaControle | undefined
  onDescartar: () => void
  onDesfazer: () => void
  onTentar: () => void
  onVerNotinha: () => void
  onRachar: () => void
  /** A conta do racha, quando já carregou. Tem o próprio "Certo" */
  conta: React.ReactNode
  /** Compra parecida ou categoria aprendida */
  children?: React.ReactNode
}

export function CartaoGasto({
  item, dados, semRede, perguntando, onAjustar, onConfirmar, onEditar, Controle, onDescartar, onDesfazer, onTentar, onVerNotinha, onRachar, conta, children,
}: Props) {
  const cartao = lerCartao(item, dados)
  const { caixa, campo, tocado, tocar, fechar } = useCampo(cartao.faltam)
  const fim = item.feito === 'descartada' || item.decisao?.tipo === 'descartar' ? 'Descartado. Nada foi registrado.'
    : item.feito === 'desfeita' ? 'Desfeito. Nada ficou registrado.'
    : null
  if (fim && item.parecida && children) return <>{children}</>
  if (fim) return <p role="status" className="text-base" style={{ color: 'var(--muted)' }}>{fim}</p>

  const { lido, faltam, valor, parcelas, categoria, pagador, deQuem, gasto, conferir, racha } = cartao
  const rachando = racha === 'aberto' && !!conta
  const eu = dados?.eu
  const parceiro = dados?.parceiro
  const pessoal = item.escopo === 'pessoal'
  const aberto = !item.feito && !item.decisao
  // Quem não escreveu não pode torná-lo só seu
  const meu = !item.autor || item.autor === eu?.id
  const corrigir = (c: Campo) => (aberto && dados && !faltam.includes(c) ? () => tocar(c) : undefined)
  const data = maiuscula(formatDate(new Date(`${lido.data_compra}T12:00:00-03:00`)))
  const guardado = !item.feito && (!item.enviado || item.decisao !== null)

  return (
    <section
      ref={caixa}
      data-cartao={item.id}
      aria-label="Gasto para confirmar"
      className="flex flex-col gap-3.5 rounded-[22px] border p-[18px]"
      style={{ background: 'var(--card)', borderColor: 'var(--border)' }}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <Tocavel
            onClick={corrigir('valor')} aberto={campo === 'valor'} rotulo={`${valor !== null && formatCurrency(valor)}. Corrigir o valor`}
            className={valor === null ? 'text-xl font-semibold' : 'text-4xl font-semibold leading-none tracking-tight'}
            style={{ fontFamily: 'var(--font-fraunces), Georgia, serif' }}
          >
            {valor !== null ? formatCurrency(valor) : perguntando ? 'Anotei. Quanto foi?' : 'Falta o valor'}
          </Tocavel>
          <Tocavel
            onClick={corrigir('categoria')} aberto={campo === 'categoria'} rotulo={`${categoria?.nome}. Corrigir a categoria`}
            className="text-base font-semibold"
          >
            {categoria ? categoria.nome : 'Falta a categoria'}{parcelas > 1 && ` · ${parcelas}x`}
          </Tocavel>
        </div>
        <Tocavel
          onClick={corrigir('data')} aberto={campo === 'data'} rotulo={`${data}. Corrigir a data`}
          className="shrink-0 text-right text-sm" style={{ color: 'var(--muted)' }}
        >{faltam.includes('data') ? 'Falta a data' : data}</Tocavel>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {pessoal ? (
          <>
            <Pilula escura rotulo="Só meu. Tocar para mudar para do casal" onClick={aberto ? () => onAjustar({ escopo: 'casal' }) : undefined}>
              <IconeCadeado />Só meu
            </Pilula>
            <span className="text-sm" style={{ color: 'var(--muted)' }}>{textoPrivacidade(dados)}</span>
          </>
        ) : (
          <>
            <Pilula rotulo="Do casal. Tocar para mudar para só meu" onClick={aberto && meu ? () => onAjustar({ escopo: 'pessoal' }) : undefined}>
              Do casal
            </Pilula>
            {pagador && !faltam.includes('pagador') && (
              <Pilula
                rotulo={`${pagador.apelido} pagou. Tocar para trocar`}
                onClick={aberto && eu && parceiro
                  ? () => onAjustar({ ajuste: { pagador_id: pagador.id === eu.id ? parceiro.id : eu.id } })
                  : undefined}
              >{pagador.apelido} pagou</Pilula>
            )}
            <Pilula
              rotulo={`Divisão: ${deQuem ? `só ${deQuem.apelido}` : '50/50'}. Tocar para trocar`}
              onClick={aberto && eu && parceiro ? () => onAjustar({ ajuste: { deQuem: proximaDivisao(deQuem, eu, parceiro) } }) : undefined}
            >{deQuem ? `Só ${deQuem.apelido}` : '50/50'}</Pilula>
          </>
        )}
      </div>

      {aberto && campo && dados && Controle && (
        <Controle
          key={campo}
          campo={campo} dados={dados} valor={valor} categoria={categoria?.id ?? null} data={lido.data_compra}
          onEscolher={ajuste => { fechar(); onAjustar({ ajuste }) }}
          onFechar={tocado ? fechar : undefined}
        />
      )}

      {item.tipo === 'foto' && (
        <div>
          {item.itens.length > 0 && !conferirSoma(item.itens, valor).confere && (
            <p className="text-sm" style={{ color: 'var(--erro)' }}>A soma não bate com o total. Confira os itens.</p>
          )}
          <button type="button" onClick={onVerNotinha} className="min-h-[44px] text-[15px] font-semibold underline transition-opacity active:opacity-70">
            {item.itens.length > 1 ? `Ver os ${item.itens.length} itens` : 'Ver a notinha'}
          </button>
        </div>
      )}
      {pessoal && item.duvida && aberto && (
        <p className="text-sm" style={{ color: 'var(--muted)' }}>
          Não ficou claro se este gasto é só seu ou do casal, então deixei só para você. Se for do casal, toque em “Só meu”.
        </p>
      )}
      {item.erro && <p role="alert" className="text-sm" style={{ color: 'var(--erro)' }}>{item.erro}</p>}

      {item.feito === 'confirmada' ? (
        <div className="flex min-h-[44px] items-center justify-between">
          <p role="status" className="flex items-center gap-2 text-[15px] font-semibold" style={{ color: 'var(--ok)' }}>
            <IconeCerto />Registrado
          </p>
          <BotaoTexto onClick={onDesfazer}>Desfazer</BotaoTexto>
        </div>
      ) : item.parecida && children ? null : (
        <>
          {aberto && conferir && !campo && <p role="status" className="text-base font-semibold">{conferir}</p>}
          {aberto && !rachando && (
            <div className="flex gap-2">
              {/* Com um campo aberto, o que foi digitado ainda não vale */}
              {gasto && !campo && (
                <BotaoCerto
                  onClick={() => onConfirmar(gasto)}
                  className="h-[50px] flex-1 rounded-[14px] text-base font-semibold text-white transition-opacity active:opacity-70"
                  style={{ background: 'var(--acao)' }}
                >Certo</BotaoCerto>
              )}
              {item.enviado && <BotaoClaro onClick={onEditar}>Editar</BotaoClaro>}
              <BotaoClaro onClick={onDescartar}>Descartar</BotaoClaro>
            </div>
          )}
          {guardado && (
            <div className="flex items-center justify-between gap-3">
              <p role="status" className="text-sm" style={{ color: 'var(--muted)' }}>
                {!semRede
                  ? item.erro ? 'Guardado no aparelho.'
                  : item.decisao?.tipo === 'desfazer' ? 'Desfazendo…'
                  : item.decisao ? 'Registrando…' : 'Guardado no aparelho. Enviando…'
                  : item.decisao ? 'Guardado no aparelho. Registro quando a internet voltar, com o app aberto.'
                  : 'Guardado no aparelho.'}
              </p>
              {(semRede || item.erro) && <BotaoTexto onClick={onTentar}>Tentar de novo</BotaoTexto>}
            </div>
          )}
        </>
      )}
      {children}
      {racha && !rachando && (
        <button type="button" onClick={onRachar} className="min-h-[44px] self-start text-[15px] font-semibold underline transition-opacity active:opacity-70">
          Rachar com amigos
        </button>
      )}
      {rachando && conta}
    </section>
  )
}

function Pilula({ children, onClick, rotulo, escura }: {
  children: React.ReactNode
  /** Sem ação = só informa */
  onClick?: () => void
  rotulo: string
  escura?: boolean
}) {
  const classe = 'flex min-h-[44px] items-center gap-1.5 rounded-full border px-3.5 text-sm font-semibold'
  const style = escura
    ? { background: 'var(--ink)', borderColor: 'var(--ink)', color: 'var(--card)' }
    : { background: 'var(--bg)', borderColor: 'var(--border)' }
  return onClick
    ? <button type="button" aria-label={rotulo} onClick={onClick} className={`${classe} transition-opacity active:opacity-70`} style={style}>{children}</button>
    : <span className={classe} style={style}>{children}</span>
}

function BotaoClaro({ children, onClick }: { children: React.ReactNode; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="h-[50px] rounded-[14px] border px-3.5 text-[15px] font-medium transition-opacity active:opacity-70"
      style={{ borderColor: 'var(--border)' }}
    >{children}</button>
  )
}

function BotaoTexto({ children, onClick }: { children: React.ReactNode; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="h-11 shrink-0 px-2 text-sm underline transition-opacity active:opacity-70"
      style={{ color: 'var(--muted)' }}
    >{children}</button>
  )
}
