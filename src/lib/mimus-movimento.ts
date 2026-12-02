export type PontoMimus = { x: number; y: number };
export type LimitesMimus = { esquerda: number; direita: number; topo: number; base: number };

export const TAMANHO_MIMUS = 72;

export function limitesMimus(largura: number, altura: number): LimitesMimus {
  const celular = largura < 768;
  const esquerda = celular ? 12 : 280;
  const direita = Math.max(esquerda, largura - TAMANHO_MIMUS - (celular ? 12 : 20));
  const topo = celular ? 76 : 16;
  // Reserva o canto inferior para safe area, feedback e ações fixas do painel.
  const base = Math.max(topo, altura - TAMANHO_MIMUS - (celular ? 148 : 116));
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
    { valor: Math.abs(limitado.x - limites.esquerda), ponto: { ...limitado, x: limites.esquerda } },
    { valor: Math.abs(limites.direita - limitado.x), ponto: { ...limitado, x: limites.direita } },
    { valor: Math.abs(limitado.y - limites.topo), ponto: { ...limitado, y: limites.topo } },
    { valor: Math.abs(limites.base - limitado.y), ponto: { ...limitado, y: limites.base } },
  ];
  return distancias.sort((a, b) => a.valor - b.valor)[0].ponto;
}

export function posicoesPasseioMimus(limites: LimitesMimus): PontoMimus[] {
  const meioX = (limites.esquerda + limites.direita) / 2;
  const meioY = (limites.topo + limites.base) / 2;
  return [
    { x: limites.direita, y: meioY },
    { x: limites.direita, y: limites.topo },
    { x: meioX, y: limites.topo },
    { x: limites.esquerda, y: limites.topo },
    { x: limites.esquerda, y: meioY },
    { x: limites.esquerda, y: limites.base },
    { x: meioX, y: limites.base },
    { x: limites.direita, y: limites.base },
  ];
}

export function pontoEstaNoPerimetro(ponto: PontoMimus, limites: LimitesMimus) {
  return (
    ponto.x === limites.esquerda ||
    ponto.x === limites.direita ||
    ponto.y === limites.topo ||
    ponto.y === limites.base
  );
}
