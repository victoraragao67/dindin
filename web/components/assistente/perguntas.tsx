'use client'

import { useEffect, useRef, useState, type MutableRefObject } from 'react'
import { carregarRacha, PERSONAS, type ModuloRacha, type PersonaId } from '@/lib/agentes/registro'
import type { DadosCasca } from '@/lib/casca'
import { reais } from '@/lib/contas/agrupar'
import { marcarCancelado } from '@/lib/conversa/historico'
import { formatDate, todayBRTStr } from '@/lib/date'
import { paraCampo, textoQuantidade } from '@/lib/notinha'
import { destaque } from '@/lib/perguntas/calcular'
import type { Escopo } from '@/lib/captura/escopo'
import { refazer } from '@/lib/consultor/pedido'
import { continuar, VALE_MS } from '@/lib/perguntas/continuar'
import { perguntaPorRegra } from '@/lib/perguntas/entender'
import { FORA, fraseComparada, maiuscula, nomeDoMes as nomeDoMesEm, quemResponde, quemRespondeu, resumir } from '@/lib/perguntas/frases'
import { fraseDaCesta, porUnidade } from '@/lib/precos/frases'
import { parteDaCasa } from '@/lib/racha/dividir'
import type { Anterior, Comparado, GastoRecente, LinhaCategoria, Motivo, RespostaPergunta, Teto } from '@/lib/perguntas/tipos'
import { Assinatura } from './assinatura'
import { IconeCadeado, IconeCerto } from './icones'
import { Juizo } from './juizo'
import { CampoValor, CARTAO, Claro, CORES, Erro, Escuro, Linha, Mudo, pedir, SERIFA, Texto, valorValido } from './pecas'

/* Respostas às perguntas, num arquivo só carregado sob demanda (lib/agentes/registro.ts). */

/** Para o que o Juízo diz ao abrir (historico.tsx) */
export { Juizo, resumir }

type Tipo<T extends RespostaPergunta['tipo']> = Extract<RespostaPergunta, { tipo: T }>
type Estado = { ok: RespostaPergunta } | { erro: string }

/** Já respondidas nesta abertura: trocar de aba e voltar não pergunta de novo. */
const respondidas = new Map<string, RespostaPergunta>()

type Props = {
  id: string
  texto: string
  dados: DadosCasca
  /** O seletor da conversa: a visão do Juízo */
  escopo: Escopo
  /** Algo foi registrado ou cancelado: o saldo pode ter mudado */
  onMudou: () => void
  onPerguntar: (texto: string) => void
  /** Função e filtros da última resposta, para "e em novembro?". Só na memória */
  assunto: MutableRefObject<Assunto | null>
  /** Não puxa a tela se a pessoa estiver lendo o que veio antes */
  podeRolar: () => boolean
  onVerPrecos: () => void
  onResumo: (resumo: string, quem: PersonaId) => void
}

export type Assunto = { consulta: Anterior; em: number }

