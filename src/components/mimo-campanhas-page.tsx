import { useState, type ReactNode } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import {
  listarCampanhasMimo,
  prepararArteCampanhaMimo,
  redesCampanhaMimo,
  salvarCampanhaMimo,
} from "@/lib/mimo-campanhas.functions";
import {
  ARTE_GERAL,
  ARTES_MAX,
  BUCKET_CAMPANHAS,
  campanhaMimoSchema,
  situacaoCampanha,
  type ArteCampanha,
  type CampanhaMimoInput,
} from "@/lib/mimo-campanhas";
import { IMAGEM_DISPARO_MAX } from "@/lib/mimo-central-disparos";
import { Megaphone } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Textarea } from "./ui/textarea";
import { MimoCarregando } from "./mimo-carregando";
import { MimoAviso, MimoCabecalho, MimoSelo, mimoCampo, mimoCartao, type MimoTom } from "./mimo-ui";

type Arte = ArteCampanha & { url: string | null };
type Edicao = Omit<CampanhaMimoInput, "imagens"> & { imagens?: Arte[] };
const chave = ["mimo-campanhas-comerciais"];
const TOM_SITUACAO: Record<string, MimoTom> = {
  "Em vigor": "ativo",
  Programada: "atencao",
  Rascunho: "atencao",
};
const hojeLocal = () =>
  new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(new Date());
const dia = (s: string) => s.split("-").reverse().join("/");
const nova = (): Edicao => ({
  nome: "",
  inicio: hojeLocal(),
  fim: hojeLocal(),
  produtos: "",
  condicoes: "",
  status: "rascunho",
});

function Artes({ artes, children }: { artes: Arte[]; children?: (a: Arte) => ReactNode }) {
  return (
    <ul aria-label="Artes da campanha" className="flex flex-wrap gap-3">
      {artes.map((a) => (
        <li key={a.path} className="w-36 space-y-1 text-sm">
          {a.url ? (
            <img
              src={a.url}
              alt={`Arte: ${a.nome}`}
              className="h-36 w-36 rounded-lg border border-border object-contain"
            />
          ) : (
            <p className="text-xs text-muted-foreground">Não foi possível abrir a arte agora.</p>
          )}
          <p className="break-words">{a.nome}</p>
          {children?.(a)}
        </li>
      ))}
    </ul>
  );
}

