import { describe, it, expect } from 'vitest'
import { emailValido, normalizarEmail, segundosParaReenviar, sugerirDominio, textoConvite } from './convite'

describe('emailValido', () => {
  it('aceita um e-mail comum, já normalizado', () => {
    expect(emailValido(normalizarEmail('  Ana@Exemplo.com '))).toBe(true)
  })

  it.each(['', 'ana', 'ana@', 'ana@exemplo', 'a na@exemplo.com', 'ana@b@exemplo.com', `${'a'.repeat(250)}@x.com`])(
    'recusa %s', email => expect(emailValido(email)).toBe(false),
  )
})

describe('sugerirDominio', () => {
  it.each([
    ['ana@gmial.com',      'gmail.com'],
    ['ana@gmail.con',      'gmail.com'],
    ['ana@hotmial.com',    'hotmail.com'],
    ['ana@outlok.com',     'outlook.com'],
    ['ana@gmaill.com',     'gmail.com'],
    [' Ana@GMIAL.com ',    'gmail.com'],
    ['ana@yaho.com.br',    'yahoo.com.br'],
  ])('%s → %s', (email, dominio) => {
    expect(sugerirDominio(email)).toEqual({ usuario: 'ana', dominio })
  })

  it.each([
    'ana@gmail.com', 'ana@hotmail.com.br', 'ana@bol.com.br', 'ana@uol.com.br', // conhecidos
    'ana@mail.com', 'ana@ymail.com',                                          // parecidos, mas reais
    'ana@exemplo.com', 'ana@empresa.com.br',                                  // sem semelhança
    'ana', 'ana@', '@gmial.com', 'ana@b@gmial.com',                           // incompletos
  ])('não sugere nada para %s', email => expect(sugerirDominio(email)).toBeNull())
})

describe('textoConvite', () => {
  it('leva o e-mail no texto e nunca no endereço', () => {
    const texto = textoConvite('ana@exemplo.com', 'https://dindin.test')
    expect(texto).toContain('Entre com o e-mail ana@exemplo.com')
    expect(texto.match(/https?:\S+/g)).toEqual(['https://dindin.test/login'])
  })
})

describe('segundosParaReenviar', () => {
  const criado = '2026-12-30T12:00:00.000Z'
  const t0 = Date.parse(criado)

  it('conta 60 s a partir da criação', () => {
    expect(segundosParaReenviar(criado, t0)).toBe(60)
    expect(segundosParaReenviar(criado, t0 + 45_000)).toBe(15)
    expect(segundosParaReenviar(criado, t0 + 60_000)).toBe(0)
    expect(segundosParaReenviar(criado, t0 + 86_400_000)).toBe(0)
  })

  it('nunca passa de 60 s, mesmo com relógio adiantado no banco', () => {
    expect(segundosParaReenviar(criado, t0 - 30_000)).toBe(60)
  })
})
