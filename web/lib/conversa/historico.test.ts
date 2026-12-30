import { expect, it } from 'vitest'
import { guardarLinhas, lerLinhas, lerVistas, podar, quandoFoi, rotuloDia, type Linha } from './historico'

const AGORA = Date.parse('2026-12-30T12:00:00-03:00')
const HOJE = '2026-12-30'
const linha = (id: string, em: number, texto = 'oi'): Linha => ({ id, usuario: 'ana', em, quem: 'dindin', tipo: 'resposta', texto, escopo: 'casal', resumo: 'Oi!' })

it('guarda 30 dias e 300 mensagens, saindo as mais antigas', () => {
  const dia = 86_400_000
  expect(podar([linha('nova', AGORA - dia), linha('velha', AGORA - 31 * dia)], AGORA).map(l => l.id)).toEqual(['nova'])
  const muitas = Array.from({ length: 400 }, (_, i) => linha(String(i), AGORA - i * 1000))
  const ficam = podar(muitas, AGORA)
  // Cada linha tem a fala e a resposta: 150 linhas
  expect(ficam).toHaveLength(150)
  expect([ficam[0].id, ficam[149].id]).toEqual(['149', '0'])
  expect(podar(muitas.map(l => ({ ...l, texto: '' })), AGORA)).toHaveLength(300)
})
it.each([
  ['2026-12-30T09:05:00-03:00', 'Hoje', 'hoje, 9h05'], ['2026-12-29T23:59:00-03:00', 'Ontem', 'ontem, 23h59'], ['2026-12-29T00:10:00-03:00', 'Ontem', 'ontem, 0h10'],
  ['2026-12-28T14:10:00-03:00', '28 de dezembro', '28 de dezembro, 14h10'], ['2025-12-28T14:10:00-03:00', '28 de dezembro de 2025', '28 de dezembro de 2025, 14h10'],
])('%s em BRT', (iso, dia, hora) => {
  expect(rotuloDia(Date.parse(iso), HOJE)).toBe(dia)
  expect(quandoFoi(Date.parse(iso), HOJE)).toBe(hora)
})
it('sem banco no aparelho, a conversa começa vazia e nada quebra', async () => {
  await expect(guardarLinhas([linha('a', AGORA)])).resolves.toBeUndefined()
  await expect(lerLinhas('ana', AGORA)).resolves.toEqual([])
  await expect(lerVistas('ana')).resolves.toEqual({ vistas: {}, caladas: {} })
})