export function Resposta({ id, texto, dados, escopo, onMudou, onPerguntar, assunto, podeRolar, onVerPrecos, onResumo }: Props) {
  const caixa = useRef<HTMLDivElement>(null)
  const usuario = dados.eu.id
  const [estado, setEstado] = useState<Estado | null>(() => { const r = respondidas.get(id); return r ? { ok: r } : null })
  const [vez, setVez] = useState(0)
  const [visao] = useState(escopo)
  // O assunto de quando a pessoa perguntou, não o de agora
  const [anterior] = useState(() => (assunto.current && Date.now() - assunto.current.em < VALE_MS ? assunto.current.consulta : null))
  const entregar = useRef(onResumo)
  entregar.current = onResumo

  // Sabendo pela regra, já diz quem está olhando
  const [esperado] = useState(() => {
    const c = { texto, hoje: todayBRTStr(), categorias: dados.categorias, parceiro: dados.parceiro?.apelido ?? null, escopo }
    return quemResponde(perguntaPorRegra(c) ?? continuar(c, anterior))
  })

  useEffect(() => {
    if (respondidas.has(id)) return
    let vivo = true
    setEstado(null)
    void pedir<RespostaPergunta & { consulta?: Anterior }>({ acao: 'perguntar', usuario, texto, anterior, escopo: visao }).then(r => {
      if ('ok' in r) {
        respondidas.set(id, r.ok)
        if (r.ok.consulta) assunto.current = { consulta: r.ok.consulta, em: Date.now() }
      }
      if (vivo) setEstado(r)
    })
    return () => { vivo = false }
  }, [anterior, assunto, id, texto, usuario, vez, visao])

  // A resposta é mais alta que o "Pensando…": mostra desde o começo dela
  const chegou = !!estado
  const rolar = useRef(podeRolar)
  rolar.current = podeRolar
  useEffect(() => { if (chegou && rolar.current()) caixa.current?.scrollIntoView({ block: 'start' }) }, [chegou])

  const r = estado && 'ok' in estado ? estado.ok : null
  const doJuizo = !!r && quemRespondeu(r) === 'juizo'
  const eu = dados.eu
  const casal = !!dados.parceiro
  useEffect(() => { if (r) entregar.current(resumir(r, eu, todayBRTStr(), casal), quemRespondeu(r)) }, [casal, eu, r])
  const p = { dados, usuario, onMudou }
  return (
    <div ref={caixa} aria-live="polite" className="flex shrink-0 flex-col gap-3.5">
      {!estado && <p className="text-base motion-safe:animate-pulse" style={{ color: 'var(--muted)' }}>{esperado ? `${PERSONAS[esperado].nome} está olhando…` : 'Procurando…'}</p>}
      {estado && <Assinatura id={r ? quemRespondeu(r) : 'dindin'} />}
      {estado && 'erro' in estado && (
        <div>
          <Erro>{estado.erro}</Erro>
          <Texto onClick={() => setVez(v => v + 1)}>Tentar de novo</Texto>
        </div>
      )}
      {r && doJuizo && <Juizo r={r} dados={dados} onPerguntar={onPerguntar} />}
      {r?.tipo === 'saldo' && <Saldo inicial={r} {...p} />}
      {r?.tipo === 'meu' && <MeuMes r={r} />}
      {r?.tipo === 'casal' && <CasalMes r={r} />}
      {r?.tipo === 'itens' && <Itens r={r} {...p} />}
      {r?.tipo === 'ultimos' && <Ultimos r={r} {...p} />}
      {r?.tipo === 'a_receber' && <AReceber r={r} {...p} />}
      {r?.tipo === 'preco' && <Preco r={r} />}
      {r?.tipo === 'cesta' && <CestaMes r={r} />}
      {(r?.tipo === 'preco' || r?.tipo === 'cesta') && <div><Claro onClick={onVerPrecos}>Ver os preços</Claro></div>}
      {r?.tipo === 'explicar' && <p className="text-base [overflow-wrap:anywhere]">{r.texto}</p>}
      {r?.tipo === 'de_que' && <DeQue mes={r.mes} dados={dados} onPerguntar={onPerguntar} />}
      {r?.tipo === 'fora' && !doJuizo && <Fora motivo={r.motivo} dados={dados} casal={!!dados.parceiro} onPerguntar={onPerguntar} />}
    </div>
  )
}

const nomeDoMes = (mes: string) => nomeDoMesEm(mes, todayBRTStr())
const mesAnterior = (mes: string) => {
  const [a, m] = mes.split('-').map(Number)
  return new Date(Date.UTC(a, m - 2, 1)).toISOString().slice(0, 10)
}
/** Sem centavos, como no protótipo: serve para comparar */
const redondo = (centavos: number) => `R$\u00a0${Math.round(centavos / 100).toLocaleString('pt-BR')}`

const Numero = ({ children }: { children: React.ReactNode }) => (
  <p className="text-[40px] font-semibold leading-none tracking-tight" style={SERIFA}>{children}</p>
)
/** "E restaurante", sem "?": ainda é sobre a resposta de cima? */
export function continuaAssunto(texto: string, dados: DadosCasca, assunto: Assunto | null): boolean {
  if (!assunto || Date.now() - assunto.em >= VALE_MS || /^\s*é/i.test(texto.normalize('NFC'))) return false
  return !!continuar({ texto, hoje: todayBRTStr(), categorias: dados.categorias, parceiro: dados.parceiro?.apelido ?? null }, assunto.consulta)
}

