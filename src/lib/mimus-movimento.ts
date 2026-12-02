export type PontoMimus = { x: number; y: number };
export type LimitesMimus = { esquerda: number; direita: number; topo: number; base: number };

export const TAMANHO_MIMUS = 72;
export const PARTE_VISIVEL_MIMUS = 56;

export function limitesMimus(largura: number, altura: number): LimitesMimus {
  const celular = largura < 768;
  // Nas bordas externas apenas 56 px ficam dentro da viewport. O alvo completo
  // entra ao interagir; assim o passeio não cobre o conteúdo central.
  const esquerda = celular ? -(TAMANHO_MIMUS - PARTE_VISIVEL_MIMUS) : 280;
  const direita = Math.max(esquerda, largura - PARTE_VISIVEL_MIMUS);
  const topo = -(TAMANHO_MIMUS - PARTE_VISIVEL_MIMUS);
  const base = altura - PARTE_VISIVEL_MIMUS;
  return { esquerda, direita, topo, base };
}

export function limitarPontoMimus(ponto: PontoMimus, limites: LimitesMimus): PontoMimus {
  return {
    x: Math.min(limites.direita, Math.max(limites.esquerda, ponto.x)),
    y: Math.min(limites.base, Math.max(limites.topo, ponto.y)),
  };
}

export function encaixarMimusNaBorda(ponto: PontoMimus, limites: LimitesMimus): PontoMimus {
  const limitado = limitarPontoMimus(ponto, limites);
  const distancias = [
    { valor: Math.abs(limites.direita - limitado.x), ponto: { ...limitado, x: limites.direita } },
    { valor: Math.abs(limites.base - limitado.y), ponto: { ...limitado, y: limites.base } },
  ];
  if (limites.esquerda >= 0) {
    distancias.push({
      valor: Math.abs(limitado.y - limites.topo),
      ponto: { ...limitado, y: limites.topo },
    });
  }
  return distancias.sort((a, b) => a.valor - b.valor)[0].ponto;
}

export function posicoesPasseioMimus(limites: LimitesMimus): PontoMimus[] {
  const meioX = (limites.esquerda + limites.direita) / 2;
  const meioY = (limites.topo + limites.base) / 2;
  const comuns = [
    { x: limites.direita, y: meioY },
    { x: limites.direita, y: limites.topo },
    { x: meioX, y: limites.base },
  ];
  // No shell móvel, o topo direito pertence à toolbar e pode conter o sino.
  // O passeio usa as laterais abaixo dela e a base; drag manual continua livre.
  return limites.esquerda < 0
    ? [
        {
          x: limites.direita,
          y: Math.max(96, limites.topo + (limites.base - limites.topo) * 0.35),
        },
        { x: limites.direita, y: Math.max(96, limites.topo + (limites.base - limites.topo) * 0.7) },
        { x: meioX, y: limites.base },
      ]
    : comuns;
}

export function pontoInterageComRetangulo(
  ponto: PontoMimus,
  retangulo: { esquerda: number; direita: number; topo: number; base: number },
) {
  return !(
    ponto.x + TAMANHO_MIMUS <= retangulo.esquerda ||
    ponto.x >= retangulo.direita ||
    ponto.y + TAMANHO_MIMUS <= retangulo.topo ||
    ponto.y >= retangulo.base
  );
}

export function pontoEstaNoPerimetro(ponto: PontoMimus, limites: LimitesMimus) {
  return (
    ponto.x === limites.esquerda ||
    ponto.x === limites.direita ||
    ponto.y === limites.topo ||
    ponto.y === limites.base
  );
}

export function pontoInterageComConteudoCentral(
  ponto: PontoMimus,
  largura: number,
  altura: number,
) {
  const celular = largura < 768;
  const conteudo = celular
    ? {
        esquerda: PARTE_VISIVEL_MIMUS,
        direita: largura - PARTE_VISIVEL_MIMUS,
        topo: 64,
        base: altura - 120,
      }
    : { esquerda: 256, direita: largura - 64, topo: 64, base: altura - 96 };
  return pontoInterageComRetangulo(ponto, conteudo);
}
