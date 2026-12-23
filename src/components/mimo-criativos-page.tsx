import { useRef, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Copy, Download, Loader2, Sparkles, WandSparkles } from "lucide-react";
import { toast } from "sonner";
import {
  gerarCenarioMimo,
  gerarCriativosMimo,
  usarCriativoMimo,
} from "@/lib/mimo-criativos.functions";
import { PEDIDO_CRIATIVO_MAX } from "@/lib/mimo-criativos";
import {
  FORMATOS_CRIATIVO,
  type Criativo,
  type FormatoCriativo,
} from "@/lib/mimo-criativos-catalogo";
import { criativoParaPng, PASTA_PECAS, pecaCriativo } from "@/lib/mimo-criativo-png";
import { CriativoArte } from "./mimo-criativo-arte";
import { MimoAviso, MimoCabecalho, mimoCartao } from "./mimo-ui";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Textarea } from "./ui/textarea";

const EXEMPLOS = [
  "Volta às aulas para lojistas: programar o pedido de janeiro com barrinhas e geleias",
  "Distribuidores de SP e do Sul: a linha MiMo completa com um fornecedor só",
  "Display de barrinhas no caixa de academias e cafeterias",
];
const FORMATOS = Object.keys(FORMATOS_CRIATIVO) as FormatoCriativo[];

type Arte = {
  id: string;
  criativo: Criativo;
  cenario?: string;
  situacao?: "gerando";
  falha?: string;
};
const mensagem = (erro: unknown) =>
  erro instanceof Error ? erro.message : "Algo deu errado. Tente de novo.";

function nomeArquivo(c: Criativo, formato: FormatoCriativo) {
  const nome = c.titulo
    .join(" ")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return `mimo-${nome}-${formato}.png`;
}

function CartaoArte({
  arte,
  aoAjustar,
  aoBaixar,
}: {
  arte: Arte;
  aoBaixar: () => void;
  aoAjustar: (pedido: string) => Promise<unknown>;
}) {
  const { criativo: c } = arte;
  const desenhos = useRef<Partial<Record<FormatoCriativo, SVGSVGElement | null>>>({});
  const [ajuste, setAjuste] = useState("");
  const baixar = useMutation({
    mutationFn: async (formato: FormatoCriativo) => {
      const svg = desenhos.current[formato];
      if (!svg) return;
      const url = URL.createObjectURL(await criativoParaPng(svg, formato));
      const link = document.createElement("a");
      link.href = url;
      link.download = nomeArquivo(c, formato);
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      aoBaixar();
    },
    onError: (e) => toast.error(mensagem(e)),
  });
  const ajustar = useMutation({ mutationFn: aoAjustar, onSuccess: () => setAjuste("") });
  const copiar = async () => {
    const { titulo, texto, mensagem: pronta } = c.anuncio;
    try {
      await navigator.clipboard.writeText(
        `Título: ${titulo}\n\nTexto: ${texto}${pronta ? `\n\nMensagem pronta: ${pronta}` : ""}`,
      );
      toast.success("Texto do anúncio copiado.");
    } catch {
      toast.error("Não foi possível copiar. Selecione o texto e copie.");
    }
  };
  return (
    <article aria-label={c.titulo.join(" ")} className={`${mimoCartao} space-y-4`}>
      <div className="grid grid-cols-2 items-start gap-3">
        {FORMATOS.map((formato) => (
          <div key={formato} className="space-y-2">
            <CriativoArte
              ref={(el) => {
                desenhos.current[formato] = el;
              }}
              criativo={c}
              formato={formato}
              imagem={pecaCriativo}
              cenario={arte.cenario}
              className="h-auto w-full rounded-lg border border-border"
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="w-full"
              disabled={baixar.isPending || arte.situacao === "gerando"}
              onClick={() => baixar.mutate(formato)}
            >
              <Download aria-hidden="true" /> {FORMATOS_CRIATIVO[formato].nome}
            </Button>
          </div>
        ))}
      </div>
      {arte.situacao === "gerando" && (
        <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 aria-hidden="true" className="size-4 animate-spin" /> Criando o cenário…
        </p>
      )}
      {arte.falha && (
        <p role="status" className="text-sm text-muted-foreground">
          O cenário com IA não ficou pronto. A arte usa o fundo padrão. {arte.falha}
        </p>
      )}
      <div className="space-y-1 rounded-xl bg-muted/60 p-4 text-sm">
        <p className="font-medium">{c.anuncio.titulo}</p>
        <p className="whitespace-pre-line">{c.anuncio.texto}</p>
        {c.anuncio.mensagem && (
          <p className="text-muted-foreground">Mensagem pronta: {c.anuncio.mensagem}</p>
        )}
        <Button type="button" variant="ghost" size="sm" className="-ml-3" onClick={copiar}>
          <Copy aria-hidden="true" /> Copiar texto
        </Button>
      </div>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (ajuste.trim().length >= 3) ajustar.mutate(ajuste.trim());
        }}
      >
        <Input
          aria-label="O que mudar nesta arte"
          placeholder="O que mudar? Ex.: fundo laranja, só geleias"
          value={ajuste}
          maxLength={PEDIDO_CRIATIVO_MAX}
          onChange={(e) => setAjuste(e.target.value)}
        />
        <Button
          type="submit"
          variant="outline"
          disabled={ajustar.isPending || ajuste.trim().length < 3}
        >
          {ajustar.isPending ? "Ajustando…" : "Ajustar"}
        </Button>
      </form>
      {ajustar.isError && (
        <MimoAviso tom="erro" role="alert">
          {mensagem(ajustar.error)}
        </MimoAviso>
      )}
    </article>
  );
}