/** "E por 300?", logo depois de uma conta do Juízo: refaz a conta, não é gasto */
export const refazConta = (texto: string, dados: DadosCasca, assunto: Assunto | null) =>
  !!assunto && Date.now() - assunto.em < VALE_MS && assunto.consulta.funcao === 'cabe' && !!refazer(texto, dados.categorias, assunto.consulta)

/* ── Saldo e PIX ────────────────────────────────────────────── */

type Acao = { dados: DadosCasca; usuario: string; onMudou: () => void }

function Saldo({ inicial, dados, usuario, onMudou }: Acao & { inicial: Tipo<'saldo'> }) {
  const [saldo, setSaldo] = useState(inicial)
  const [fase, setFase] = useState<'ver' | 'conferir'>('ver')
  const [texto, setTexto] = useState('')
  const [feito, setFeito] = useState<string | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const travado = useRef(false)
  const { divida, partes } = saldo
  const devo = divida?.devedorId === dados.eu.id
  const valor = valorValido(texto)
  const nome = (apelido: string) => (apelido === dados.eu.apelido ? 'você' : apelido)

  /** Um toque de cada vez: o estado do React só trava no próximo desenho */
  async function uma(f: () => Promise<void>) {
    if (travado.current) return
    travado.current = true
    setOcupado(true)
    setErro(null)
    await f()
    travado.current = false
    setOcupado(false)
  }

  const recalcular = () => uma(async () => {
    const r = await pedir<Tipo<'saldo'>>({ acao: 'saldo', usuario })
    if ('erro' in r) return setErro(r.erro)
    setSaldo(r.ok)
    if (!r.ok.divida) { setFase('ver'); return onMudou() }
    setTexto(paraCampo(r.ok.divida.valor))
    setFase('conferir')
  })

  const registrar = () => uma(async () => {
    if (!divida || !valor) return setErro('Escreva só o valor, como 92,50.')
    const r = await pedir({ acao: 'acertar', usuario, valor_centavos: valor, visto: { valor: divida.valor, devedorId: divida.devedorId } })
    if ('erro' in r) {
      setErro(r.erro)
      // Pode ter sido o próprio pedido, com a resposta perdida: mostra como está agora
      const agora = await pedir<Tipo<'saldo'>>({ acao: 'saldo', usuario })
      if ('ok' in agora && agora.ok.divida?.valor !== divida.valor) { setSaldo(agora.ok); setFase('ver'); onMudou() }
      return
    }
    setFeito(`Acerto registrado: ${reais(valor)}, de ${divida.devedorApelido} para ${divida.credorApelido}.`)
    onMudou()
  })

  if (feito) {
    return <p className={`${CARTAO} flex items-center gap-2 text-base font-semibold`} style={{ ...CORES, color: 'var(--ok)' }}><span className="shrink-0"><IconeCerto /></span>{feito}</p>
  }
  if (!divida) return <><p className="text-base">Ninguém deve nada: vocês estão quites.</p>{erro && <Erro>{erro}</Erro>}</>

  return (
    <section aria-label="Saldo do casal" className={`${CARTAO} flex flex-col gap-3`} style={CORES}>
      {fase === 'ver' ? (
        <>
          <p className="text-[15px]" style={{ color: 'var(--muted)' }}>{devo ? `Você deve para ${divida.credorApelido}` : `${divida.devedorApelido} deve para você`}</p>
          <Numero>{reais(divida.valor)}</Numero>
          {partes.length > 1 && (
            <dl className="space-y-3 border-t pt-3" style={{ borderColor: 'var(--border)' }}>
              {partes.map(x => <Linha key={x.nome} nome={x.nome} valor={`${reais(x.centavos)} para ${nome(x.credor)}`} />)}
            </dl>
          )}
          {erro && <Erro>{erro}</Erro>}
          <Escuro desligado={ocupado} onClick={() => void recalcular()}>{ocupado ? 'Conferindo o saldo…' : devo ? 'Já fiz o PIX' : 'Já recebi o PIX'}</Escuro>
        </>
      ) : (
        <form className="flex flex-col gap-3" onSubmit={e => { e.preventDefault(); void registrar() }}>
          <p className="text-base font-semibold">Registrar {valor ? reais(valor) : 'o PIX'} de {divida.devedorApelido} para {divida.credorApelido}, hoje?</p>
          <label className="text-sm">Valor (R$)
            <CampoValor valor={texto} onMudar={t => { setTexto(t); setErro(null) }} className="mt-1 w-full" />
          </label>
          {!!valor && valor > divida.valor && <p className="text-sm">É mais do que a dívida, que é de {reais(divida.valor)}.</p>}
          <Mudo>Só anota no DinDin; o PIX é feito no banco. Depois de registrar, não dá para desfazer por aqui.</Mudo>
          {erro && <Erro>{erro}</Erro>}
          <div className="flex flex-wrap gap-2">
            <Escuro submeter desligado={ocupado}>{ocupado ? 'Registrando…' : 'Registrar'}</Escuro>
            <Claro desligado={ocupado} onClick={() => { setErro(null); setFase('ver') }}>Voltar</Claro>
          </div>
        </form>
      )}
    </section>
  )
}

