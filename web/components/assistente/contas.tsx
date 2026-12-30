'use client'

import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { AgenteId, PersonaId } from '@/lib/agentes/registro'
import { CHAVE_ASSINATURAS, type DadosCasca } from '@/lib/casca'
import { diaPorExtenso, ordenar, quandoVence, reais, type MesContas, type Proxima } from '@/lib/contas/agrupar'
import { adiar, buscarMes, confirmar, lerRegistros, mudarModo, ouvirRegistros, pedir, separar, type Quem } from '@/lib/contas/estado'
import { horaDeRevisar, pareceAssinatura, type Assinatura } from '@/lib/contas/assinaturas'
import { contaDoTexto, DIA_MAX, diaDito, interpretarResposta } from '@/lib/contas/resposta'
import { respostaDoCartao } from '@/lib/captura/resposta'
import { aConferir, proximaDivisao } from '@/lib/cartao'
import { paraCampo } from '@/lib/notinha'
import { RevisarAssinaturas } from './assinaturas'
import { ContasPendentes, ID_PENDENTES } from './cartao-conta'
import { Categorias, Escrever, Opcao, Pergunta } from './controles'
import { CARTAO, Claro, CORES, Erro, Texto, valorValido } from './pecas'
import { BotaoCerto, Tocavel, useCampo } from './tocavel'

/* Tudo das contas, num arquivo só carregado sob demanda (lib/agentes/registro.ts). */

export { ContasPendentes }

/**
 * "pode", "a água veio 92,50". false = não era resposta; string = o que dizer
 * à pessoa ('' quando o próprio cartão já mostra).
 */
export function responderConta(texto: string, dados: DadosCasca, aba: AgenteId, quem: Quem): string | false {
  if (aba === 'mercado') return false
  const contas = ordenar(separar(dados.contas ?? [], lerRegistros(), quem.hoje).abertas)
  const r = interpretarResposta(texto, contas, aba === 'contas')
  if (!r) return false
  document.getElementById(ID_PENDENTES)?.scrollIntoView({ block: 'start' })
  if (r.tipo === 'qual') return `Qual delas? Diga o nome, como “${contas[0].descricao} veio 92,50”.`
  if (r.tipo === 'nao') return `Não registrei. ${r.conta.descricao} continua esperando.`
  if (r.tipo === 'confirmar') void confirmar(quem, r.conta, r.valor)
  else void adiar(quem, r.conta, r.tipo === 'amanha' ? 'amanha' : 'nunca')
  return ''
}

/** "Veio bem diferente. Confere?": o "sim" é desta pergunta */
export const contaConfere = () => Array.from(lerRegistros().values()).some(r => r.situacao.fase === 'confere')

/** "Que contas faltam?", com o que já está no aparelho */
export function ContasQueFaltam({ dados, hoje, onVer, onResumo }: {
  dados: DadosCasca; hoje: string; onVer: () => void; onResumo: (resumo: string, quem: PersonaId) => void
}) {
  const mapa = useSyncExternalStore(ouvirRegistros, lerRegistros, lerRegistros)
  const contas = ordenar(separar(dados.contas ?? [], mapa, hoje).abertas)
  const frase = contas.length === 0 ? 'Nenhuma conta esperando resposta.'
    : contas.length === 1 ? '1 conta esperando resposta:' : `${contas.length} contas esperando resposta:`
  const resumo = [frase, contas.map(c => c.descricao).join(', ')].filter(Boolean).join(' ')
  const avisar = useRef(onResumo)
  avisar.current = onResumo
  useEffect(() => avisar.current(resumo, 'boleto'), [resumo])
  return (
    <div role="status" className="flex flex-col gap-2.5">
      <p className="text-base">{frase}</p>
      {contas.length > 0 && (
        <ul className="space-y-1.5 text-base">
          {contas.map(c => (
            <li key={`${c.template_id}|${c.competencia}`} className="flex justify-between gap-3">
              <span className="min-w-0 [overflow-wrap:anywhere]">{c.descricao}<span className="block text-sm" style={{ color: 'var(--muted)' }}>{quandoVence(c.vencimento, hoje)}</span></span>
              <span className="shrink-0 font-semibold">{reais(c.valor_sugerido_centavos)}</span>
            </li>
          ))}
        </ul>
      )}
      <div><Claro onClick={onVer}>Ver as contas</Claro></div>
    </div>
  )
}

