'use client'

import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { entrada, type Entrada as TipoEntrada, type Fato } from '@/lib/agentes/entradas'
import { carregarPerguntas, type ModuloPerguntas, type PersonaId } from '@/lib/agentes/registro'
import type { Escopo } from '@/lib/captura/escopo'
import { apresentacao, respostaDoPapo } from '@/lib/agentes/textos'
import { lerCartao } from '@/lib/cartao'
import { CHAVE_CONVERSA, type DadosCasca } from '@/lib/casca'
import {
  anotarVista, apagarConversa, diaDe, guardarLinhas, lerLinhas, lerVistas, ouvirCancelados, quandoFoi, rotuloDia, tirarLinha, type Linha,
} from '@/lib/conversa/historico'
import { chaveConta, diaPorExtenso, reais } from '@/lib/contas/agrupar'
import { lerRegistros, ouvirRegistros, type Registro } from '@/lib/contas/estado'
import { todayBRTStr } from '@/lib/date'
import { chamar, type ItemFila } from '@/lib/fila-local'
import { visiveis } from '@/lib/mercado/lista'
import { guardarLista, ouvirLista, sincronizarLista } from '@/lib/mercado/sincronizar'
import { formatCurrency } from '@/lib/money'
import type { RespostaPergunta, Variacao } from '@/lib/perguntas/tipos'
import { Assinatura } from './assinatura'
import type { Fala } from './fala'
import { IconeCadeado } from './icones'
import { Claro, Escuro, Texto } from './pecas'

/* O que vem depois da primeira pintura, num arquivo só (lib/agentes/registro.ts):
   a conversa de antes, as apresentações, a conversa solta e as entradas. */

const POR_VEZ = 30

/* ── O que vira linha ───────────────────────────────────────── */

function linhaDoGasto(i: ItemFila, dados: DadosCasca): Linha {
  const c = lerCartao(i, dados)
  const dia = c.lido.data_compra === diaDe(i.criadoEm) ? '' : `, ${diaPorExtenso(c.lido.data_compra)}`
  const gasto = `${c.valor === null ? '' : `${formatCurrency(c.valor)}. `}${c.categoria?.nome ?? 'Gasto'}${dia}`
  return {
    id: i.id, usuario: dados.eu.id, em: i.criadoEm, quem: 'dindin', tipo: 'gasto', escopo: i.escopo, grupo: i.grupo,
    // O que o outro anotou não é fala desta pessoa
    texto: i.autor && i.autor !== dados.eu.id ? '' : i.mensagem,
    resumo: i.feito === 'confirmada' ? `${gasto}. Registrado.`
      : i.feito === 'desfeita' ? `${gasto}. Cancelado.`
      : i.parecida ? 'Era a mesma compra. Não registrei de novo.' : 'Descartado. Nada foi registrado.',
  }
}

const linhaDaFala = (f: Fala, usuario: string): Linha => ({
  id: f.id, usuario, em: f.em, quem: f.quem ?? (f.tipo === 'lista' ? 'xepa' : 'dindin'), escopo: 'casal', texto: f.texto,
  tipo: ['pergunta', 'falta_lista', 'falta_contas'].includes(f.tipo) ? 'pergunta' : 'resposta',
  resumo: f.tipo === 'lista' ? (f.desfeita ? 'Tirei da lista.' : textoDaLista(f)) : f.resumo ?? '',
})
const textoDaLista = ({ novos = [], repetidos = [] }: Fala) => [
  novos.length > 0 && `Na lista: ${novos.map(n => n.nome).join(', ')}.`,
  repetidos.length > 0 && `Já na lista: ${repetidos.join(', ')}.`,
].filter(Boolean).join(' ')

const idDaConta = (r: Registro) => `conta-${chaveConta(r.conta)}`
function linhaDaConta(r: Registro, usuario: string): Linha[] {
  const { descricao } = r.conta
  const s = r.situacao
  const resumo = s.fase === 'registrada' ? `${descricao}, ${reais(s.valor)}. Registrada.`
    : s.fase === 'ja-registrada' ? `${descricao} já estava registrada.`
    : s.fase === 'adiada' ? `${descricao}: ficou para o dia seguinte.`
    : s.fase === 'pulada' ? `${descricao}: não teve no mês.` : null
  return resumo ? [{ id: idDaConta(r), usuario, em: Date.now(), quem: 'boleto', tipo: 'resposta', texto: '', escopo: 'casal', resumo }] : []
}

