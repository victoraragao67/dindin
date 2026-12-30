'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import { provaveis } from '@/lib/captura/resposta'
import type { DadosCasca } from '@/lib/casca'
import { notasCabe, tituloCabe, veredito } from '@/lib/consultor/cabe'
import { fraseMudanca } from '@/lib/consultor/fechamento'
import { sugestaoDe } from '@/lib/consultor/regras'
import { reais } from '@/lib/contas/agrupar'
import { todayBRTStr } from '@/lib/date'
import { paraCampo } from '@/lib/notinha'
import { FORA, fraseFechamento, fraseSemConselho, fraseSobra, maiuscula, nomeDoMes, QUANTO_SERIA } from '@/lib/perguntas/frases'
import type { RespostaPergunta } from '@/lib/perguntas/tipos'
import { IconeCadeado, IconeCerto } from './icones'
import { CampoValor, CARTAO, Claro, CORES, Erro, Escuro, Linha, Mudo, pedir, SERIFA, valorValido } from './pecas'

/* O que o Juízo mostra, na conversa e ao abrir. As contas chegam prontas do servidor. */

type Tipo<T extends RespostaPergunta['tipo']> = Extract<RespostaPergunta, { tipo: T }>
type Props = {
  r: RespostaPergunta
  dados: DadosCasca
  onPerguntar: (texto: string) => void
}

export function Juizo({ r, dados, onPerguntar }: Props) {
  const p = { dados, onPerguntar }
  switch (r.tipo) {
    case 'cabe':         return <Conta r={r} {...p} />
    case 'cabe_qual':    return <Qual r={r} {...p} />
    case 'cabe_quanto':  return <p className="text-base">{QUANTO_SERIA}</p>
    case 'sobra':        return <Sobra r={r} />
    case 'fechamento':   return <Fechou r={r} {...p} />
    case 'conselho':     return <Ajuste r={r} {...p} />
    case 'sem_conselho': return <p className="text-base">{fraseSemConselho(r, !!dados.parceiro)}</p>
    case 'fora':         return (
      <>
        <p className="text-base">{FORA[r.motivo]}</p>
        <div><Claro onClick={() => onPerguntar('Quanto sobra este mês?')}>Quanto sobra este mês?</Claro></div>
      </>
    )
    default: return null
  }
}

const Titulo = ({ children }: { children: React.ReactNode }) => (
  <p className="text-[27px] font-semibold leading-tight tracking-tight [overflow-wrap:anywhere]" style={SERIFA}>{children}</p>
)
const SoMeu = () => <p className="flex items-center gap-1.5 text-sm" style={{ color: 'var(--muted)' }}><IconeCadeado />Só meu</p>

/** Uma linha "R$ 380 de R$ 600" com a barra embaixo */
function Uso({ nome, gasto, teto }: { nome: string; gasto: number; teto: number | null }) {
  const v = teto === null ? 'da' : veredito(gasto, teto)
  return (
    <li className="space-y-1.5">
      <div className="flex justify-between gap-3 text-[15px]">
        <span className="min-w-0 [overflow-wrap:anywhere]">{nome}</span>
        <span className="shrink-0 font-semibold">{reais(gasto)}{teto !== null && <span className="font-normal"> de {reais(teto)}</span>}</span>
      </div>
      {teto !== null && (
        <span aria-hidden="true" className="block h-3 overflow-hidden rounded-full" style={{ background: 'var(--border)' }}>
          <span className="block h-full rounded-full" style={{ width: `${Math.min(gasto / teto, 1) * 100}%`, background: v === 'passa' ? '#B4513A' : 'var(--acao)' }} />
        </span>
      )}
    </li>
  )
}

/* ── Cabe? ──────────────────────────────────────────────────── */

