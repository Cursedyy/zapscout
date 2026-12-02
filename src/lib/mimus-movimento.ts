export const TAMANHO_MIMUS = 76;
export const MARGEM_MIMUS = 12;

export function topoSeguroMimus(largura: number, altura: number, baseToolbar: number) {
  if (largura >= 768) return MARGEM_MIMUS;
  return Math.min(
    Math.max(MARGEM_MIMUS, baseToolbar + MARGEM_MIMUS),
    Math.max(MARGEM_MIMUS, altura - TAMANHO_MIMUS - MARGEM_MIMUS),
  );
}

export function mimusInterageComRetangulo(
  topo: number,
  largura: number,
  retangulo: { esquerda: number; direita: number; topo: number; base: number },
) {
  const esquerda = largura - TAMANHO_MIMUS - MARGEM_MIMUS;
  return !(
    esquerda + TAMANHO_MIMUS <= retangulo.esquerda ||
    esquerda >= retangulo.direita ||
    topo + TAMANHO_MIMUS <= retangulo.topo ||
    topo >= retangulo.base
  );
}
