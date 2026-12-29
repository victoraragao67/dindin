/**
 * "+" do Painel → campo da conversa, já com o teclado aberto.
 *
 * O iPhone só abre o teclado se o foco acontecer no próprio toque, e o campo de
 * verdade só existe depois da troca de tela. Um campo provisório recebe o foco
 * no toque e a conversa o assume, com o que já tiver sido digitado.
 */
const CHAVE = 'dindin_escrever'
const ID = 'campo-provisorio'
/** Se a troca de tela falhar, o provisório não pode ficar para trás */
const DESISTE_MS = 5000

export function prepararCampo() {
  try { sessionStorage.setItem(CHAVE, '1') } catch {}
  document.getElementById(ID)?.remove()
  const provisorio = document.createElement('input')
  provisorio.id = ID
  provisorio.type = 'text'
  provisorio.maxLength = 500
  provisorio.autocomplete = 'off'
  provisorio.setAttribute('aria-label', 'O que você gastou')
  // 16px: abaixo disso o Safari dá zoom
  provisorio.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;border:0;padding:0;font-size:16px'
  document.body.appendChild(provisorio)
  provisorio.focus({ preventScroll: true })
  setTimeout(() => provisorio.remove(), DESISTE_MS)
}

export function assumirCampo(campo: HTMLInputElement | null) {
  let pedido = false
  try {
    pedido = sessionStorage.getItem(CHAVE) === '1'
    sessionStorage.removeItem(CHAVE)
  } catch {}
  const provisorio = document.getElementById(ID) as HTMLInputElement | null
  if (campo && (pedido || provisorio)) {
    if (provisorio?.value && !campo.value) campo.value = provisorio.value
    campo.focus()
  }
  provisorio?.remove()
}
