/**
 * O texto fala em rachar com amigos? Só o necessário para decidir na hora.
 * Entra no peso da abertura: a leitura completa está em entender.ts.
 */

/** "com 3 amigos", "com uns amigos". Amigo secreto é presente. */
// Literal de propósito: o build estraga o \\b de um new RegExp(`...`) montado com constante
const AMIGOS = /\b(?:com|mais|e|entre)\s+(?:(?:[ao]s?|un?s|umas|meus?|minhas?|mais|outr[oa]s?|\d{1,2}|uma?|dois|duas|tres|quatro|cinco|seis|sete|oito|nove|dez)\s+)*amig[oa]s?\b(?!\s+(?:secret|ocult|invisivel))/
/** "racha com Ana", "dividir a conta com o Beto": o primeiro nome */
export const VERBO = /\b(rach|divid)(?:a|ar|e|i|ir|o|ei|ou|iu|amos|imos|ando|indo)\s+(?:(?:[ao]|isso|tudo|ess[ea]|est[ea]|conta|gasto|compra)\s+){0,3}com\s+(?:[ao]s?\s+)?(?:(?:meus?|minhas?)\s+)?([a-z]+)/
/** Quem divide a vida, e com o que se paga: não é amigo */
const NAO_E_AMIGO = /^(?:el[ae]s?|voces?|vc|amor|mozao|espos[oa]|marido|mulher|namorad[oa]|noiv[oa]|parceir[oa]|cartao|credito|debito|pix|dinheiro|boleto|todos?|todo|outr[oa]s?|mais|quem|juros|entrada)$/

/**
 * `t` já normalizado. "verbo" = pediu para rachar; "amigos" = só citou.
 * "Dividir com a Bia", sendo Bia a parceira, é a divisão do casal.
 */
export function mencionaRacha(t: string, parceiro: string | null | undefined): 'verbo' | 'amigos' | null {
  const verbo = t.match(VERBO)
  if (AMIGOS.test(t)) return verbo || /\b(?:rach|divid)/.test(t) ? 'verbo' : 'amigos'
  if (!verbo || NAO_E_AMIGO.test(verbo[2])) return null
  // Sem saber quem é o outro, "dividir com Bia" pode ser com ele
  const outro = parceiro?.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim().split(' ')[0]
  if (!outro) return verbo[1] === 'rach' ? 'verbo' : null
  return verbo[2] === outro && !/^(?:,| e) /.test(t.slice(verbo.index! + verbo[0].length)) ? null : 'verbo'
}
