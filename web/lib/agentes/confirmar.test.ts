import { describe, expect, it } from 'vitest'
import type { Campo } from '../cartao'
import { confirmaDito, impede, papoEsperando, semBotao, type Esperando } from './confirmar'
import { rotear } from './rotear'
import { respostaDoPapo } from './textos'

const cartao = (faltam: Campo[] = [], m: Partial<Esperando> = {}): Esperando => ({ id: 'a', faltam, parecida: false, racha: false, ...m })
const FRASES = ['certo', 'ok', 'sim', 'isso', 'isso mesmo', 'pode', 'pode registrar', 'confirma', 'confirmado', 'beleza']
const DOIS = 'Tem 2 gastos esperando. Toque em Certo no que vale.'

describe.each([...FRASES, 'Certo.', 'Isso mesmo!', 'OK, pode registrar', 'Sim, isso.'])('"%s"', f => {
  it('confirma', () => expect(confirmaDito(f)).toBe(true))
  it('sem cartão, não é gasto', () => expect(rotear(f, 'dindin', [])).not.toBe('registro'))
})
it('cartão completo registra; incompleto, dois ou compra repetida, não', () => {
  expect(impede([cartao()])).toBeNull()
  expect(impede([cartao(['valor'])])).toBe('Ainda falta o valor.')
  expect(impede([cartao(['categoria'])])).toBe('Ainda falta a categoria.')
  expect(impede([cartao(['pagador'])])).toBe('Ainda falta quem pagou.')
  expect(impede([cartao(['valor', 'categoria'])])).toBe('Ainda falta o valor e a categoria.')
  expect(impede([cartao(), cartao()])).toBe(DOIS)
  expect(impede([cartao(['valor']), cartao()])).toBe(DOIS)
  expect(impede([cartao([], { parecida: true })])).toMatch(/mesma compra/)
  expect(semBotao(cartao([], { racha: true }))).toBe('Ainda falta fechar a conta do racha.')
})
it.each(['certo?', 'pode?', 'ok 45', 'pode registrar 30 no uber', 'sim, foi ontem', 'não', 'isso não', 'certo, obrigado', 'pode pôr café na lista', '', 'obrigado', 'valeu'])(
  '"%s" não confirma', f => expect(confirmaDito(f)).toBe(false))

describe.each(['Obrigado', 'obrigada!', 'valeu', 'ok, obrigado'])('"%s"', f => {
  it('com cartão', () => {
    expect(rotear(f, 'dindin', [])).toBe('papo')
    expect(papoEsperando(f, [cartao()], true)).toBe('De nada! Falta só tocar em Certo.')
    expect(papoEsperando(f, [cartao(), cartao()], true)).toBe('De nada! Falta só tocar em Certo.')
    expect(papoEsperando(f, [cartao(['valor'])], true)).toBe('De nada! Ainda falta o valor.')
  })
  it('sem cartão, como sempre', () => expect(respostaDoPapo(f)).toBe('De nada!'))
})
it('com cartão aberto, nunca "Certo."', () => {
  for (const f of [...FRASES, 'certo?', 'legal', 'show', 'perfeito']) for (const na of [true, false]) {
    for (const c of [[cartao()], [cartao(['valor'])], [cartao(), cartao()]]) expect(papoEsperando(f, c, na)).not.toMatch(/^Certo\.?$/)
  }
  expect(papoEsperando('ok', [cartao()], false)).toBe('Tem 1 gasto esperando na Conversa.')
  expect(papoEsperando('bom dia', [cartao()], true)).toBeNull()
  expect(respostaDoPapo('certo')).toBe('Certo.')
})
