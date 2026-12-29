/**
 * Uma sincronização por vez. Pedido que chega no meio roda ao final, sem perder
 * o `comDados`; e depois de um gasto confirmado os dados são buscados de novo,
 * porque o saldo mudou.
 */

type Passos = {
  /** Já se sabe quem está usando? Sem isso não dá para subir a fila. */
  temDados(): boolean
  /** Sessão, saldo e categorias; false se não deu */
  buscar(): Promise<boolean>
  /** Sobe a fila; true se algum gasto foi confirmado agora */
  subir(): Promise<boolean>
  /** `faltaBuscar`: a última busca falhou e precisa ser repetida */
  aoFim(faltaBuscar: boolean): Promise<void>
}

export function criarSincronizador({ temDados, buscar, subir, aoFim }: Passos) {
  let rodando = false
  let pedido = false
  let querDados = false

  async function rodar() {
    while (pedido) {
      pedido = false
      if (querDados || !temDados()) {
        // Baixa antes de buscar: um pedido feito durante a busca vale por outra
        querDados = false
        let ok = false
        try { ok = await buscar() } finally { if (!ok) querDados = true }
        if (!ok) continue
      }
      if (await subir()) pedido = querDados = true
    }
    await aoFim(querDados)
  }

  return async function sincronizar(comDados: boolean): Promise<void> {
    pedido = true
    if (comDados) querDados = true
    if (rodando) return
    rodando = true
    try {
      // De novo se alguém pediu enquanto aoFim terminava
      while (pedido) await rodar()
    } finally {
      rodando = false
    }
  }
}
