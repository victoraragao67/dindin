import { createHash, randomBytes } from 'crypto'

/** 32 bytes aleatórios em base64url (43 caracteres). */
export function gerarToken(): string {
  return randomBytes(32).toString('base64url')
}

/** O banco só guarda este hash. Token tem 256 bits de entropia: SHA-256 basta. */
export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

/** Extrai o token de "Bearer <token>"; null se o formato não bater. */
export function tokenDoHeader(header: string | null): string | null {
  return header?.match(/^Bearer\s+([A-Za-z0-9_-]{43})$/i)?.[1] ?? null
}
