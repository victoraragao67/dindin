import { describe, expect, it } from 'vitest'
import { rotear, type Destino } from './rotear'
import { agenteDaBusca, type AgenteId } from './registro'

const categorias = [
  { id: 1, nome: 'Mercado', aliases: ['supermercado', 'feira'] },
  { id: 2, nome: 'Transporte', aliases: ['uber', '99', 'gasolina'] },
  { id: 3, nome: 'Restaurante', aliases: ['ifood', 'pizza'] },
]

const FRASES: [string, AgenteId, Destino][] = [
  // Gasto em qualquer aba
  ['80 no mercado', 'dindin', 'registro'],
  ['80 no mercado', 'mercado', 'registro'],
  ['80 mercado', 'mercado', 'registro'],
  ['Beto pagou 45,90 de uber ontem', 'mercado', 'registro'],
  ['R$ 32 no café da esquina', 'mercado', 'registro'],
  ['acabou a gasolina, abasteci 150', 'dindin', 'registro'],
  ['20 no 99', 'dindin', 'registro'],
  ['60 na academia, só meu', 'mercado', 'registro'],
  ['2 pizzas por 90', 'mercado', 'registro'],
  ['gastei 12 reais no pão', 'mercado', 'registro'],
  ['comprei pão', 'dindin', 'registro'],
  ['comprei detergente', 'mercado', 'registro'],
  ['uber ontem', 'dindin', 'registro'],
  // Item da lista
  ['Acabou o detergente', 'dindin', 'lista'],
  ['Acabou café, leite e 2 detergentes', 'dindin', 'lista'],
  ['o leite tá acabando', 'dindin', 'lista'],
  ['falta arroz e feijão', 'mercado', 'lista'],
  ['tá faltando papel higiênico', 'dindin', 'lista'],
  ['comprar ovos', 'dindin', 'lista'],
  ['precisa comprar sabão em pó', 'dindin', 'lista'],
  ['põe 3 leites na lista', 'dindin', 'lista'],
  ['coloca banana na lista de compras', 'dindin', 'lista'],
  ['adiciona azeite na lista, por favor', 'mercado', 'lista'],
  ['pode pôr café na lista?', 'dindin', 'lista'],
  ['precisamos de 1,5 kg de carne moída', 'dindin', 'lista'],
  ['estamos sem café', 'dindin', 'lista'],
  ['comprar 12 ovos', 'dindin', 'lista'],
  ['comprar leite 2', 'dindin', 'lista'],
  ['detergente', 'mercado', 'lista'],
  ['12 ovos', 'mercado', 'lista'],
  ['500g de presunto', 'mercado', 'lista'],
  ['sabonete, 2 shampoos e pasta de dente', 'mercado', 'lista'],
  // Conta que se repete
  ['água vence dia 5, uns 80 reais', 'dindin', 'conta'],
  ['aluguel de 1500 todo dia 5', 'mercado', 'conta'],
  ['Spotify dia 12 de cada mês, 40,90', 'dindin', 'conta'],
  ['Netflix todo mês, 55', 'contas', 'conta'],
  ['Netflix todo mês, 55', 'dindin', 'registro'],
  ['paguei 80 de luz, vence dia 5', 'contas', 'registro'],
  ['quando vence a água?', 'contas', 'pergunta'],
  ['80 no mercado', 'contas', 'registro'],
  ['acabou o detergente', 'contas', 'lista'],
  // Pergunta
  ['Dá para gastar 200?', 'dindin', 'pergunta'],
  ['posso gastar 200 hoje', 'dindin', 'pergunta'],
  ['quanto estava o café?', 'mercado', 'pergunta'],
  ['quanto a gente se deve', 'dindin', 'pergunta'],
  ['acabou o café?', 'mercado', 'pergunta'],
  ['o que falta na lista?', 'mercado', 'falta_lista'], ['O que falta comprar?', 'dindin', 'falta_lista'], ['o que precisa comprar', 'dindin', 'falta_lista'],
  ['Que contas faltam?', 'dindin', 'falta_contas'], ['quais contas estão abertas', 'contas', 'falta_contas'], ['que contas faltam pagar?', 'dindin', 'falta_contas'],
  ['mostra mais', 'dindin', 'pergunta'], ['e em novembro', 'dindin', 'pergunta'], ['e 30 no uber', 'dindin', 'registro'],
  ['quem pagou o mercado?', 'dindin', 'pergunta'],
  ['meus últimos gastos', 'dindin', 'pergunta'],
  ['últimos 10 gastos', 'mercado', 'pergunta'],
  ['meus gastos de novembro', 'dindin', 'pergunta'],
  ['saldo', 'dindin', 'pergunta'],
  ['me mostra os últimos gastos', 'dindin', 'pergunta'],
  ['últimas compras 80 no mercado', 'dindin', 'registro'],
  ['saldo do mercado 80', 'dindin', 'registro'],
  // Não dá para saber
  ['detergente', 'dindin', 'duvida'],
  ['2 detergentes', 'dindin', 'duvida'],
  ['bom dia', 'dindin', 'papo'], ['obrigado!', 'mercado', 'papo'], ['ok, obrigada', 'dindin', 'papo'], ['oi, gastei 20 no mercado', 'dindin', 'registro'],
  ['acabou de chegar', 'mercado', 'duvida'],
  ['não precisa comprar café', 'dindin', 'duvida'],
  ['estou chegando no mercado', 'mercado', 'duvida'],
]

describe('rachar com amigos', () => {
  it.each([
    ['200 no mercado, jantar com 3 amigos', 'dindin', 'registro'], ['racha com Ana e Caio', 'dindin', 'registro'], ['dividir com 3 amigos', 'mercado', 'registro'],
    ['falta alguém pagar?', 'dindin', 'pergunta'], ['falta alguém pagar', 'mercado', 'pergunta'], ['quem me deve?', 'contas', 'pergunta'],
  ] as const)('%s', (texto, aba, destino) => expect(rotear(texto, aba, categorias, 'Beto')).toBe(destino))
})

describe('rotear', () => {
  it.each(FRASES)('%s (%s) → %s', (texto, agente, destino) => {
    expect(rotear(texto, agente, categorias)).toBe(destino)
  })
})

it('a aba sai do endereço; o que não existe é a conversa', () => {
  expect(agenteDaBusca('?agente=mercado')).toBe('mercado')
  expect(agenteDaBusca('?agente=contas')).toBe('contas')
  expect(agenteDaBusca('?agente=precos')).toBe('precos')
  expect(agenteDaBusca('?agente=outro')).toBe('dindin')
  expect(agenteDaBusca('')).toBe('dindin')
})