/** "Agora não" vale por 7 dias, neste aparelho */
function adiada(hoje: string) {
  try { return (localStorage.getItem(CHAVE_ASSINATURAS) ?? '') > hoje } catch { return false }
}

type Props = {
  dados: DadosCasca
  quem: Quem
  /** Texto de "água vence dia 5": abre o cartão de cadastro */
  rascunho: string | null
  onRascunho: (texto: string | null) => void
}

export function Contas({ dados, quem, rascunho, onRascunho }: Props) {
  const [mes, setMes] = useState<MesContas | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [tocada, setTocada] = useState<string | null>(null)
  /** A lista do começo da revisão: quem foi pausada continua à vista */
  const [revisao, setRevisao] = useState<Assinatura[] | null>(null)
  const pedido = useRef(0)
  const mapa = useSyncExternalStore(ouvirRegistros, lerRegistros, lerRegistros)
  const pendentes = separar(dados.contas ?? [], mapa, quem.hoje).abertas

  // `em` muda a cada resposta do servidor: a aba acompanha a conversa e o outro
  useEffect(() => {
    const n = ++pedido.current
    void buscarMes().then(r => {
      if (n !== pedido.current) return
      if ('erro' in r) return setErro('Sem internet para ver as próximas contas.')
      setErro(null)
      setMes(r.ok)
      const lista = r.ok.assinaturas ?? []
      setRevisao(atual => atual ?? (horaDeRevisar(lista, quem.hoje) && !adiada(quem.hoje) ? lista : null))
    })
  }, [dados.em, quem.hoje])

  async function trocarModo(p: Proxima) {
    setTocada(p.id)
    const r = await mudarModo(quem.usuario, p.id, p.modo === 'automatico' ? 'perguntar' : 'automatico')
    setTocada(null)
    if ('erro' in r) return setErro(r.erro)
    setErro(null)
    setMes(m => m && { ...m, proximas: m.proximas.map(x => (x.id === p.id ? { ...x, modo: p.modo === 'automatico' ? 'perguntar' : 'automatico' } : x)) })
    quem.mudou()
  }

  const esperando = pendentes.reduce((s, c) => s + c.valor_sugerido_centavos, 0)
  return (
    <main className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto px-5 pb-4 pt-1">
      {rascunho !== null && (
        <NovaConta key={rascunho} texto={rascunho} dados={dados} quem={quem} onFim={() => onRascunho(null)} />
      )}
      <ContasPendentes dados={dados} quem={quem} titulo />
      {pendentes.length === 0 && rascunho === null && mes && (
        <h2 className="text-[27px] font-semibold leading-tight tracking-tight" style={{ fontFamily: 'var(--font-fraunces), Georgia, serif' }}>
          Nenhuma conta esperando.
        </h2>
      )}

      {revisao && <RevisarAssinaturas lista={revisao} casal={!!dados.parceiro} quem={quem} onFim={() => setRevisao(null)} />}

      {mes && (
        <section aria-label="Próximas contas" className="shrink-0 rounded-[22px] border px-[18px] pb-2 pt-3.5" style={CORES}>
          <h3 className="pb-2.5 text-base font-semibold">Próximas deste mês</h3>
          {mes.proximas.length === 0 && <p className="pb-2.5 text-base" style={{ color: 'var(--muted)' }}>Nada mais vence este mês.</p>}
          <ul>
            {mes.proximas.map(p => (
              <li key={p.id} className="border-t" style={{ borderColor: 'var(--border)' }}>
                <button
                  type="button"
                  disabled={tocada === p.id}
                  aria-label={`${p.descricao}, dia ${p.dia_do_mes}, ${reais(p.valor_centavos)}, ${p.modo === 'perguntar' ? 'pergunto antes' : 'registro sozinho'}. Tocar para mudar`}
                  onClick={() => void trocarModo(p)}
                  className="flex min-h-[56px] w-full items-center justify-between gap-3 py-2 text-left transition-opacity active:opacity-70 disabled:opacity-60"
                >
                  <span className="min-w-0 text-base [overflow-wrap:anywhere]">{p.descricao}
                    <span className="block text-sm" style={{ color: 'var(--muted)' }}>
                      Dia {p.dia_do_mes}, <span className="underline">{p.modo === 'automatico' ? 'registro sozinho' : p.adiadaPara ? `pergunto em ${diaPorExtenso(p.adiadaPara)}` : 'pergunto antes'}</span>
                    </span>
                  </span>
                  <span className="shrink-0 text-base font-bold">{reais(p.valor_centavos)}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {mes && (
        <dl className={`${CARTAO} space-y-1.5 text-base`} style={CORES}>
          <Total nome="Registrado este mês" valor={mes.registrado} />
          <Total nome="A vencer" valor={mes.aVencer} />
          {esperando > 0 && <Total nome="Esperando resposta" valor={esperando} />}
        </dl>
      )}
      {erro && <Erro>{erro}</Erro>}
      <div className="flex flex-wrap items-center gap-x-5">
        {rascunho === null && <Texto onClick={() => onRascunho('')}>Cadastrar uma conta</Texto>}
        <a href="/recorrentes" className="flex min-h-[44px] items-center text-[15px] underline transition-opacity active:opacity-70">Ver todas</a>
      </div>
    </main>
  )
}

const Total = ({ nome, valor }: { nome: string; valor: number }) => (
  <div className="flex justify-between gap-3"><dt style={{ color: 'var(--muted)' }}>{nome}</dt><dd className="font-semibold">{reais(valor)}</dd></div>
)

type CampoConta = 'nome' | 'valor' | 'categoria' | 'dia'

/** A conta nova na tela ouve o que é escrito no campo de baixo. false = não era para ela */
let ouvinte: ((texto: string) => boolean) | null = null
export const responderRascunho = (texto: string) => ouvinte?.(texto) ?? false

/** Cadastro por texto: pergunta só o que falta, e a pessoa confere antes de salvar. */
function NovaConta({ texto, dados, quem, onFim }: { texto: string; dados: DadosCasca; quem: Quem; onFim: () => void }) {
  const { eu, parceiro } = dados
  const [lido] = useState(() => contaDoTexto(texto, dados.categorias, parceiro?.apelido ?? null))
  const [nome, setNome] = useState(lido.nome)
  const [dia, setDia] = useState(lido.dia)
  const [valor, setValor] = useState(lido.valor)
  const [categoria, setCategoria] = useState(lido.categoria_id)
  const [pagador, setPagador] = useState(lido.parceiroPaga && parceiro ? parceiro : eu)
  const [deQuem, setDeQuem] = useState<string | null>(null)
  const [modo, setModo] = useState<'perguntar' | 'automatico'>('perguntar')
  const [erro, setErro] = useState<string | null>(null)
  /** null = ainda não tocou: vale a sugestão pelo nome */
  const [marcada, setMarcada] = useState<boolean | null>(null)
  const assinatura = marcada ?? pareceAssinatura(nome)
  const [ocupado, setOcupado] = useState(false)

  const faltam: CampoConta[] = []
  if (!nome) faltam.push('nome')
  if (!valor) faltam.push('valor')
  if (!categoria) faltam.push('categoria')
  if (!dia) faltam.push('dia')
  const { caixa, campo, tocado, tocar, fechar } = useCampo(faltam)
  const topo = useRef(false)
  useEffect(() => {
    if (!topo.current) caixa.current?.scrollIntoView({ block: 'start' })
    topo.current = true
  }, [caixa])

  useEffect(() => {
    ouvinte = t => {
      for (const c of faltam) {
        if (c === 'dia') {
          const d = diaDito(t)
          if (d) { setDia(d); return true }
        } else if (c === 'nome') {
          // Nome é texto livre: só com cara de nome, para "80 no mercado" seguir sendo um gasto
          if (campo === 'nome' && /^[^\d?]{2,40}$/.test(t.trim()) && t.trim().split(/\s+/).length <= 4) {
            setNome(t.trim().charAt(0).toUpperCase() + t.trim().slice(1))
            return true
          }
        } else {
          const r = respostaDoCartao([c], t, dados, quem.hoje)?.ajuste
          if (r?.valor_centavos) { setValor(r.valor_centavos); return true }
          if (r?.categoria_id) { setCategoria(r.categoria_id); return true }
        }
      }
      return false
    }
    return () => { ouvinte = null }
  })

  async function salvar() {
    if (!nome || !valor || !categoria || !dia || ocupado) return
    setOcupado(true)
    const r = await pedir({
      acao: 'criar', usuario: quem.usuario, descricao: nome, dia_do_mes: dia, valor_centavos: valor,
      categoria_id: categoria, pagador_apelido: pagador.apelido,
      divisao: !deQuem ? '50_50' : deQuem === pagador.id ? 'so_pagador' : 'so_outro', modo, assinatura,
    })
    setOcupado(false)
    if ('erro' in r) return setErro(r.erro)
    quem.mudou()
    onFim()
  }

  const pronto = <T,>(mudar: (v: T) => void) => (v: T) => { setErro(null); fechar(); mudar(v) }
  const mudar = (c: CampoConta) => (faltam.includes(c) ? undefined : () => tocar(c))
  const dono = [eu, parceiro].find(p => p?.id === deQuem)
  const nomeCategoria = dados.categorias.find(c => c.id === categoria)?.nome
  const perguntar = { onFechar: tocado ? fechar : undefined }
  const aviso = valor ? aConferir(valor) : null
  return (
    <section ref={caixa} aria-label="Conta nova" className={`${CARTAO} flex flex-col gap-3.5`} style={CORES}>
      <h2 className="text-[27px] font-semibold leading-tight tracking-tight" style={{ fontFamily: 'var(--font-fraunces), Georgia, serif' }}>Conta que se repete todo mês</h2>
      {parceiro && <p className="text-sm" style={{ color: 'var(--muted)' }}>É do casal: {parceiro.apelido} também vê.</p>}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <Tocavel onClick={mudar('nome')} aberto={campo === 'nome'} rotulo={`${nome}. Corrigir o nome`} className="text-lg font-semibold [overflow-wrap:anywhere]">{nome || 'Falta o nome'}</Tocavel>
          <Tocavel onClick={mudar('valor')} aberto={campo === 'valor'} rotulo={`${valor && reais(valor)}. Corrigir o valor`} className="text-2xl font-semibold">{valor ? reais(valor) : 'Falta o valor'}</Tocavel>
          <Tocavel onClick={mudar('categoria')} aberto={campo === 'categoria'} rotulo={`${nomeCategoria}. Corrigir a categoria`} className="text-base font-semibold">{nomeCategoria ?? 'Falta a categoria'}</Tocavel>
        </div>
        <Tocavel onClick={mudar('dia')} aberto={campo === 'dia'} rotulo={`Dia ${dia}. Corrigir o dia`} className="shrink-0 text-right text-base">{dia ? `Dia ${dia}` : 'Falta o dia'}</Tocavel>
      </div>

      {campo === 'nome' && (
        <Pergunta key="nome" nome="Que conta é?" {...perguntar}>
          <Escrever rotulo="Nome da conta" inicial={nome} focar={tocado} ler={t => t.trim() || null} recusa="Diga o nome da conta." onPronto={pronto(setNome)} />
        </Pergunta>
      )}
      {campo === 'valor' && (
        <Pergunta key="valor" nome="Quanto costuma vir?" {...perguntar}>
          <Escrever tipo="valor" rotulo="Valor em reais" inicial={valor ? paraCampo(valor) : ''} focar={tocado} ler={valorValido} recusa="Escreva só o valor, como 92,50." onPronto={pronto(setValor)} />
        </Pergunta>
      )}
      {campo === 'categoria' && (
        <Pergunta key="categoria" nome="Qual é a categoria?" {...perguntar}>
          <Categorias dados={dados} atual={categoria} onEscolher={pronto(setCategoria)} />
        </Pergunta>
      )}
      {campo === 'dia' && (
        <Pergunta key="dia" nome="Que dia vence?" {...perguntar}>
          <Escrever
            tipo="numero" rotulo="Dia do vencimento" inicial={dia ? String(dia) : ''} focar={tocado}
            ler={t => (/^\d{1,2}$/.test(t) && +t >= 1 && +t <= DIA_MAX ? Number(t) : null)} recusa="Diga o dia, de 1 a 28. Nem todo mês tem 29, 30 e 31."
            onPronto={pronto(setDia)}
          />
        </Pergunta>
      )}

      {lido.diaPedido && dia === DIA_MAX && <p className="text-sm">Nem todo mês tem dia {lido.diaPedido}. Sugiro o dia 28.</p>}
      {dia !== null && dia < Number(quem.hoje.slice(8)) && (
        <p className="text-sm" style={{ color: 'var(--muted)' }}>O dia {dia} já passou: {modo === 'perguntar' ? 'pergunto da conta deste mês assim que você salvar' : 'registro a deste mês amanhã cedo'}.</p>
      )}
      <div className="flex flex-wrap gap-2">
        {parceiro && (
          <>
            <Opcao onClick={() => setPagador(p => (p.id === eu.id ? parceiro : eu))}>{pagador.apelido} paga</Opcao>
            <Opcao onClick={() => setDeQuem(proximaDivisao(dono ?? null, eu, parceiro))}>{dono ? `Só ${dono.apelido}` : '50/50'}</Opcao>
          </>
        )}
        <Opcao onClick={() => setModo(m => (m === 'perguntar' ? 'automatico' : 'perguntar'))}>{modo === 'perguntar' ? 'Pergunte antes' : 'Registre sozinho'}</Opcao>
      </div>
      <label className="flex min-h-[44px] items-center gap-3 text-base">
        <input type="checkbox" checked={assinatura} onChange={e => setMarcada(e.target.checked)} className="h-6 w-6 shrink-0" style={{ accentColor: 'var(--acao)' }} />
        <span>É uma assinatura
          <span className="block text-sm" style={{ color: 'var(--muted)' }}>
            A cada 3 meses pergunto se ainda {parceiro ? 'usam' : 'usa'}.{marcada === null && assinatura && ' Desmarque se não for.'}
          </span>
        </span>
      </label>
      {!campo && aviso && <p role="status" className="text-base font-semibold">{aviso}</p>}
      {erro && <Erro>{erro}</Erro>}
      <div className="flex flex-wrap gap-2">
        {!campo && (
          <BotaoCerto
            onClick={() => void salvar()}
            className="min-h-[46px] rounded-full px-4 text-[15px] font-semibold transition-opacity active:opacity-70"
            style={{ background: 'var(--ink)', color: 'var(--card)' }}
          >{ocupado ? 'Salvando…' : 'Salvar conta'}</BotaoCerto>
        )}
        <Claro onClick={onFim}>Descartar</Claro>
      </div>
    </section>
  )
}