/** Uma arte por rede e a geral. São elas que a "Campanha do mês" dos disparos envia. */
function CampoArtes({
  artes,
  mudar,
  aoEnviar,
}: {
  artes: Arte[];
  mudar: (f: (atuais: Arte[]) => Arte[]) => void;
  aoEnviar: (enviando: boolean) => void;
}) {
  const preparar = useServerFn(prepararArteCampanhaMimo),
    redes = useServerFn(redesCampanhaMimo);
  const lista = useQuery({ queryKey: [...chave, "redes"], queryFn: () => redes() });
  const [rede, setRede] = useState(ARTE_GERAL);
  const envio = useMutation({
    mutationFn: async (v: { arquivo: File; nome: string }) => {
      const mime = v.arquivo.type;
      if (mime !== "image/jpeg" && mime !== "image/png") throw Error("Use uma imagem JPG ou PNG.");
      if (v.arquivo.size > IMAGEM_DISPARO_MAX) throw Error("A imagem precisa ter até 5 MB.");
      if (artes.length >= ARTES_MAX && !artes.some((a) => a.nome === v.nome))
        throw Error(`Use no máximo ${ARTES_MAX} artes.`);
      const p = await preparar({ data: { mime, tamanho: v.arquivo.size } });
      const r = await supabase.storage
        .from(BUCKET_CAMPANHAS)
        .uploadToSignedUrl(p.path, p.token, v.arquivo, { contentType: mime });
      if (r.error) throw Error("Não foi possível enviar a arte. Tente de novo.");
      return { nome: v.nome, path: p.path, url: URL.createObjectURL(v.arquivo) };
    },
    onMutate: () => aoEnviar(true),
    onSuccess: (nova) => mudar((atuais) => [...atuais.filter((a) => a.nome !== nova.nome), nova]),
    onSettled: () => aoEnviar(false),
  });
  return (
    <section className="space-y-3 text-sm" aria-label="Artes">
      <p>
        Artes
        <span className="block text-xs text-muted-foreground">
          A Campanha do mês dos disparos envia a arte da rede da loja. A geral vale para as redes
          sem arte própria. JPG ou PNG, até 5 MB.
        </span>
      </p>
      {artes.length > 0 && (
        <Artes artes={artes}>
          {(a) => (
            <Button
              type="button"
              size="sm"
              variant="outline"
              aria-label={`Tirar arte: ${a.nome}`}
              onClick={() => mudar((atuais) => atuais.filter((x) => x.path !== a.path))}
            >
              Tirar
            </Button>
          )}
        </Artes>
      )}
      <div className="flex flex-wrap items-end gap-3">
        <label className="grid gap-2">
          Para qual rede
          <select
            className={cn(mimoCampo, "w-auto")}
            value={rede}
            onChange={(e) => setRede(e.target.value)}
          >
            <option value={ARTE_GERAL}>Geral (todas sem arte própria)</option>
            {(lista.data ?? []).map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-2">
          {artes.some((a) => a.nome === rede) ? "Trocar arte" : "Escolher arte"}
          <input
            type="file"
            accept="image/jpeg,image/png"
            className="block text-sm"
            disabled={envio.isPending}
            onChange={(e) => {
              const arquivo = e.target.files?.[0];
              e.target.value = "";
              if (arquivo) envio.mutate({ arquivo, nome: rede });
            }}
          />
        </label>
      </div>
      {envio.isPending && <p role="status">Enviando a arte…</p>}
      {lista.isError && <p className="text-destructive">{lista.error.message}</p>}
      {envio.isError && (
        <p role="alert" className="text-destructive">
          {envio.error.message}
        </p>
      )}
    </section>
  );
}

export function MimoCampanhasPage() {
  const listar = useServerFn(listarCampanhasMimo),
    salvar = useServerFn(salvarCampanhaMimo);
  const client = useQueryClient();
  const consulta = useQuery({ queryKey: chave, queryFn: () => listar() });
  const [edicao, setEdicao] = useState<Edicao | null>(null);
  const [erro, setErro] = useState("");
  const [enviandoArte, setEnviandoArte] = useState(false);
  const [filtro, setFiltro] = useState("atuais");
  const gravar = useMutation({
    mutationFn: (data: CampanhaMimoInput) => salvar({ data }),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: chave });
      setFiltro("todas");
      setEdicao(null);
      setErro("");
    },
    onError: (e) => setErro(e.message),
  });
  const hoje = hojeLocal();
  const campanhas = (consulta.data?.campanhas ?? []).filter(
    (c) =>
      filtro === "todas" ||
      (filtro === "rascunhos"
        ? c.status === "rascunho"
        : c.status === "publicada" && c.fim >= hoje),
  );
  const mudar = (campo: keyof CampanhaMimoInput, valor: string) =>
    setEdicao((atual) => (atual ? { ...atual, [campo]: valor } : null));
  return (
    <main className="mx-auto w-full max-w-6xl space-y-6 p-4 sm:p-6">
      <MimoCabecalho
        faixa="Marketing"
        titulo="Campanhas de vendas"
        icon={Megaphone}
        descricao="Consulte as promoções, os produtos e as condições comerciais da MiMo."
      >
        {consulta.data?.podeGerenciar && !edicao && (
          <Button
            onClick={() => {
              setEdicao(nova());
              setErro("");
            }}
          >
            Nova campanha
          </Button>
        )}
      </MimoCabecalho>
      {consulta.isPending && <MimoCarregando />}
      {consulta.isError && (
        <div role="alert" className={cn(mimoCartao, "space-y-3 text-sm")}>
          <p className="text-destructive">{consulta.error.message}</p>
          <Button variant="outline" onClick={() => void consulta.refetch()}>
            Tentar novamente
          </Button>
        </div>
      )}
      {edicao && (
        <form
          className={cn(mimoCartao, "space-y-4")}
          onSubmit={(e) => {
            e.preventDefault();
            const r = campanhaMimoSchema.safeParse(edicao);
            if (!r.success) {
              setErro(r.error.issues.map((i) => i.message).join(" "));
              return;
            }
            setErro("");
            gravar.mutate(r.data);
          }}
        >
          <h2 className="text-lg">{edicao.id ? "Editar campanha" : "Nova campanha"}</h2>
          <fieldset disabled={gravar.isPending} className="space-y-4">
            <label className="grid gap-2 text-sm">
              Nome da campanha
              <Input
                required
                minLength={3}
                maxLength={200}
                value={edicao.nome}
                onChange={(e) => mudar("nome", e.target.value)}
                placeholder="Ex.: Promoção de novembro"
              />
            </label>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="grid gap-2 text-sm">
                Início
                <Input
                  type="date"
                  required
                  value={edicao.inicio}
                  onChange={(e) => mudar("inicio", e.target.value)}
                />
              </label>
              <label className="grid gap-2 text-sm">
                Término
                <Input
                  type="date"
                  required
                  min={edicao.inicio}
                  value={edicao.fim}
                  onChange={(e) => mudar("fim", e.target.value)}
                />
              </label>
            </div>
            <label className="grid gap-2 text-sm">
              Produtos participantes
              <Textarea
                rows={5}
                maxLength={10000}
                value={edicao.produtos}
                onChange={(e) => mudar("produtos", e.target.value)}
                placeholder="Liste os produtos, kits e quantidades da promoção."
              />
            </label>
            <label className="grid gap-2 text-sm">
              Preços e condições promocionais
              <Textarea
                rows={6}
                maxLength={10000}
                value={edicao.condicoes}
                onChange={(e) => mudar("condicoes", e.target.value)}
                placeholder="Informe preços, descontos, pedido mínimo, pagamento, frete e restrições."
              />
            </label>
            <CampoArtes
              key={edicao.id ?? "nova"}
              artes={edicao.imagens ?? []}
              mudar={(f) => setEdicao((e) => (e ? { ...e, imagens: f(e.imagens ?? []) } : null))}
              aoEnviar={setEnviandoArte}
            />
            <label className="grid gap-2 text-sm">
              Disponibilidade
              <select
                className={mimoCampo}
                value={edicao.status}
                onChange={(e) => mudar("status", e.target.value)}
              >
                <option value="rascunho">Rascunho — visível à gestão e ao marketing</option>
                <option value="publicada">Publicada — disponível à equipe</option>
                <option value="arquivada">Arquivada — guardar no histórico</option>
              </select>
            </label>
            <p className="text-xs text-muted-foreground">
              A campanha publicada aparece para a equipe. A vigência indica se está programada, em
              vigor ou encerrada.
            </p>
            {erro && (
              <MimoAviso tom="erro" role="alert">
                {erro}
              </MimoAviso>
            )}
            <div className="flex flex-wrap gap-3">
              <Button type="submit" disabled={enviandoArte}>
                {gravar.isPending ? "Salvando…" : "Salvar campanha"}
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setEdicao(null);
                  setErro("");
                }}
              >
                Cancelar
              </Button>
            </div>
          </fieldset>
        </form>
      )}
      {consulta.data && (
        <>
          <label className="flex flex-wrap items-center gap-3 text-sm">
            Mostrar
            <select
              className={cn(mimoCampo, "w-auto")}
              value={filtro}
              onChange={(e) => setFiltro(e.target.value)}
            >
              <option value="atuais">Em vigor e programadas</option>
              <option value="todas">Todas as campanhas</option>
              {consulta.data.podeGerenciar && <option value="rascunhos">Rascunhos</option>}
            </select>
          </label>
          {!campanhas.length && (
            <div className="grid place-items-center rounded-2xl border border-dashed border-border bg-card/60 p-8 text-center">
              <div className="max-w-md">
                <div className="mx-auto mb-3 grid size-12 place-items-center rounded-xl bg-primary/15 text-primary">
                  <Megaphone aria-hidden="true" className="size-6" />
                </div>
                <p className="text-sm text-muted-foreground">
                  Nenhuma campanha neste filtro.
                  {consulta.data.podeGerenciar
                    ? " Use Nova campanha para cadastrar a promoção do mês."
                    : " As promoções publicadas pela gestão aparecerão aqui."}
                </p>
              </div>
            </div>
          )}
          <div className="grid gap-4">
            {campanhas.map((c) => (
              <article key={c.id} className={cn(mimoCartao, "space-y-4")}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <MimoSelo tom={TOM_SITUACAO[situacaoCampanha(c, hoje)] ?? "neutro"}>
                      {situacaoCampanha(c, hoje)}
                    </MimoSelo>
                    <h2 className="mt-2 break-words text-xl">{c.nome}</h2>
                    <p className="mt-1 text-sm text-muted-foreground">
                      {dia(c.inicio)} a {dia(c.fim)}
                    </p>
                  </div>
                  {consulta.data.podeGerenciar && (
                    <Button
                      variant="outline"
                      disabled={gravar.isPending}
                      onClick={() => {
                        setEdicao(c);
                        setErro("");
                      }}
                    >
                      Editar
                    </Button>
                  )}
                </div>
                <div className="grid gap-3 md:grid-cols-2">
                  <section className="rounded-xl bg-muted/60 px-4 py-3">
                    <h3 className="text-sm">Produtos participantes</h3>
                    <p className="mt-2 whitespace-pre-wrap break-words text-sm">
                      {c.produtos || "Ainda não informado."}
                    </p>
                  </section>
                  <section className="rounded-xl bg-muted/60 px-4 py-3">
                    <h3 className="text-sm">Preços e condições</h3>
                    <p className="mt-2 whitespace-pre-wrap break-words text-sm">
                      {c.condicoes || "Ainda não informado."}
                    </p>
                  </section>
                </div>
                {!!c.imagens?.length && <Artes artes={c.imagens} />}
              </article>
            ))}
          </div>
        </>
      )}
    </main>
  );
}