/** "Novembro de quê?" */
function DeQue({ mes, dados, onPerguntar }: { mes: string; dados: DadosCasca; onPerguntar: (texto: string) => void }) {
  const nome = nomeDoMes(mes)
  const mercado = dados.categorias.find(c => /^(?:super)?mercado$/i.test(c.nome))?.nome
  return (
    <>
      <p className="text-base">{maiuscula(nome)} de quê?</p>
      <div className="flex flex-wrap gap-2">
        {dados.parceiro && <Claro onClick={() => onPerguntar(`Quanto gastamos em ${nome}?`)}>Gasto do casal</Claro>}
        <Claro onClick={() => onPerguntar(`Quanto eu gastei em ${nome}?`)}>Meu gasto</Claro>
        <Claro onClick={() => onPerguntar(mercado ? `Quanto gastamos em ${mercado} em ${nome}?` : `O que compramos mais em ${nome}?`)}>Mercado</Claro>
      </div>
    </>
  )
}

const Comparacao = ({ mes, total, com }: { mes: string; total: number; com?: Comparado }) =>
  com ? <p className="text-base">{fraseComparada(mes, total, com, todayBRTStr())}</p> : null

/* ── Quanto foi gasto ───────────────────────────────────────── */

const Bola = ({ cor }: { cor: string }) => <span aria-hidden="true" className="h-3 w-3 shrink-0 rounded" style={{ background: cor }} />

function MeuMes({ r }: { r: Tipo<'meu'> }) {
  const onde = `${r.categoria ? `${r.categoria}, ` : ''}${nomeDoMes(r.mes)}`
  if (r.total === 0) return <p className="text-base">Não achei gasto seu em {onde}.</p>
  return (
    <section aria-label="Quanto você gastou" className={`${CARTAO} flex flex-col gap-3.5`} style={CORES}>
      <p className="text-[15px]" style={{ color: 'var(--muted)' }}>Seu custo em {onde}</p>
      <Numero>{reais(r.total)}</Numero>
      <Comparacao mes={r.mes} total={r.total} com={r.comparado} />
      {r.casal > 0 && r.pessoal > 0 && (
        <div aria-hidden="true" className="flex h-4 gap-1">
          <span className="rounded-[5px]" style={{ flex: r.casal, background: 'var(--acao)' }} />
          <span className="rounded-[5px]" style={{ flex: r.pessoal, background: 'var(--ink)' }} />
        </div>
      )}
      <dl className="space-y-3">
        <Linha nome={<><Bola cor="var(--acao)" />Sua parte no casal</>} valor={reais(r.casal)} />
        <Linha nome={<><Bola cor="var(--ink)" />Só seus</>} valor={reais(r.pessoal)} />
      </dl>
      {!r.categoria && <Categorias linhas={r.categorias} />}
      <Mudo>Inclui a sua parte das contas fixas já registradas e as parcelas deste mês.</Mudo>
    </section>
  )
}

function CasalMes({ r }: { r: Tipo<'casal'> }) {
  const onde = `${r.categoria ? `${r.categoria}, ` : ''}${nomeDoMes(r.mes)}`
  if (r.total === 0) return <p className="text-base">Não achei gasto do dia a dia do casal em {onde}. Contas fixas não entram nesta conta.</p>
  return (
    <section aria-label="Quanto o casal gastou" className={`${CARTAO} flex flex-col gap-3.5`} style={CORES}>
      <p className="text-[15px]" style={{ color: 'var(--muted)' }}>O casal em {onde}</p>
      <Numero>{reais(r.total)}</Numero>
      <Comparacao mes={r.mes} total={r.total} com={r.comparado} />
      {!r.categoria && <Categorias linhas={r.categorias} aberta />}
      <Mudo>Só gastos do dia a dia. Contas fixas não entram.</Mudo>
    </section>
  )
}

