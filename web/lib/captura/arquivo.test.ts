import { beforeEach, describe, expect, it, vi } from 'vitest'
import { medidas, relogio } from '../arquivo-local'
import { contarEnvios, tipoDoConteudo } from './arquivo'
import { lerAudio } from './audio'
import { grupoDoItem, lerNotinha } from './ler-notinha'
import type { ContextoCaptura } from './regra'

const ia = vi.fn()
vi.mock('../llm/gemini', () => ({ lerComIA: (...a: unknown[]) => ia(...a) }))

const HOJE = '2026-12-29'
const ctx: ContextoCaptura = {
  texto: '', hoje: HOJE, eu: { id: 'ana', apelido: 'Ana' }, parceiro: { id: 'bia', apelido: 'Bia' },
  categorias: [{ id: 1, nome: 'Mercado', aliases: ['super'] }, { id: 6, nome: 'Transporte', aliases: ['uber'] }],
}
const arquivo = { mime: 'audio/m4a', base64: '' }
beforeEach(() => { ia.mockReset() })

describe('arquivo', () => {
  const b = (...x: (number | string)[]) => new Uint8Array(x.flatMap(v => (typeof v === 'string' ? Array.from(v).map(c => c.charCodeAt(0)) : [v])))
  it.each([
    ['audio', b(0, 0, 0, 28, 'ftypiso5'), 'audio/m4a'],
    ['audio', b(0x1a, 0x45, 0xdf, 0xa3), 'audio/webm'],
    ['audio', b('OggS'), 'audio/ogg'],
    ['foto', b(0xff, 0xd8, 0xff, 0xe0), 'image/jpeg'],
    ['foto', b(0x89, 'PNG'), 'image/png'],
    ['foto', b('RIFF', 0, 0, 0, 0, 'WEBP'), 'image/webp'],
    // Trocado, disfarçado ou vazio
    ['foto', b(0, 0, 0, 28, 'ftypiso5'), null],
    ['audio', b(0xff, 0xd8, 0xff), null],
    ['foto', b('<svg onload='), null],
    ['foto', b(), null],
  ] as const)('%s %#', (tipo, bytes, esperado) => expect(tipoDoConteudo(bytes, tipo)).toBe(esperado))

  it('três gastos do mesmo áudio contam como um envio', () => {
    expect(contarEnvios([{ created_at: 'a' }, { created_at: 'a' }, { created_at: 'a' }, { created_at: 'b' }])).toBe(2)
  })

  it('foto cabe em 2.000 px e a pequena não estica', () => {
    expect(medidas(4032, 3024)).toEqual({ largura: 2000, altura: 1500 })
    expect(medidas(900, 6000)).toEqual({ largura: 300, altura: 2000 })
    expect(medidas(800, 600)).toEqual({ largura: 800, altura: 600 })
    expect([0, 72.9, 120].map(relogio)).toEqual(['0:00', '1:12', '2:00'])
  })
})

describe('áudio', () => {
  const g = (trecho: string, valor_reais: number | null, extra = {}) =>
    ({ trecho, valor_reais, categoria_id: null, pagador: 'eu', data_compra: null, descricao: null, ...extra })
  const ouvir = async (transcricao: string | null, gastos: unknown, seletor: 'casal' | 'pessoal' = 'casal') => {
    ia.mockResolvedValue({ ok: { transcricao, gastos } })
    const r = await lerAudio(ctx, arquivo, seletor)
    return 'falha' in r ? r.falha : r.gastos.map(x => [x.texto, x.valor_centavos, x.categoria_id, x.escopo, ...(x.duvida ? ['duvida'] : [])])
  }

  it('dois gastos, cada um com seu dono', async () => {
    expect(await ouvir('80 no mercado e 60 na academia, esse é só meu', [g('80 no mercado', 80), g('60 na academia', 60)])).toEqual([
      ['80 no mercado', 8000, 1, 'casal'], ['60 na academia, esse é só meu', 6000, null, 'pessoal'],
    ])
  })

  it('presente para o parceiro é pessoal, mesmo com o seletor no casal', async () => {
    expect(await ouvir('300 numa joia pra Bia', [g('300 numa joia pra Bia', 300, { escopo: 'casal' })])).toEqual([
      ['300 numa joia pra Bia', 30000, null, 'pessoal', 'duvida'],
    ])
  })

  it('a IA completa a categoria e não troca o valor lido', async () => {
    expect(await ouvir('45,90 na joalheria', [g('45,90 na joalheria', 45.9, { categoria_id: 1 })])).toEqual([['45,90 na joalheria', 4590, 1, 'casal']])
    expect(await ouvir('45,90 na joalheria', [g('45,90 na joalheria', 99, { categoria_id: 77 })])).toEqual([['45,90 na joalheria', 4590, null, 'casal']])
  })

  it('valor que não foi dito não entra', async () => {
    expect(await ouvir('fui no mercado', [g('fui no mercado', 80)])).toEqual([['fui no mercado', null, 1, 'casal']])
  })

  it('a IA separa o que as regras não separam, com o escopo da mensagem', async () => {
    expect(await ouvir('80 mercado 60 academia', [g('80 mercado', 80), g('60 academia', 60)], 'pessoal')).toEqual([
      ['80 mercado', 8000, 1, 'pessoal'], ['60 academia', 6000, null, 'pessoal'],
    ])
  })

  it('gastos malformados: vale a transcrição pelas regras', async () => {
    expect(await ouvir('80 no mercado', 'x')).toEqual([['80 no mercado', 8000, 1, 'casal']])
  })

  it('sem fala, resposta estranha e limite', async () => {
    expect(await ouvir(null, [])).toBe('vazio')
    expect(await ouvir('  ', [])).toBe('vazio')
    ia.mockResolvedValue({ ok: 'oi' })
    expect(await lerAudio(ctx, arquivo, 'casal')).toEqual({ falha: 'indisponivel' })
    ia.mockResolvedValue({ falha: 'limite' })
    expect(await lerAudio(ctx, arquivo, 'casal')).toEqual({ falha: 'limite' })
  })
})