function Conta({ r, dados }: Omit<Props, 'r'> & { r: Tipo<'cabe'> }) {
  const nome = r.categoria?.nome ?? 'Só meu'
  const notas = notasCabe(r)
  return (
    <>
      <Titulo>{tituloCabe(r)}</Titulo>
      <section aria-label="Conta feita" className={`${CARTAO} flex flex-col gap-3.5`} style={CORES}>
        {r.escopo === 'pessoal' && <SoMeu />}
        <ul className="space-y-3.5">
          <Uso nome={`${nome}, até hoje`} gasto={r.gasto} teto={r.teto} />
          {r.valor !== null && <Uso nome={`Com ${r.parcelas > 1 ? 'a 1ª parcela' : 'esta compra'}`} gasto={r.gasto + r.valor} teto={r.teto} />}
        </ul>
        {notas.length > 0 && <div className="space-y-1">{notas.map(n => <p key={n} className="text-[15px]">{n}</p>)}</div>}
      </section>
      {r.criar !== null && (
        <FormTeto
          abrir={r.escopo === 'casal' ? 'Criar teto' : 'Criar limite'} nome={nome} escopo={r.escopo} casal={!!dados.parceiro}
          mes={r.mes} atual={null} sugerido={r.criar}
          salvar={valor => pedir(r.escopo === 'casal'
            ? { acao: 'teto', usuario: dados.eu.id, categoria_id: r.categoria!.id, valor_centavos: valor, mes: r.mes }
            : { acao: 'limite', usuario: dados.eu.id, categoria_id: r.categoria?.id ?? null, valor_centavos: valor })}
        />
      )}
    </>
  )
}

const QUANTAS = 6
function Qual({ r, dados, onPerguntar }: Omit<Props, 'r'> & { r: Tipo<'cabe_qual'> }) {
  return (
    <>
      <p className="text-base">Em qual categoria?</p>
      <div className="flex flex-wrap gap-2">
        {provaveis(dados.categorias, dados.usadas).slice(0, QUANTAS).map(c => (
          <Claro key={c.id} onClick={() => onPerguntar(`Dá para gastar ${reais(r.valor)}${r.parcelas > 1 ? ` em ${r.parcelas}x` : ''} em ${c.nome}${r.escopo === 'pessoal' ? ', só meu' : ''}?`)}>{c.nome}</Claro>
        ))}
      </div>
    </>
  )
}

function Sobra({ r }: { r: Tipo<'sobra'> }) {
  if (!r.linhas.length) return <p className="text-base">{fraseSobra(r)} Me pergunte de uma categoria, como “Dá para gastar 200 em restaurante?”.</p>
  return (
    <>
      <Titulo>{fraseSobra(r)}</Titulo>
      <section aria-label="Quanto sobra" className={`${CARTAO} flex flex-col gap-3.5`} style={CORES}>
        {r.escopo === 'pessoal' && <SoMeu />}
        <ul className="space-y-3.5">
          {[...r.linhas].sort((a, b) => b.gasto / b.teto - a.gasto / a.teto).map(l => <Uso key={l.nome} {...l} />)}
        </ul>
        <Mudo>{r.escopo === 'casal' ? 'Só das categorias com teto, com as contas fixas do mês. ' : ''}Não sei a renda: isto é o que falta para o {r.escopo === 'casal' ? 'teto' : 'limite'}.</Mudo>
      </section>
    </>
  )
}

/* ── Fechamento ─────────────────────────────────────────────── */

