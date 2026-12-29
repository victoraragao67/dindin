/** Mede a abertura, já fora do peso dela: carrega depois de o campo estar pronto. */

export const ABERTURA_ALERTA_MS = 1500
const CHAVE_ABERTURA = 'dindin_abertura'

export type DiaAbertura = { dia: string; ms: number[] }

export function mediana(ns: number[]): number {
  const o = [...ns].sort((a, b) => a - b)
  const m = Math.floor(o.length / 2)
  return Math.round(o.length % 2 ? o[m] : (o[m - 1] + o[m]) / 2)
}

/** Soma a abertura ao dia. Ao virar o dia, devolve o anterior fechado. */
export function somarAbertura(
  atual: DiaAbertura | null,
  dia: string,
  ms: number,
): { atual: DiaAbertura; fechado: { dia: string; mediana: number; n: number } | null } {
  if (atual?.dia === dia) return { atual: { dia, ms: [...atual.ms, ms].slice(-200) }, fechado: null }
  return {
    atual: { dia, ms: [ms] },
    fechado: atual?.ms.length ? { dia: atual.dia, mediana: mediana(atual.ms), n: atual.ms.length } : null,
  }
}

/** Do início da navegação até o campo aceitar texto. Sem dado pessoal. */
export function registrarAbertura(dia: string, ms: number) {
  try {
    const { atual, fechado } = somarAbertura(JSON.parse(localStorage.getItem(CHAVE_ABERTURA) ?? 'null'), dia, ms)
    localStorage.setItem(CHAVE_ABERTURA, JSON.stringify(atual))
    if (fechado) {
      fetch('/api/abertura', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(fechado),
      }).catch(() => {})
    }
  } catch {
    // medir nunca pode atrapalhar a abertura
  }
}