const POUCAS = 5
function Categorias({ linhas, aberta = false }: { linhas: LinhaCategoria[]; aberta?: boolean }) {
  const [mostrar, setMostrar] = useState(aberta ? POUCAS : 0)
  if (linhas.length < 2) return null
  const maior = linhas[0].centavos
  return (
    <>
      {mostrar > 0 && (
        <ul aria-label="Por categoria" className="space-y-3 text-sm">
          {linhas.slice(0, mostrar).map(l => <Barra key={l.nome} nome={l.nome} parte={l.centavos / maior} valor={redondo(l.centavos)} />)}
        </ul>
      )}
      {mostrar < linhas.length && (
        <div><Texto onClick={() => setMostrar(linhas.length)}>{mostrar ? `Ver as ${linhas.length} categorias` : 'Ver por categoria'}</Texto></div>
      )}
    </>
  )
}

function Barra({ nome, parte, valor, forte, extra }: { nome: string; parte: number; valor: string; forte?: boolean; extra?: React.ReactNode }) {
  return (
    <li className="flex items-center gap-2.5">
      <span className="w-[84px] shrink-0 [overflow-wrap:anywhere]">{nome}</span>
      <span aria-hidden="true" className="h-3.5 min-w-0 flex-1">
        <span className="block h-full min-w-[3px] rounded" style={{ width: `${parte * 100}%`, background: forte ? '#B4513A' : '#A9BFA9' }} />
      </span>
      <span className="w-[62px] shrink-0 text-right">{valor}</span>
      {extra}
    </li>
  )
}

/* ── Itens das notinhas ─────────────────────────────────────── */

