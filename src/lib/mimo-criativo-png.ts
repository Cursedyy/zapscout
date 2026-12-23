import { FORMATOS_CRIATIVO, type FormatoCriativo } from "./mimo-criativos-catalogo";

export const PASTA_PECAS = "/mimo/criativo-pecas";
export const pecaCriativo = (id: string) => `${PASTA_PECAS}/${id}.webp`;

const guardados = new Map<string, Promise<string>>();
/** Um SVG aberto como imagem não busca nada de fora: fotos e fonte precisam ir dentro dele. */
function embutir(url: string) {
  if (url.startsWith("data:")) return Promise.resolve(url);
  let dado = guardados.get(url);
  if (!dado) {
    dado = (async () => {
      const r = await fetch(url);
      if (!r.ok) throw new Error("Não foi possível abrir as fotos da arte. Tente de novo.");
      const arquivo = await r.blob();
      return new Promise<string>((ok, falha) => {
        const leitor = new FileReader();
        leitor.onload = () => ok(leitor.result as string);
        leitor.onerror = () => falha(new Error("Não foi possível abrir as fotos da arte."));
        leitor.readAsDataURL(arquivo);
      });
    })();
    dado.catch(() => guardados.delete(url));
    guardados.set(url, dado);
  }
  return dado;
}

/** Transforma a prévia (o próprio SVG da tela) em PNG no tamanho do anúncio. */
export async function criativoParaPng(svg: SVGSVGElement, formato: FormatoCriativo): Promise<Blob> {
  const { w, h } = FORMATOS_CRIATIVO[formato];
  const copia = svg.cloneNode(true) as SVGSVGElement;
  copia.removeAttribute("class");
  for (const imagem of copia.querySelectorAll("image"))
    imagem.setAttribute("href", await embutir(imagem.getAttribute("href") ?? ""));
  const estilo = document.createElementNS("http://www.w3.org/2000/svg", "style");
  const fonte = await embutir(`${PASTA_PECAS}/fredoka.woff2`);
  estilo.textContent = `@font-face{font-family:Fredoka;font-weight:300 700;src:url(${fonte}) format("woff2")}`;
  copia.prepend(estilo);
  const img = new Image();
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(copia))}`;
  await img.decode();
  const tela = document.createElement("canvas");
  tela.width = w;
  tela.height = h;
  const ctx = tela.getContext("2d");
  if (!ctx) throw new Error("Este navegador não conseguiu gerar a imagem.");
  // O Safari só desenha as fotos de dentro do SVG a partir da segunda vez.
  ctx.drawImage(img, 0, 0, w, h);
  await new Promise((ok) => setTimeout(ok, 120));
  ctx.clearRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);
  return new Promise((ok, falha) =>
    tela.toBlob(
      (b) => (b ? ok(b) : falha(new Error("Não foi possível gerar a imagem."))),
      "image/png",
    ),
  );
}
