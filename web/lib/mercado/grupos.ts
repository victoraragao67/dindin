import { normalizar } from '../captura/texto'
import { GRUPOS } from '../notinha'

/** Corredor de cada item comum. Desconhecido = "Outros". Os grupos são os da notinha. */

export type Grupo = (typeof GRUPOS)[number]

const DICIONARIO: Record<Exclude<Grupo, 'Outros'>, string> = {
  Carnes: 'carne, carne moida, patinho, alcatra, picanha, contrafile, file mignon, coxao mole, acem, costela, maminha, cupim, frango, peito de frango, sobrecoxa, coxa, file de frango, asa de frango, peixe, tilapia, salmao, camarao, sardinha fresca, porco, lombo, linguica, hamburguer',
  Laticínios: 'leite, leite integral, leite desnatado, queijo, mussarela, requeijao, iogurte, manteiga, margarina, creme de leite, nata, ricota, parmesao, cream cheese, coalhada, danone',
  Hortifrúti: 'banana, maca, laranja, limao, mamao, manga, uva, abacaxi, melancia, melao, morango, pera, abacate, maracuja, kiwi, fruta, tomate, cebola, alho, batata, batata doce, cenoura, alface, rucula, couve, brocolis, couve flor, repolho, abobrinha, abobora, berinjela, pepino, pimentao, beterraba, mandioca, inhame, chuchu, espinafre, cheiro verde, salsinha, cebolinha, coentro, hortela, manjericao, gengibre, verdura, legume, salada, ovo',
  Padaria: 'pao, pao frances, pao de forma, pao de queijo, bolo, bisnaguinha, torrada, baguete, croissant, sonho',
  Mercearia: 'arroz, feijao, macarrao, massa, farinha, farinha de trigo, acucar, sal, cafe, cha, oleo, azeite, vinagre, molho, molho de tomate, extrato de tomate, tomate pelado, maionese, ketchup, mostarda, milho, ervilha, atum, sardinha, azeitona, palmito, leite condensado, leite de coco, leite em po, achocolatado, chocolate, chocolate em po, biscoito, bolacha, granola, aveia, cereal, tapioca, polvilho, fuba, cuscuz, amido, fermento, tempero, caldo, pimenta, oregano, canela, geleia, mel, doce de leite, gelatina, pipoca, castanha, amendoim, batata palha, salgadinho, adocante, lentilha, grao de bico, capsula de cafe, bala',
  Bebidas: 'agua, agua com gas, agua de coco, refrigerante, coca, coca cola, guarana, suco, cerveja, vinho, energetico, gin, vodka, whisky, espumante, agua tonica, kombucha, isotonico',
  Congelados: 'sorvete, pizza, lasanha, nugget, acai, polpa, polpa de fruta, batata congelada, batata frita, pao de queijo congelado, gelo, picole',
  Limpeza: 'detergente, sabao, sabao em po, sabao em barra, amaciante, desinfetante, agua sanitaria, alvejante, esponja, bucha, multiuso, limpador, limpa vidro, lustra movel, lava roupa, lava louca, alcool, alcool em gel, pano, pano de chao, vassoura, rodo, balde, desengordurante, inseticida, tira mancha, luva, palha de aco, bombril, cloro',
  Higiene: 'papel higienico, sabonete, shampoo, xampu, condicionador, creme dental, pasta de dente, escova de dente, fio dental, desodorante, absorvente, cotonete, haste flexivel, algodao, lamina, barbeador, hidratante, protetor solar, fralda, lenco umedecido, lenco de papel, enxaguante bucal, creme de barbear',
  Pets: 'racao, areia de gato, areia, petisco, sache, tapete higienico, antipulga, osso',
  Frios: 'presunto, mortadela, salame, peito de peru, blanquet, salsicha, linguica defumada, linguica calabresa, calabresa, bacon, copa, lombo canadense, frios',
  Casa: 'filme, filme plastico, papel aluminio, papel manteiga, papel toalha, papel filme, saco, saco de lixo, saco para alimento, descartavel, copo descartavel, prato descartavel, talher descartavel, guardanapo, pilha, lampada, vela, fosforo, isqueiro, filtro de cafe, coador, palito, pote, canudo, carvao, acendedor',
}

/** Palavras que parecem plural e não são */
const SEM_PLURAL = new Set('gas mais lapis tenis pires oculos ananas simples atlas virus onibus arroz tres mes'.split(' '))

/** "pães" → "pão", "detergentes" → "detergente". Serve para uma palavra. */
export function singular(palavra: string): string {
  const p = normalizar(palavra)
  if (p.length <= 3 || !p.endsWith('s') || SEM_PLURAL.has(p)) return palavra
  if (/(?:oe|ae)s$/.test(p)) return palavra.slice(0, -3) + 'ão'
  if (/[aeo]is$/.test(p)) return palavra.slice(0, -3) + p[p.length - 3] + 'l'
  if (/ns$/.test(p)) return palavra.slice(0, -2) + 'm'
  if (/(?:[aeiou]r|z)es$/.test(p)) return palavra.slice(0, -2)
  return /[aeiou]s$/.test(p) ? palavra.slice(0, -1) : palavra
}

/** Palavras do nome, sem acento, no singular e sem ligação */
export const palavras = (nome: string): string[] =>
  (normalizar(nome).match(/[a-z0-9]+/g) ?? []).map(p => normalizar(singular(p)))

const TERMOS = (Object.entries(DICIONARIO) as [Grupo, string][])
  .flatMap(([grupo, termos]) => termos.split(', ').map(t => ({ grupo, termo: palavras(t) })))

/** Por palavra: vale o termo que aparece primeiro no nome; no empate, o mais longo. */
function termoDe(nome: string): { grupo: Grupo; termo: string[] } | null {
  const ps = palavras(nome.replace(/-/g, ' '))
  for (let i = 0; i < ps.length; i++) {
    const aqui = TERMOS.filter(({ termo }) => termo.every((p, k) => ps[i + k] === p))
    if (aqui.length) return aqui.reduce((a, b) => (b.termo.length > a.termo.length ? b : a))
  }
  return null
}

export const grupoDe = (nome: string): Grupo => termoDe(nome)?.grupo ?? 'Outros'

/** O nome inteiro é um item conhecido? ("ovo" sim, "doritos" não) */
export const conhecido = (nome: string) => termoDe(nome)?.termo.length === palavras(nome).length
