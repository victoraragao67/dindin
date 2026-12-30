/**
 * Roda depois do `next build` e derruba o build se alguma regra saiu estragada.
 *
 * Em new RegExp(`...${CONSTANTE}\\b`), o SWC junta o texto e troca `\\b` por
 * barra + backspace: a regra nunca casa no app, embora passe no Vitest.
 * Conserto: escrever a expressão literal, /...\b/.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const PASTA = fileURLToPath(new URL('../.next', import.meta.url))
// Número ímpar de barras (3 ou mais) antes do b, ou uma barra e o backspace cru
const ESTRAGADA = /(?<!\\)\\\\(?:\\\\)*(?:\\b|\x08)/g

const achados = []
let lidos = 0
for (const parte of ['server', 'static']) {
  for (const nome of readdirSync(join(PASTA, parte), { recursive: true })) {
    if (!nome.endsWith('.js')) continue
    lidos++
    const codigo = readFileSync(join(PASTA, parte, nome), 'utf8')
    for (const m of codigo.matchAll(ESTRAGADA)) {
      achados.push(`${join(parte, nome)}: ${JSON.stringify(codigo.slice(Math.max(0, m.index - 30), m.index + 60))}`)
    }
  }
}

if (lidos === 0) achados.push('nenhum .js encontrado em .next')
if (achados.length > 0) {
  console.error(`Expressão regular estragada pelo build. Troque new RegExp(\`...\`) por uma literal:\n${achados.join('\n')}`)
  process.exit(1)
}
console.log(`Expressões regulares conferidas em ${lidos} arquivos.`)