/* ── A conversa de antes ────────────────────────────────────── */

type Props = {
  dados: DadosCasca
  /** Na tela agora: quem desenha estes é a fila, nunca o histórico */
  itens: ItemFila[]
  /** Resolvidos na abertura passada, que acabaram de sair da fila */
  idos: ItemFila[]
  falas: Fala[]
  caixa: RefObject<HTMLElement>
  /** Abaixo do saldo: onde fica "Ver conversa anterior" */
  lugar: RefObject<HTMLElement>
  onRepetir: (texto: string) => void
  onApagou: () => void
}

export function Historico({ dados, itens, idos, falas, caixa, lugar, onRepetir, onApagou }: Props) {
  const usuario = dados.eu.id
  const [linhas, setLinhas] = useState<Linha[]>([])
  const [lido, setLido] = useState(false)
  const [quantas, setQuantas] = useState(POR_VEZ)
  const [apagando, setApagando] = useState(false)
  const hoje = todayBRTStr()

  // Entra por cima sem mexer no que a pessoa está vendo, também quando um gasto sai da fila e vem para cá.
  // A confirmação de apagar é a exceção: foi pedida ali, tem de ficar à vista.
  const secao = useRef<HTMLElement>(null)
  const antes = useRef({ altura: 0, apagando })
  useLayoutEffect(() => {
    const c = caixa.current
    const altura = secao.current?.offsetHeight ?? 0
    const cresceu = antes.current.apagando === apagando || !altura ? altura - antes.current.altura : 0
    antes.current = { altura, apagando }
    if (c && cresceu) c.scrollTop += cresceu
  })

  const atuais = useRef(dados)
  atuais.current = dados
  useEffect(() => {
    let vivo = true
    setLinhas([])
    void guardarLinhas(idos.filter(i => i.usuario === usuario).map(i => linhaDoGasto(i, atuais.current)))
      .then(() => lerLinhas(usuario, Date.now()))
      .then(l => { if (vivo) { setLinhas(l); setLido(true) } })
    return () => { vivo = false }
  }, [idos, usuario])

  useEffect(() => ouvirCancelados((id, cancelado) => setLinhas(l => l.map(x => (x.id === id ? { ...x, cancelado } : x)))), [])

  useEffect(() => {
    void guardarLinhas([
      ...itens.filter(i => i.feito && i.usuario === usuario).map(i => linhaDoGasto(i, atuais.current)),
      ...falas.filter(f => f.agente === 'dindin' && f.texto && (f.resumo || f.tipo === 'lista')).map(f => linhaDaFala(f, usuario)),
    ])
  }, [falas, itens, usuario])

  // Contas respondidas nesta abertura; desfazer tira a linha
  const mapa = useSyncExternalStore(ouvirRegistros, lerRegistros, lerRegistros)
  const contas = useRef(new Set<string>())
  useEffect(() => {
    const feitas = Array.from(mapa.values()).flatMap(r => linhaDaConta(r, usuario))
    const agora = new Set(feitas.map(l => l.id))
    contas.current.forEach(id => { if (!agora.has(id)) void tirarLinha(usuario, id) })
    contas.current = agora
    void guardarLinhas(feitas)
  }, [mapa, usuario])

  const naTela = new Set([
    ...itens.flatMap(i => [i.id, `entrada-${i.grupo}`]), ...falas.map(f => f.id), ...Array.from(mapa.values()).map(idDaConta), ...(aoAbrir ? [aoAbrir.id] : []),
  ])
  const antigas = linhas.filter(l => !naTela.has(l.id))
  const tem = antigas.length > 0
  useEffect(() => {
    if (!lido) return
    try { if (tem) localStorage.setItem(CHAVE_CONVERSA, usuario); else localStorage.removeItem(CHAVE_CONVERSA) } catch {}
  }, [lido, tem, usuario])
  const ultima = useRef<HTMLDivElement>(null)
  if (!tem) return null
  const mostradas = antigas.slice(-quantas)

  return (<>
    {lugar.current && createPortal(
      <Texto onClick={() => { ultima.current?.scrollIntoView({ block: 'center' }); ultima.current?.focus({ preventScroll: true }) }}>Ver conversa anterior</Texto>,
      lugar.current,
    )}
    <section ref={secao} aria-label="Conversa anterior" className="flex shrink-0 flex-col gap-4 pb-4">
      <div className="flex flex-wrap items-center justify-center gap-x-5">
        {antigas.length > quantas && <Texto onClick={() => setQuantas(q => q + POR_VEZ)}>Ver anteriores</Texto>}
        {!apagando && <Texto onClick={() => setApagando(true)}>Apagar conversa</Texto>}
      </div>
      {apagando && (
        <div role="group" aria-label="Apagar conversa" className="space-y-3 text-center">
          <p role="status" className="text-base">Some só deste iPhone. Seus gastos continuam registrados.</p>
          <div className="flex justify-center gap-2">
            <Escuro onClick={() => void apagarConversa(usuario, Date.now()).then(() => { setLinhas([]); setApagando(false); onApagou() })}>Apagar</Escuro>
            <Claro onClick={() => setApagando(false)}>Voltar</Claro>
          </div>
        </div>
      )}
      {mostradas.map((l, k) => {
        const antes = mostradas[k - 1]
        const outroDia = !antes || diaDe(antes.em) !== diaDe(l.em)
        const balao = !!l.texto && (outroDia || !l.grupo || antes.grupo !== l.grupo)
        return (
          <div key={l.id} ref={k === mostradas.length - 1 ? ultima : undefined} tabIndex={k === mostradas.length - 1 ? -1 : undefined} className="flex flex-col gap-3 outline-none">
            {outroDia && <h2 className="self-center py-1 text-sm font-semibold" style={{ color: 'var(--muted)' }}>{rotuloDia(l.em, hoje)}</h2>}
            {balao && (
              <p className="max-w-[280px] self-end rounded-[20px] rounded-br-md px-4 py-3 text-base text-white [overflow-wrap:anywhere]" style={{ background: 'var(--acao)' }}>{l.texto}</p>
            )}
            {(balao || outroDia || antes.quem !== l.quem) && <Assinatura id={l.quem} />}
            <div>
              <p className={`text-base [overflow-wrap:anywhere] ${l.cancelado ? 'line-through' : ''}`}>{l.resumo}</p>
              <p className="flex flex-wrap items-center gap-x-1.5 text-sm" style={{ color: 'var(--muted)' }}>
                {l.escopo === 'pessoal' && <><IconeCadeado />Só meu ·</>}
                {l.cancelado && 'Cancelado ·'} {quandoFoi(l.em, hoje)}
              </p>
              {l.tipo === 'pergunta' && <Texto rotulo={`Ver agora: ${l.texto}`} onClick={() => onRepetir(l.texto)}>Ver agora</Texto>}
            </div>
          </div>
        )
      })}
    </section>
  </>)
}