describe('notinha', () => {
  const item = { nome_original: 'LTE INT 1L', nome_padrao: 'Leite integral 1 L', grupo: 'laticinios', quantidade: 6, unidade: 'UN', valor_reais: 35.94 }
  const ler = async (nota: Record<string, unknown>) => {
    ia.mockResolvedValue({ ok: { legivel: true, loja: 'Super Bom', data: '2026-12-28', total_reais: 35.94, categoria_id: null, itens: [item], ...nota } })
    return lerNotinha(ctx, arquivo)
  }

  it('loja, data, total e itens', async () => {
    expect(await ler({})).toEqual({
      loja: 'Super Bom', texto: 'Notinha: Super Bom',
      sugestao: {
        valor_centavos: 3594, categoria_id: 1, pagador_id: 'ana', data_compra: '2026-12-28', descricao: 'Super Bom', interpretado_por: 'llm',
      },
      itens: [{ nome_original: 'LTE INT 1L', nome_padrao: 'Leite integral 1 L', grupo: 'Laticínios', quantidade: 6, unidade: 'un', valor_centavos: 3594 }],
    })
  })

  it('grupo, unidade e quantidade fora da lista viram o padrão; desconto sai', async () => {
    const r = await ler({ itens: [
      { ...item, nome_padrao: 'Parafuso', grupo: 'Eletro', unidade: 'caixa', quantidade: 12 },
      { ...item, unidade: 'kg', quantidade: 1.2345 },
      { ...item, nome_padrao: 'Desconto', valor_reais: -5 },
    ] })
    expect('itens' in r && r.itens.map(i => [i.grupo, i.unidade, i.quantidade])).toEqual([['Outros', 'un', 1], ['Laticínios', 'kg', 1.235]])
  })

  it('o nome já usado para o mesmo texto impresso vale; no prompt vão só nomes', async () => {
    ia.mockResolvedValue({ ok: { legivel: true, loja: null, data: null, total_reais: 10, itens: [item, { ...item, nome_original: 'QJO', nome_padrao: 'Queijo', unidade: 'g', quantidade: 300 }] } })
    const r = await lerNotinha(ctx, arquivo, { itens: [{ nome_original: 'lte int 1l', nome_padrao: 'Leite da casa 1 L', grupo: 'Bebidas' }], lojas: ['Super Bom'] })
    expect('itens' in r && r.itens.map(i => [i.nome_padrao, i.grupo, i.quantidade, i.unidade])).toEqual([['Leite da casa 1 L', 'Bebidas', 6, 'un'], ['Queijo', 'Laticínios', 0.3, 'kg']])
    const prompt = ia.mock.calls.at(-1)![0]
    expect(prompt).toContain('["Leite da casa 1 L"]')
    expect(prompt).not.toContain('lte int 1l')
  })

  it.each([{ legivel: false }, { total_reais: null }, { total_reais: 0 }, { total_reais: 60_000 }])(
    'pede outra foto: %o', async nota => expect(await ler(nota)).toEqual({ falha: 'ilegivel' }),
  )

  it('data futura ou inválida vira hoje; categoria de fora da lista não entra', async () => {
    const r = await ler({ data: '2027-05-01', loja: 'Loja X', categoria_id: 99 })
    expect(r).toMatchObject({ sugestao: { data_compra: HOJE, categoria_id: null } })
  })

  it('cortada nunca vira lista parcial', async () => {
    ia.mockResolvedValue({ falha: 'cortada' })
    expect(await lerNotinha(ctx, arquivo)).toEqual({ falha: 'cortada' })
  })
})

it('grupo do item: "Outros" ou desconhecido da IA passa pelo dicionário', () => {
  expect(grupoDoItem('Outros', 'Presunto parma Sadia Speciale 100 g')).toBe('Frios')
  expect(grupoDoItem('Utilidades', 'Filme poliester churrasco 45 cm')).toBe('Casa')
  expect(grupoDoItem(null, 'Parafuso')).toBe('Outros')
  expect(grupoDoItem('carnes', 'Presunto')).toBe('Carnes')
})