function Fechou({ r, dados, onPerguntar }: Omit<Props, 'r'> & { r: Tipo<'fechamento'> }) {
  const router = useRouter()
  const frase = fraseFechamento(r, todayBRTStr())
  if (r.faltam > 0) return <><p className="text-base">{frase}</p><div><Claro onClick={() => onPerguntar('Que contas faltam?')}>Que contas faltam?</Claro></div></>
  if (r.total === 0) return <p className="text-base">{frase}</p>
  const d = r.antes === null ? null : r.total - r.antes
  return (
    <>
      <Titulo>{frase}</Titulo>
      <section aria-label="Fechamento do mês" className={`${CARTAO} flex flex-col gap-3.5`} style={CORES}>
        {r.escopo === 'pessoal' && <SoMeu />}
        {d === null ? <p className="text-[15px]">Não há mês anterior para comparar.</p> : (
          <>
            <p className="text-base">{d === 0 ? 'O mesmo que no mês anterior.' : `${reais(Math.abs(d))} a ${d > 0 ? 'mais' : 'menos'} que no mês anterior.`}</p>
            {r.mudancas.length > 0 && (
              <div className="space-y-3 border-t pt-3" style={{ borderColor: 'var(--border)' }}>
                <h3 className="text-sm" style={{ color: 'var(--muted)' }}>O que mais mudou</h3>
                <dl className="space-y-3">{r.mudancas.map(m => <Linha key={m.nome} nome={m.nome} valor={fraseMudanca(m)} />)}</dl>
              </div>
            )}
          </>
        )}
        {r.escopo === 'casal' && dados.parceiro && (
          <p className="border-t pt-3 text-base" style={{ borderColor: 'var(--border)' }}>
            {!r.divida ? 'Hoje, vocês estão quites.'
              : r.divida.devedorId === dados.eu.id ? `Hoje, você deve ${reais(r.divida.valor)} para ${r.divida.credorApelido}.`
              : `Hoje, ${r.divida.devedorApelido} deve ${reais(r.divida.valor)} para você.`}
          </p>
        )}
        <Mudo>{r.escopo === 'casal' ? 'Com as contas fixas registradas e as parcelas do mês.' : 'Só os seus gastos pessoais, com as parcelas do mês.'}</Mudo>
      </section>
      {r.escopo === 'casal' && <div><Claro onClick={() => router.push('/painel')}>Ver no Painel</Claro></div>}
    </>
  )
}

/* ── Conselho ───────────────────────────────────────────────── */

/** Respondidos nesta abertura: trocar de tela e voltar não pergunta de novo */
const respondidos = new Map<string, string>()

function Ajuste({ r, dados, onPerguntar }: Omit<Props, 'r'> & { r: Tipo<'conselho'> }) {
  const { conselho: c, escopo } = r
  const chave = `${dados.eu.id}|${escopo}|${c.regra}|${c.alvo}`
  const [feito, setFeito] = useState(respondidos.get(chave) ?? null)
  const [erro, setErro] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const travado = useRef(false)
  const mudaTeto = c.sugerido !== null
  const mes = nomeDoMes(r.mes, r.mes)
  const teto = escopo === 'casal' ? 'teto' : 'limite'

  const responder = (resposta: 'aceito' | 'recusado', valor?: number) => pedir({
    acao: 'conselho', usuario: dados.eu.id, regra: c.regra, alvo: c.alvo, escopo, resposta, ...(valor && { teto: { valor_centavos: valor, mes: r.mes } }),
  })
  const anotar = (texto: string) => { respondidos.set(chave, texto); setFeito(texto) }
  async function tocar(resposta: 'aceito' | 'recusado', depois: () => void) {
    if (travado.current) return
    travado.current = true
    setOcupado(true)
    const x = await responder(resposta)
    travado.current = false
    setOcupado(false)
    if ('erro' in x) return setErro(x.erro)
    depois()
  }
  const recusar = () => void tocar('recusado', () => anotar('Certo. Não volto a sugerir isto por 3 meses.'))

  return (
    <section aria-label="Conselho do mês" className={`${CARTAO} flex flex-col gap-3`} style={CORES}>
      {escopo === 'pessoal' && <SoMeu />}
      <h3 className="text-[22px] font-semibold leading-tight tracking-tight" style={SERIFA}>{mudaTeto ? `Um ajuste para ${mes}` : 'Um conselho'}</h3>
      <p className="text-base [overflow-wrap:anywhere]">{escopo === 'pessoal' ? c.fato.replace(/\bteto\b/g, 'limite') : c.fato} {sugestaoDe(c, escopo)}</p>
      {feito ? <p role="status" className="text-base font-semibold">{feito}</p> : mudaTeto ? (
        <FormTeto
          abrir={c.atual === null ? `Criar o ${teto}` : `Mudar o ${teto}`} nome={c.nome} escopo={escopo} casal={!!dados.parceiro}
          mes={r.mes} atual={c.atual} sugerido={c.sugerido!} dentro desligado={ocupado}
          salvar={valor => responder('aceito', valor)}
          onSalvou={texto => respondidos.set(chave, texto)}
          extra={<Claro desligado={ocupado} onClick={recusar}>Agora não</Claro>}
        />
      ) : (
        <div className="flex flex-wrap gap-2">
          {c.regra === 'categoria_subiu'
            ? <Escuro desligado={ocupado} onClick={() => void tocar('aceito', () => { anotar('Mostrei os gastos.'); onPerguntar(`Últimos 20 gastos ${escopo === 'casal' ? 'do casal' : 'pessoais'} em ${c.nome}`) })}>Ver os gastos</Escuro>
            : <Escuro desligado={ocupado} onClick={() => void tocar('aceito', () => { anotar('Mostrei o saldo.'); onPerguntar('Quanto a gente se deve?') })}>Ver o saldo</Escuro>}
          <Claro desligado={ocupado} onClick={recusar}>Agora não</Claro>
        </div>
      )}
      {erro && <Erro>{erro}</Erro>}
    </section>
  )
}

