// Igual ao size-[4.75rem] de mimus-mascote.tsx: as duas medidas precisam bater.
export const TAMANHO_MIMUS = 76;
export const MARGEM_MIMUS = 12;

export function topoSeguroMimus(
  largura: number,
  altura: number,
  baseToolbar: number,
): number | null {
  if (largura >= 768) return MARGEM_MIMUS;
  const topo = Math.max(MARGEM_MIMUS, baseToolbar + MARGEM_MIMUS);
  return topo + TAMANHO_MIMUS + MARGEM_MIMUS <= altura ? topo : null;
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