export function MimoCriativosPage() {
  const gerar = useServerFn(gerarCriativosMimo);
  const cenario = useServerFn(gerarCenarioMimo);
  const usar = useServerFn(usarCriativoMimo);
  const [pedido, setPedido] = useState("");
  const [artes, setArtes] = useState<Arte[]>([]);

  /** O cenário chega depois; até lá, e se falhar, vale o fundo desenhado. */
  const buscarCenario = async ({ id, criativo }: Arte) => {
    const mudar = (novo: Partial<Arte>) =>
      setArtes((atuais) => atuais.map((a) => (a.id === id ? { ...a, ...novo } : a)));
    mudar({ situacao: "gerando" });
    try {
      mudar({
        cenario: await cenario({ data: { cenario: criativo.cenario } }),
        situacao: undefined,
      });
    } catch (e) {
      mudar({ situacao: undefined, falha: mensagem(e) });
    }
  };
  const criar = useMutation({
    mutationFn: (texto: string) => gerar({ data: { pedido: texto } }),
    onSuccess: (novas: Arte[]) => {
      setArtes(novas);
      for (const a of novas) if (a.criativo.cenario) void buscarCenario(a);
    },
  });
  const ajustar = async (arte: Arte, texto: string) => {
    const [nova] = await gerar({ data: { pedido: texto, base: arte.criativo } });
    const { criativo } = nova;
    const mesmoCenario = criativo.cenario === arte.criativo.cenario;
    const ajustada: Arte = { ...nova, cenario: mesmoCenario ? arte.cenario : undefined };
    setArtes((atuais) => atuais.map((a) => (a.id === arte.id ? ajustada : a)));
    if (criativo.cenario && !ajustada.cenario) void buscarCenario(ajustada);
  };

  return (
    <section aria-labelledby="titulo-criativos" className="mx-auto max-w-6xl space-y-6 p-4 md:p-8">
      {/* A mesma fonte vai dentro do PNG: a prévia e o arquivo saem iguais mesmo sem o tema da marca. */}
      <style>{`@font-face{font-family:Fredoka;font-weight:300 700;src:url(${PASTA_PECAS}/fredoka.woff2) format("woff2")}`}</style>
      <MimoCabecalho
        faixa="Marketing"
        titulo="Gerador de criativos"
        id="titulo-criativos"
        icon={WandSparkles}
        descricao="Descreva o anúncio. A IA monta 3 opções em Feed e Stories, com as fotos reais dos produtos e o texto pronto."
      />
      <form
        className={`${mimoCartao} space-y-3`}
        onSubmit={(e) => {
          e.preventDefault();
          if (pedido.trim().length >= 3) criar.mutate(pedido.trim());
        }}
      >
        <label htmlFor="pedido-criativo" className="block text-sm font-medium">
          O que você quer anunciar?
        </label>
        <Textarea
          id="pedido-criativo"
          rows={3}
          maxLength={PEDIDO_CRIATIVO_MAX}
          value={pedido}
          onChange={(e) => setPedido(e.target.value)}
          placeholder="Diga o tema, para quem é e quais produtos."
          aria-describedby="ajuda-criativo"
        />
        <p id="ajuda-criativo" className="text-xs text-muted-foreground">
          Arte de revenda sai sem preço. Para o consumidor, o preço só aparece se você escrever o
          valor aqui.
        </p>
        <div className="flex flex-wrap gap-2">
          {EXEMPLOS.map((e) => (
            <button
              key={e}
              type="button"
              onClick={() => setPedido(e)}
              className="rounded-full border border-border px-3 py-1.5 text-left text-xs transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {e}
            </button>
          ))}
        </div>
        <Button type="submit" disabled={criar.isPending || pedido.trim().length < 3}>
          {criar.isPending ? (
            <Loader2 aria-hidden="true" className="animate-spin" />
          ) : (
            <Sparkles aria-hidden="true" />
          )}
          {criar.isPending ? "Criando as artes, leva uns 30 segundos…" : "Gerar criativos"}
        </Button>
      </form>
      {criar.isError && (
        <MimoAviso tom="erro" role="alert">
          {mensagem(criar.error)}
        </MimoAviso>
      )}
      {artes.length > 0 && (
        <>
          <p className="text-sm text-muted-foreground">
            Baixe só o que for usar: as artes somem ao sair desta tela, mas o gerador aprende com o
            que você baixa e com os ajustes que pede.
          </p>
          <div className="grid gap-5 xl:grid-cols-2">
            {artes.map((a) => (
              <CartaoArte
                key={a.id}
                arte={a}
                aoAjustar={(texto) => ajustar(a, texto)}
                // Só ensina o gerador: se falhar, o arquivo já foi baixado.
                aoBaixar={() => void usar({ data: { id: a.id } }).catch(() => {})}
              />
            ))}
          </div>
        </>
      )}
    </section>
  );
}