/* ── Apresentações e conversa solta ─────────────────────────── */

export function Apresentacoes({ quem, casal, onDizer, onResumo }: {
  quem: PersonaId[]
  casal: boolean
  onDizer: (texto: string) => void
  onResumo: (resumo: string, quem: PersonaId) => void
}) {
  const resumo = quem.map(id => apresentacao(id, casal).texto).join(' ')
  useResumo(resumo, quem[0], onResumo)
  return (
    <div role="status" className="flex flex-col gap-5">
      {quem.map(id => {
        const { texto, exemplos } = apresentacao(id, casal)
        return (
          <div key={id} className="flex flex-col gap-2">
            <Assinatura id={id} />
            <p className="text-base">{texto}</p>
            <div className="flex flex-wrap gap-2">{exemplos.map(e => <Claro key={e} onClick={() => onDizer(e)}>{e}</Claro>)}</div>
          </div>
        )
      })}
    </div>
  )
}

export function Papo({ texto, onResumo }: { texto: string; onResumo: (resumo: string, quem: PersonaId) => void }) {
  const resposta = respostaDoPapo(texto)
  useResumo(resposta, 'dindin', onResumo)
  return <p role="status" className="text-base">{resposta}</p>
}

/** Entrega à conversa o que foi respondido, uma vez por texto */
function useResumo(resumo: string, quem: PersonaId, onResumo: (resumo: string, quem: PersonaId) => void) {
  const avisar = useRef(onResumo)
  avisar.current = onResumo
  useEffect(() => avisar.current(resumo, quem), [quem, resumo])
}

