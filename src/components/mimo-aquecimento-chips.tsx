import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Flame } from "lucide-react";
import { Button } from "./ui/button";
import { MimoAviso, MimoSelo } from "./mimo-ui";
import { configurarAquecimentoMimo, painelAquecimentoMimo } from "@/lib/mimo-aquecimento.functions";
import { AQUECIMENTO, somarDias } from "@/lib/mimo-aquecimento";
import type { VinculoPainel } from "@/lib/mimo-numeros-disparo";

const diaMes = (data: string) => `${data.slice(8, 10)}/${data.slice(5, 7)}`;
const horaSP = (iso: string) =>
  new Date(iso).toLocaleTimeString("pt-BR", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "America/Sao_Paulo",
  });

/**
 * Aquecimento automático: os chips de disparo conversam entre si em ritmo de uso normal.
 * O administrador liga, escolhe até quando e desliga; o gestor só acompanha.
 */
export function MimoAquecimentoChips({
  administrador,
  chips,
}: {
  administrador: boolean;
  chips: VinculoPainel[];
}) {
  const painel = useServerFn(painelAquecimentoMimo),
    configurar = useServerFn(configurarAquecimentoMimo);
  const q = useQuery({
    queryKey: ["mimo-aquecimento"],
    queryFn: () => painel(),
    retry: false,
    refetchInterval: 60_000,
  });
  const [ate, setAte] = useState(""),
    [ocupado, setOcupado] = useState(false),
    [erro, setErro] = useState("");

  const d = q.data?.disponivel ? q.data : null;
  const ativos = chips.filter((c) => c.ativo);
  const nome = (id: string) => {
    const i = chips.findIndex((c) => c.id === id);
    return i >= 0 ? `Chip ${i + 1}` : "Chip removido";
  };
  const ligado = !!d?.ativo && !!d.ate && d.ate >= d.hoje;
  const dataEscolhida = ate || (d ? (ligado && d.ate ? d.ate : somarDias(d.hoje, 7)) : "");

  async function salvar(ativo: boolean) {
    if (!d) return;
    setOcupado(true);
    setErro("");
    try {
      await configurar({ data: { ativo, ate: dataEscolhida || d.hoje } });
      setAte("");
      await q.refetch();
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não foi possível salvar.");
    } finally {
      setOcupado(false);
    }
  }

  return (
    <section
      aria-labelledby="aquecimento-titulo"
      className="space-y-3 rounded-xl border border-border p-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="max-w-xl space-y-1">
          <h3 id="aquecimento-titulo" className="flex items-center gap-2 font-medium">
            <Flame aria-hidden="true" className="size-4 text-primary" />
            Aquecimento automático
          </h3>
          <p className="text-sm text-muted-foreground">
            Os chips trocam mensagens curtas entre si todos os dias, das {AQUECIMENTO.horaInicio}h
            às {AQUECIMENTO.horaFim}h, como num uso normal (cerca de 20 a 30 por chip por dia).
            Essas conversas não viram lead.
          </p>
        </div>
        {d && (
          <MimoSelo tom={ligado ? "ativo" : "neutro"}>
            {ligado && d.ate
              ? `Ligado até ${diaMes(d.ate)}`
              : d.ativo && d.ate
                ? `Terminou em ${diaMes(d.ate)}`
                : "Desligado"}
          </MimoSelo>
        )}
      </div>

      {q.isPending ? (
        <p role="status" className="text-sm text-muted-foreground">
          Consultando o aquecimento…
        </p>
      ) : q.isError ? (
        <MimoAviso tom="erro" role="alert">
          Não foi possível consultar o aquecimento.
        </MimoAviso>
      ) : !d ? (
        <MimoAviso tom="atencao">
          {q.data && !q.data.disponivel ? q.data.motivo : "Configuração pendente."}
        </MimoAviso>
      ) : (
        <>
          {chips.length > 0 && (
            <p className="text-sm tabular-nums">
              Hoje:{" "}
              {chips.map((c) => `${nome(c.id)} enviou ${d.enviadasHoje[c.id] ?? 0}`).join(" · ")}
              {d.falhasHoje > 0 && ` · ${d.falhasHoje} sem envio`}
            </p>
          )}

          {d.ultimas.length > 0 && (
            <ul aria-label="Últimas mensagens do aquecimento" className="space-y-1 text-sm">
              {d.ultimas.map((m) => (
                <li key={m.id} className="text-muted-foreground">
                  <span className="tabular-nums">{horaSP(m.quando)}</span> · {nome(m.de_vinculo)} →{" "}
                  {nome(m.para_vinculo)}: “{m.texto}”
                  {m.estado === "falha" && (
                    <span className="text-destructive"> (não saiu: {m.motivo})</span>
                  )}
                  {m.estado === "cancelada" && <span> (cancelada)</span>}
                </li>
              ))}
            </ul>
          )}

          {administrador &&
            (ativos.length < 2 ? (
              <p className="text-sm text-muted-foreground">
                Conecte pelo menos 2 chips para ligar o aquecimento.
              </p>
            ) : (
              <div className="flex flex-wrap items-end gap-2">
                <label className="space-y-1 text-sm">
                  <span className="block">Aquecer até</span>
                  <input
                    type="date"
                    className="h-9 rounded-md border border-input bg-background px-3 tabular-nums"
                    value={dataEscolhida}
                    min={d.hoje}
                    max={somarDias(d.hoje, AQUECIMENTO.maxDias)}
                    disabled={ocupado}
                    onChange={(e) => setAte(e.target.value)}
                  />
                </label>
                <Button disabled={ocupado || !dataEscolhida} onClick={() => void salvar(true)}>
                  {ligado ? "Salvar data" : "Ligar aquecimento"}
                </Button>
                {ligado && (
                  <Button variant="outline" disabled={ocupado} onClick={() => void salvar(false)}>
                    Desligar
                  </Button>
                )}
              </div>
            ))}
        </>
      )}

      {erro && (
        <MimoAviso tom="erro" role="alert">
          {erro}
        </MimoAviso>
      )}
    </section>
  );
}