/** O valor é sempre conferido antes de gravar */
function FormTeto({ abrir, nome, escopo, casal, mes, atual, sugerido, dentro, desligado, salvar, onSalvou, extra }: {
  abrir: string; nome: string; escopo: 'casal' | 'pessoal'; casal: boolean; mes: string; atual: number | null; sugerido: number
  /** Já está dentro de um cartão */
  dentro?: boolean
  desligado?: boolean
  salvar: (valor: number) => Promise<{ ok: unknown } | { erro: string }>
  onSalvou?: (texto: string) => void
  extra?: React.ReactNode
}) {
  const [aberto, setAberto] = useState(false)
  const [texto, setTexto] = useState(paraCampo(sugerido))
  const [erro, setErro] = useState<string | null>(null)
  const [feito, setFeito] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const travado = useRef(false)
  const form = useRef<HTMLFormElement>(null)
  // Senão o Salvar abre atrás da caixa de texto
  useEffect(() => { if (aberto) form.current?.scrollIntoView({ block: 'nearest' }) }, [aberto])
  const doCasal = escopo === 'casal'
  const quando = doCasal ? ` em ${nomeDoMes(mes, mes)}` : ''
  const rotulo = `${doCasal ? 'Teto' : 'Limite'} para ${nome}${quando}`

  if (feito) return <p role="status" className="flex items-center gap-2 text-base font-semibold" style={{ color: 'var(--ok)' }}><span className="shrink-0"><IconeCerto /></span>{feito}</p>
  if (!aberto) return <div className="flex flex-wrap gap-2"><Escuro desligado={desligado} onClick={() => setAberto(true)}>{abrir}</Escuro>{extra}</div>
  return (
    <form
      ref={form}
      className={dentro ? 'flex flex-col gap-3 border-t pt-3' : `${CARTAO} flex flex-col gap-3`}
      style={dentro ? { borderColor: 'var(--border)' } : CORES}
      onSubmit={async e => {
        e.preventDefault()
        const valor = valorValido(texto)
        if (travado.current) return
        if (!valor) return setErro('Escreva só o valor, como 260 ou 260,00.')
        travado.current = true
        setOcupado(true)
        const r = await salvar(valor)
        travado.current = false
        setOcupado(false)
        if ('erro' in r) return setErro(r.erro)
        const texto2 = `${maiuscula(doCasal ? 'teto' : 'limite')} de ${reais(valor)} para ${nome}${quando}.`
        onSalvou?.(texto2)
        setFeito(texto2)
      }}
    >
      <label className="text-base font-semibold">{rotulo} (R$)
        <CampoValor valor={texto} onMudar={t => { setTexto(t); setErro(null) }} className="mt-2 w-full font-normal" />
      </label>
      <Mudo>
        {doCasal ? `Vale para a categoria toda${casal ? ', e os dois veem' : ''}.` : 'Só você vê. Vale todo mês, até você mudar.'}
        {atual !== null && ` Hoje é ${reais(atual)}; este entra no lugar.`}
      </Mudo>
      {erro && <Erro>{erro}</Erro>}
      <div className="flex flex-wrap gap-2">
        <Escuro submeter desligado={ocupado}>{ocupado ? 'Salvando…' : 'Salvar'}</Escuro>
        <Claro desligado={ocupado} onClick={() => setAberto(false)}>Voltar</Claro>
      </div>
    </form>
  )
}