/* ── Entradas ───────────────────────────────────────────────── */

/** Quantos itens faltam comprar, sempre que a lista mudar. Devolve como parar. */
export function vigiarLista(usuario: string, onMudou: (n: number) => void): () => void {
  let vivo = true
  const ler = () => void guardarLista(usuario, l => l)
    .then(l => { if (vivo) onMudou(visiveis(l).filter(i => i.status === 'falta').length) }).catch(() => {})
  ler()
  const parar = ouvirLista(ler)
  void sincronizarLista(usuario, 'mudancas').catch(() => {})
  return () => { vivo = false; parar() }
}

/** Uma vez por mensagem, nesta abertura: trocar de tela e voltar não decide de novo */
const decididas = new Map<string, TipoEntrada | null>()
/** Gastos de "Terminei a compra": ali a lista já foi conferida */
const daLista = new Set<string>()
const variou = new Map<string, Variacao[]>()

type PropsEntrada = {
  /** Os gastos de uma mensagem */
  itens: ItemFila[]
  dados: DadosCasca
  naLista: number
  /** Há outro cartão esperando resposta */
  esperando: boolean
  onTela: (id: 'mercado' | 'precos') => void
  onApareceu: () => void
}

export function Entrada({ itens, dados, naLista, esperando, onTela, onApareceu }: PropsEntrada) {
  const usuario = dados.eu.id
  const { grupo } = itens[0]
  const [, setVez] = useState(0)
  const [calada, setCalada] = useState(false)
  for (const i of itens) if (i.compra) daLista.add(i.id)

  // Enquanto a pessoa confere o cartão, descobre o que subiu. Se não chegar a tempo, não há entrada.
  const nota = itens.find(i => i.escopo === 'casal' && i.enviado && i.itens.length && !i.feito)?.id
  useEffect(() => {
    if (!nota || variou.has(nota)) return
    void chamar<Variacao[]>('/api/perguntar', { acao: 'precos', usuario, captura_id: nota }).then(r => { if ('ok' in r) variou.set(nota, r.ok) })
  }, [nota, usuario])

  const terminou = itens.every(i => i.feito && !i.compra)
  const avisar = useRef(onApareceu)
  avisar.current = onApareceu
  const agora = useRef({ dados, itens, naLista, esperando })
  agora.current = { dados, itens, naLista, esperando }
  useEffect(() => {
    if (!terminou || decididas.has(grupo)) return
    decididas.set(grupo, null)
    const { dados, itens, naLista, esperando } = agora.current
    if (esperando) return
    const fatos = itens.filter(i => i.feito === 'confirmada' && !daLista.has(i.id)).map((i): Fato => ({
      escopo: i.escopo, categoria: lerCartao(i, dados).categoria?.nome ?? '', notinha: i.itens.length > 0, variacoes: variou.get(i.id) ?? [], teto: i.teto,
    }))
    if (!fatos.length) return
    const hoje = todayBRTStr()
    void lerVistas(usuario).then(vistas => {
      const e = entrada(fatos, { naLista, hoje, vistas })
      if (!e) return
      decididas.set(grupo, e)
      setVez(v => v + 1)
      void anotarVista(usuario, 'vistas', e.chave, hoje)
      void guardarLinhas([{ id: `entrada-${grupo}`, usuario, em: Date.now(), quem: e.quem, tipo: 'entrada', texto: '', escopo: 'casal', resumo: e.texto }])
    })
  }, [grupo, terminou, usuario])

  const e = decididas.get(grupo)
  const visivel = !!e && !calada && itens.some(i => i.feito === 'confirmada')
  useEffect(() => { if (visivel) avisar.current() }, [visivel])
  if (!visivel) return null
  return (
    <div role="status" className="flex flex-col gap-2 pt-1">
      <Assinatura id={e.quem} />
      <p className="text-base [overflow-wrap:anywhere]">{e.texto}</p>
      {e.tipo !== 'teto' && <div className="flex flex-wrap gap-2">
        {e.tipo === 'subiu' ? <Escuro onClick={() => onTela('precos')}>Ver os preços</Escuro> : (
          <>
            <Escuro onClick={() => onTela('mercado')}>Conferir a lista</Escuro>
            <Claro onClick={() => { setCalada(true); decididas.set(grupo, null); void anotarVista(usuario, 'caladas', e.tipo, todayBRTStr()) }}>Agora não</Claro>
          </>
        )}
      </div>}
    </div>
  )
}

