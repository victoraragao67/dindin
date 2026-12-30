/**
 * As telas do assistente, e quem fala na conversa. São coisas diferentes: a
 * Xepa assina respostas na conversa e também cuida da tela Mercado.
 */

export type PersonaId = 'dindin' | 'boleto' | 'xepa' | 'juizo'

/** `cor` é o fundo da inicial (texto branco); `tinta`, o nome, que clareia no modo escuro */
export const PERSONAS: Record<PersonaId, { nome: string; funcao: string; cor: string; tinta: string }> = {
  dindin: { nome: 'DinDin', funcao: '',        cor: '#46694B', tinta: 'var(--dindin)' },
  boleto: { nome: 'Boleto', funcao: 'Contas',  cor: '#1F5F5B', tinta: 'var(--boleto)' },
  xepa:   { nome: 'Xepa',   funcao: 'Mercado', cor: '#A04632', tinta: 'var(--xepa)' },
  // Não tem tela: só responde e entra na conversa
  juizo:  { nome: 'Juízo',  funcao: 'Conselhos', cor: '#2F4858', tinta: 'var(--juizo)' },
}

export type AgenteId = 'dindin' | 'contas' | 'mercado' | 'precos'

export type Agente = {
  id: AgenteId
  nome: string
  /** Fundo do botão ativo; o texto por cima é branco */
  cor: string
  /** Exemplo dentro do campo */
  dica: string
}

export const AGENTES: Agente[] = [
  { id: 'dindin',  nome: 'Conversa', cor: '#46694B', dica: 'Pergunte ou registre' },
  { id: 'contas',  nome: 'Contas',  cor: '#1F5F5B', dica: 'Veio 92,50' },
  { id: 'mercado', nome: 'Mercado', cor: '#A04632', dica: 'Acabou o detergente' },
  { id: 'precos',  nome: 'Preços',  cor: '#7A5A12', dica: 'Quanto estava o café?' },
]

/** Preços abre pela resposta e pela tela Mercado: não tem botão */
export const TELAS = AGENTES.filter(a => a.id !== 'precos')

export const agente = (id: AgenteId) => AGENTES.find(a => a.id === id)!

/**
 * Tela e regras da lista, fora do peso da abertura. O nome fixo do arquivo é o
 * que deixa a página inicial citá-lo, para ele ser guardado e abrir sem internet.
 */
export const carregarMercado = () => import(/* webpackChunkName: "mercado" */ '@/components/assistente/mercado')

export type ModuloMercado = Awaited<ReturnType<typeof carregarMercado>>

/** Contas recorrentes, também sob demanda: carrega se houver conta esperando */
export const carregarContas = () => import(/* webpackChunkName: "contas" */ '@/components/assistente/contas')

export type ModuloContas = Awaited<ReturnType<typeof carregarContas>>

/** Evolução dos preços das notinhas e a leitura das antigas */
export const carregarPrecos = () => import(/* webpackChunkName: "precos" */ '@/components/assistente/precos')

export type ModuloPrecos = Awaited<ReturnType<typeof carregarPrecos>>

/** Respostas às perguntas, com as do Juízo: carrega na primeira pergunta, ou se ele tiver o que dizer ao abrir */
export const carregarPerguntas = () => import(/* webpackChunkName: "perguntas" */ '@/components/assistente/perguntas')

export type ModuloPerguntas = Awaited<ReturnType<typeof carregarPerguntas>>

/** Rachar com amigos: carrega se o texto falar nisso, se tocar no botão ou se houver quem cobrar */
export const carregarRacha = () => import(/* webpackChunkName: "racha" */ '@/components/assistente/racha')

export type ModuloRacha = Awaited<ReturnType<typeof carregarRacha>>

/** O que vem depois da primeira pintura: conversa de antes, apresentações e entradas */
export const carregarHistorico = () => import(/* webpackChunkName: "historico" */ '@/components/assistente/historico')

export type ModuloHistorico = Awaited<ReturnType<typeof carregarHistorico>>

/** "?agente=mercado" → mercado; qualquer outra coisa é a conversa */
export const agenteDaBusca = (busca: string): AgenteId =>
  AGENTES.find(a => a.id === new URLSearchParams(busca).get('agente'))?.id ?? 'dindin'
