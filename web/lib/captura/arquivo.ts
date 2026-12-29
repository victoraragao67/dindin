/** Regras do arquivo recebido: tamanho, tipo pelo conteúdo e limite por dia. Sem I/O. */

export type TipoArquivo = 'audio' | 'foto'

export const LIMITE_DIA: Record<TipoArquivo, number> = { audio: 60, foto: 15 }

/**
 * Áudio: 2 minutos no pior caso (128 kbps) dão 2 MB. O servidor não decodifica
 * o arquivo, então o tempo é garantido pelo tamanho.
 */
export const LIMITE_BYTES: Record<TipoArquivo, number> = { audio: 2_500_000, foto: 5_000_000 }

/** O tipo vem dos primeiros bytes, não do que o cliente diz. null = não aceito. */
export function tipoDoConteudo(b: Uint8Array, tipo: TipoArquivo): string | null {
  const ascii = (de: number, ate: number) => String.fromCharCode(...Array.from(b.subarray(de, ate)))
  const comeca = (...bytes: number[]) => bytes.every((x, i) => b[i] === x)
  if (tipo === 'audio') {
    if (comeca(0x1a, 0x45, 0xdf, 0xa3)) return 'audio/webm'
    // O Safari grava audio/mp4; o Gemini lista o mesmo formato como m4a
    if (ascii(4, 8) === 'ftyp') return 'audio/m4a'
    if (ascii(0, 4) === 'OggS') return 'audio/ogg'
    return null
  }
  if (comeca(0xff, 0xd8, 0xff)) return 'image/jpeg'
  if (comeca(0x89, 0x50, 0x4e, 0x47)) return 'image/png'
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp'
  return null
}

/** Os gastos de um áudio nascem com a mesma hora: cada hora é um envio. */
export const contarEnvios = (criadas: { created_at: string }[]) => new Set(criadas.map(c => c.created_at)).size