/* ── O Juízo, ao abrir ──────────────────────────────────────── */

type AoAbrir = { id: string; usuario: string; r: RespostaPergunta }
/** Uma vez por abertura. Fica guardado: trocar de tela e voltar mostra o mesmo. */
let aoAbrir: AoAbrir | null = null
let perguntou: string | null = null

/** Fechamento do mês, do dia 1 ao 5, ou o conselho do mês. Cada um aparece uma vez. */
export function Abertura({ dados, escopo, livre, onPerguntar }: {
  dados: DadosCasca
  escopo: Escopo
  /** Nada esperando resposta, e a conversa ainda não começou */
  livre: boolean
  onPerguntar: (texto: string) => void
}) {
  const usuario = dados.eu.id
  const [juizo, setJuizo] = useState<ModuloPerguntas | null>(null)
  const [achado, setAchado] = useState(aoAbrir?.usuario === usuario ? aoAbrir : null)
  const casal = useRef(!!dados.parceiro)
  casal.current = !!dados.parceiro
  const eu = useRef(dados.eu)
  eu.current = dados.eu
  const agora = useRef(livre)
  agora.current = livre

  useEffect(() => {
    if (!livre || perguntou === usuario) return
    perguntou = usuario
    const hoje = todayBRTStr()
    const doMes = `fechamento:${hoje.slice(0, 7)}`
    void (async () => {
      const { vistas } = await lerVistas(usuario)
      const x = await chamar<RespostaPergunta | null>('/api/perguntar', { acao: 'abrir', usuario, escopo, viu_fechamento: !!vistas[doMes] })
      // Sem internet, fica para a próxima vez. A pessoa já começou a escrever: não entra por cima
      if (!('ok' in x)) { perguntou = null; return }
      const r = x.ok
      const m = r && await carregarPerguntas()
      if (!r || !m || !agora.current || eu.current.id !== usuario) return
      const chave = r.tipo === 'fechamento' ? doMes : r.tipo === 'conselho' ? `conselho:${hoje.slice(0, 7)}:${r.escopo}:${r.conselho.regra}:${r.conselho.alvo}` : null
      if (!chave || vistas[chave]) return
      aoAbrir = { id: `juizo-${chave}`, usuario, r }
      setJuizo(m)
      setAchado(aoAbrir)
      void anotarVista(usuario, 'vistas', chave, hoje)
      void guardarLinhas([{
        id: aoAbrir.id, usuario, em: Date.now(), quem: 'juizo', tipo: 'entrada', texto: '',
        escopo: r.tipo === 'conselho' ? r.escopo : 'casal', resumo: m.resumir(r, eu.current, hoje, casal.current),
      }])
    })().catch(() => { perguntou = null })
  }, [escopo, livre, usuario])

  useEffect(() => { if (achado && !juizo) void carregarPerguntas().then(setJuizo).catch(() => {}) }, [achado, juizo])
  if (!achado || achado.usuario !== usuario || !juizo) return null
  return (
    <div role="status" className="flex shrink-0 flex-col gap-3.5">
      <Assinatura id="juizo" />
      <juizo.Juizo r={achado.r} dados={dados} onPerguntar={onPerguntar} />
    </div>
  )
}