function Itens({ r, usuario, dados }: Acao & { r: Tipo<'itens'> }) {
  const [vendo, setVendo] = useState(false)
  const mes = nomeDoMes(r.mes)
  if (r.notinhas === 0) {
    return <p className="text-base">Não achei notinha do casal em {mes}. Fotografe as próximas e eu digo o que pesou mais.</p>
  }
  const anterior = nomeDoMes(mesAnterior(r.mes))
  const compara = r.grupos[0].diferenca !== null
  const d = destaque(r.grupos)!
  const maior = r.grupos[0].centavos || 1
  const verbo = d.plural ? ['puxaram', 'pesaram'] : ['puxou', 'pesou']
  return (
    <>
      <p className="text-[27px] font-semibold leading-tight tracking-tight" style={SERIFA}>
        {d.subiu !== null ? `${d.grupo} ${verbo[0]} a conta: ${redondo(d.subiu)} a mais que em ${anterior}.` : `${d.grupo} ${verbo[1]} mais em ${mes}: ${redondo(maior)}.`}
      </p>
      <section aria-label="Compras por grupo" className={`${CARTAO} flex flex-col gap-3.5`} style={CORES}>
        <div className="flex justify-between gap-3 text-base font-semibold"><span>Notinhas de {mes}</span><span>{redondo(r.total)}</span></div>
        <ul className="space-y-3 text-sm">
          {r.grupos.map(g => (
            <Barra
              key={g.grupo} nome={g.grupo} parte={g.centavos / maior} valor={redondo(g.centavos)} forte={g.grupo === d.grupo}
              extra={g.diferenca !== null && <Diferenca centavos={g.diferenca} />}
            />
          ))}
        </ul>
        <Mudo>
          De {r.notinhas === 1 ? '1 notinha' : `${r.notinhas} notinhas`} do casal.
          {r.rachada && ' Das compras rachadas, conta só a parte de casa.'}
          {compara && ` Última coluna: diferença em reais para ${anterior}${r.mes.slice(0, 7) === todayBRTStr().slice(0, 7) ? ', com o mês ainda em andamento' : ''}.`}
        </Mudo>
        {vendo && (
          <ul aria-label="Itens" className="border-t" style={{ borderColor: 'var(--border)' }}>
            {r.itens.map(i => (
              <li key={`${i.nome}|${i.unidade}`} className="flex justify-between gap-4 border-b py-2.5 text-base" style={{ borderColor: 'var(--border)' }}>
                <span className="min-w-0 [overflow-wrap:anywhere]">{i.nome} <span className="text-sm" style={{ color: 'var(--muted)' }}>{textoQuantidade(i)}</span></span>
                <span className="shrink-0">{reais(i.centavos)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
      <div className="flex flex-wrap items-center gap-2">
        {r.teto && <CriarTeto teto={r.teto} usuario={usuario} casal={!!dados.parceiro} />}
        <Claro onClick={() => setVendo(v => !v)}>{vendo ? 'Esconder itens' : 'Ver itens'}</Claro>
      </div>
    </>
  )
}

function Diferenca({ centavos }: { centavos: number }) {
  const n = Math.round(centavos / 100)
  return (
    <span
      className={`w-[52px] shrink-0 text-right ${n ? 'font-bold' : ''}`}
      style={{ color: n > 0 ? 'var(--erro)' : n < 0 ? 'var(--ok)' : undefined }}
      aria-label={n === 0 ? 'igual' : `${Math.abs(n)} reais a ${n > 0 ? 'mais' : 'menos'}`}
    >{n === 0 ? '0' : `${n > 0 ? '+' : '−'} ${Math.abs(n).toLocaleString('pt-BR')}`}</span>
  )
}

/** A meta é por categoria; por grupo de itens ainda não existe */
function CriarTeto({ teto, usuario, casal }: { teto: Teto; usuario: string; casal: boolean }) {
  const [aberto, setAberto] = useState(false)
  const [texto, setTexto] = useState(paraCampo(teto.sugerido))
  const [erro, setErro] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const [feito, setFeito] = useState<string | null>(null)
  const mes = nomeDoMes(teto.mes)
  const verbo = teto.atual === null ? 'Criar' : 'Mudar'

  if (feito) return <p className="flex w-full items-center gap-2 text-base font-semibold" style={{ color: 'var(--ok)' }}><IconeCerto />{feito}</p>
  if (!aberto) return <Escuro onClick={() => setAberto(true)}>{verbo} teto para {teto.nome}</Escuro>
  return (
    <form
      className={`${CARTAO} flex w-full flex-col gap-3`}
      style={CORES}
      onSubmit={async e => {
        e.preventDefault()
        const valor = valorValido(texto)
        if (ocupado) return
        if (!valor) return setErro('Escreva só o valor, como 260 ou 260,00.')
        setOcupado(true)
        const r = await pedir({ acao: 'teto', usuario, categoria_id: teto.categoria_id, valor_centavos: valor, mes: teto.mes })
        setOcupado(false)
        if ('erro' in r) setErro(r.erro)
        else setFeito(`Teto de ${reais(valor)} para ${teto.nome} em ${mes}.`)
      }}
    >
      <label className="text-base font-semibold">Teto para {teto.nome} em {mes} (R$)
        <CampoValor valor={texto} onMudar={t => { setTexto(t); setErro(null) }} className="mt-2 w-full font-normal" />
      </label>
      <Mudo>
        Vale para a categoria toda{casal ? ', e os dois veem' : ''}.{teto.atual !== null && ` Hoje o teto de ${mes} é ${reais(teto.atual)}; este entra no lugar.`}
      </Mudo>
      {erro && <Erro>{erro}</Erro>}
      <div className="flex flex-wrap gap-2">
        <Escuro submeter desligado={ocupado}>{ocupado ? 'Salvando…' : `${verbo} teto`}</Escuro>
        <Claro desligado={ocupado} onClick={() => setAberto(false)}>Voltar</Claro>
      </div>
    </form>
  )
}

/* ── Racha com amigos ───────────────────────────────────────── */

/** Outro arquivo sob demanda: só quando a resposta precisa dele */
function useRacha(precisa: boolean): ModuloRacha | null {
  const [modulo, setModulo] = useState<ModuloRacha | null>(null)
  useEffect(() => { if (precisa) carregarRacha().then(setModulo).catch(() => {}) }, [precisa])
  return modulo
}

function AReceber({ r, dados, onMudou }: Acao & { r: Tipo<'a_receber'> }) {
  const [rachas, setRachas] = useState(r.rachas)
  const racha = useRacha(true)
  if (!racha) return null
  return (
    <racha.QuemDeve
      rachas={rachas} dados={dados}
      onRacha={(id, novo) => {
        // Também na resposta guardada: trocar de aba e voltar mostra como ficou
        r.rachas = rachas.flatMap(x => (x.id !== id ? [x] : novo ? [novo] : []))
        setRachas(r.rachas)
        onMudou()
      }}
    />
  )
}

/* ── Últimos gastos ─────────────────────────────────────────── */

function Ultimos({ r, usuario, dados, onMudou }: Acao & { r: Tipo<'ultimos'> }) {
  if (r.gastos.length === 0) return <p className="text-base">Não achei gasto registrado.</p>
  return (
    <section aria-label="Últimos gastos" className={CARTAO} style={CORES}>
      <h2 className="pb-1 text-base font-semibold">{r.gastos.length === 1 ? 'Último gasto' : `Últimos ${r.gastos.length} gastos`}</h2>
      <ul>{r.gastos.map(g => <Recente key={g.id} gasto={g} usuario={usuario} dados={dados} onMudou={onMudou} />)}</ul>
    </section>
  )
}

/** Cancelados nesta abertura, para a linha continuar certa ao trocar de aba */
const cancelados = new Set<string>()

function Recente({ gasto: g, usuario, dados, onMudou }: Acao & { gasto: GastoRecente }) {
  const [cancelado, setCancelado] = useState(cancelados.has(g.id))
  const [erro, setErro] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const [rachando, setRachando] = useState(false)
  const [, setVez] = useState(0)
  const racha = useRacha(rachando)
  const rachavel = g.racha !== undefined && g.parcelas === 1 && !g.fixa && !cancelado
  const nome = g.descricao || g.categoria

  async function mudar() {
    setOcupado(true)
    setErro(null)
    const r = await pedir({ acao: 'cancelar', usuario, id: g.id, escopo: g.escopo, cancelado: !cancelado })
    setOcupado(false)
    if ('erro' in r) return setErro(r.erro)
    if (cancelado) cancelados.delete(g.id); else cancelados.add(g.id)
    setCancelado(!cancelado)
    if (g.captura_id) void marcarCancelado(usuario, g.captura_id, !cancelado)
    if (g.escopo === 'casal') onMudou()
  }

  return (
    <li className="border-t py-2.5" style={{ borderColor: 'var(--border)' }}>
      <div className="flex justify-between gap-3 text-base">
        <span className={`min-w-0 font-semibold [overflow-wrap:anywhere] ${cancelado ? 'line-through' : ''}`}>{nome}</span>
        <span className={`shrink-0 font-semibold ${cancelado ? 'line-through' : ''}`}>{reais(g.centavos)}</span>
      </div>
      <div className="flex items-center justify-between gap-3">
        <p className="flex min-w-0 flex-wrap items-center gap-x-1.5 text-sm" style={{ color: 'var(--muted)' }}>
          {cancelado ? 'Cancelado' : (
            <>
              {g.escopo === 'pessoal' && <><IconeCadeado /><span>Só meu ·</span></>}
              {[
                formatDate(new Date(`${g.data}T12:00:00-03:00`)), nome !== g.categoria && g.categoria, g.parcelas > 1 && `${g.parcelas}x`,
                g.fixa && 'conta fixa', g.racha && `rachado de ${reais(g.racha.total)}`, g.pagador && `${g.pagador} pagou`,
              ].filter(Boolean).join(' · ')}
            </>
          )}
        </p>
        {rachavel && !rachando && <Texto rotulo={`${g.racha ? 'Ver racha de' : 'Rachar'} ${nome}, ${reais(g.centavos)}`} onClick={() => setRachando(true)}>{g.racha ? 'Ver racha' : 'Rachar'}</Texto>}
        <Texto desligado={ocupado} rotulo={`${cancelado ? 'Desfazer cancelamento de' : 'Cancelar'} ${nome}, ${reais(g.centavos)}`} onClick={() => void mudar()}>
          {cancelado ? 'Desfazer' : 'Cancelar'}
        </Texto>
      </div>
      {erro && <Erro>{erro}</Erro>}
      {rachando && rachavel && racha && (
        <racha.RacharRecente
          id={g.id} rachaId={g.racha?.id ?? null} texto={g.descricao ?? ''} dados={dados}
          gasto={{ total: g.centavos, escopo: g.escopo, pagador_id: g.pagador_id ?? usuario, divisao: g.divisao ?? '50_50' }}
          onFechar={() => setRachando(false)}
          onRacha={r => {
            // Na resposta guardada, como o cancelamento: a linha continua certa ao trocar de aba
            g.centavos = r ? parteDaCasa(r) : g.racha?.total ?? g.centavos
            g.racha = r && { id: r.id, total: r.total }
            setVez(v => v + 1)
            onMudou()
          }}
        />
      )}
    </li>
  )
}

/* ── Preços das notinhas ─────────────────────────────────────── */

const quando = (d: string) => formatDate(new Date(`${d}T12:00:00-03:00`)).replace(/^\d/, 'em $&')

function Preco({ r }: { r: Tipo<'preco'> }) {
  if (!r.achados.length) return <p className="text-base">Não achei “{r.nome}” nas suas notinhas. Só sei o preço do que você fotografou.</p>
  return (
    <section aria-label={`Preço de ${r.nome}`} className={`${CARTAO} flex flex-col gap-4`} style={CORES}>
      {r.achados.map(a => (
        <div key={`${a.escopo}|${a.nome}|${a.unidade}`} className="space-y-1.5">
          <p className="flex items-center gap-1.5 text-[15px] [overflow-wrap:anywhere]" style={{ color: 'var(--muted)' }}>
            {a.escopo === 'pessoal' && <><IconeCadeado />Só meu ·</>} {a.nome}
          </p>
          <Numero>{reais(a.preco)}<span className="text-lg">{porUnidade(a.unidade)}</span></Numero>
          <Mudo>{a.loja}, {quando(a.dia)}.</Mudo>
          {a.antes && (
            <p className="text-base">
              {a.antes.pct === 0 ? 'O mesmo preço de' : `${a.antes.pct > 0 ? 'Subiu' : 'Caiu'} ${Math.abs(a.antes.pct)}%: era ${reais(a.antes.antes)}`} {quando(a.antes.diaAntes)}.
            </p>
          )}
          {a.conferir && <p className="text-base">Mudou mais de 3 vezes desde a compra anterior. Pode ser erro de leitura: confira na notinha.</p>}
        </div>
      ))}
    </section>
  )
}

function CestaMes({ r }: { r: Tipo<'cesta'> }) {
  if (!r.cesta) return <p className="text-base">Ainda não dá para comparar a cesta. Preciso de 5 itens iguais em notinhas de dois meses seguidos.</p>
  return (
    <section aria-label="Cesta do mês" className={`${CARTAO} flex flex-col gap-3`} style={CORES}>
      <p className="text-[22px] font-semibold leading-tight tracking-tight" style={SERIFA}>{fraseDaCesta(r.cesta, todayBRTStr())}</p>
      <dl className="space-y-3">
        <Linha nome={nomeDoMes(r.cesta.anterior)} valor={reais(r.cesta.antes)} />
        <Linha nome={nomeDoMes(r.cesta.mes)} valor={reais(r.cesta.agora)} />
      </dl>
      <Mudo>Comparei os {r.cesta.itens} itens comprados nos dois meses, pelas notinhas do casal.</Mudo>
    </section>
  )
}

/* ── Fora da lista ──────────────────────────────────────────── */

function Fora({ motivo, dados, casal, onPerguntar }: { motivo: Motivo; dados: DadosCasca; casal: boolean; onPerguntar: (texto: string) => void }) {
  const sei = [
    ...(casal ? ['Quanto a gente se deve?'] : []),
    ...(dados.aReceber ? ['Quem me deve?'] : []),
    'Quanto eu gastei este mês?', 'Quanto gastamos no mês passado?', 'O que compramos mais este mês?', 'Meus últimos gastos',
  ]
  return (
    <>
      <p className="text-base">{FORA[motivo]} Posso responder:</p>
      <div className="flex flex-col items-start gap-2">
        {sei.map(p => <Claro key={p} onClick={() => onPerguntar(p)}>{p}</Claro>)}
      </div>
    </>
  )
}
