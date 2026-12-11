import { useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Sparkles } from "lucide-react";
import { Button } from "./ui/button";
import { MimoAviso, mimoCampo } from "./mimo-ui";
import { cn } from "@/lib/utils";
import {
  configurarChipCentralMimo,
  dividirFilaCentralMimo,
  editarCampanhaCentralMimo,
  estadoCampanhaCentralMimo,
  interpretarComandoCentralMimo,
  moverFilaCentralMimo,
  trocarChipCampanhaCentralMimo,
} from "@/lib/mimo-central-disparos.functions";
import type { ChamadaComando, PlanoComando } from "@/lib/mimo-central-comandos";

type Resultado = { ok: boolean; texto: string };

/**
 * Caixa de comandos da Central (Fase 2): o administrador escreve o que quer ("pausa o chip 3",
 * "sobe o limite da Bio Mundo para 8"), a IA monta um plano com ações de uma lista fechada e
 * nada acontece até ele clicar em "Confirmar e executar". Cada ação passa pela mesma função de
 * servidor do botão correspondente, em ordem, e para na primeira que falhar.
 */
export function MimoCentralComandos({ recarregar }: { recarregar: () => Promise<void> }) {
  const interpretar = useServerFn(interpretarComandoCentralMimo),
    configurar = useServerFn(configurarChipCentralMimo),
    estado = useServerFn(estadoCampanhaCentralMimo),
    editar = useServerFn(editarCampanhaCentralMimo),
    trocar = useServerFn(trocarChipCampanhaCentralMimo),
    mover = useServerFn(moverFilaCentralMimo),
    dividir = useServerFn(dividirFilaCentralMimo);
  const [texto, setTexto] = useState(""),
    [plano, setPlano] = useState<PlanoComando | null>(null),
    [resultados, setResultados] = useState<Resultado[]>([]),
    [ocupado, setOcupado] = useState<"" | "interpretando" | "executando">(""),
    [erro, setErro] = useState("");
  const trava = useRef(false);

  async function chamar(c: ChamadaComando) {
    switch (c.fn) {
      case "configurarChip":
        return configurar({ data: c.data });
      case "estadoCampanha":
        return estado({ data: c.data });
      case "editarCampanha":
        return editar({ data: c.data });
      case "trocarChipCampanha":
        return trocar({ data: c.data });
      case "moverFila":
        return mover({ data: c.data });
      case "dividirFila":
        return dividir({ data: c.data });
    }
  }

  async function comTrava(tipo: "interpretando" | "executando", fn: () => Promise<void>) {
    if (trava.current) return;
    trava.current = true;
    setOcupado(tipo);
    setErro("");
    try {
      await fn();
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não foi possível concluir.");
    } finally {
      trava.current = false;
      setOcupado("");
    }
  }

  const executar = () =>
    comTrava("executando", async () => {
      if (!plano) return;
      const feitos: Resultado[] = [];
      for (const a of plano.acoes) {
        try {
          await chamar(a.chamada);
          feitos.push({ ok: true, texto: a.descricao });
          setResultados([...feitos]);
        } catch (e) {
          feitos.push({
            ok: false,
            texto: `${a.descricao}: ${e instanceof Error ? e.message : "falhou"}`,
          });
          setResultados([...feitos]);
          break;
        }
      }
      setPlano(null);
      await recarregar();
    });

  return (
    <section
      aria-labelledby="central-comandos-titulo"
      className="space-y-3 rounded-xl border border-border p-4"
    >
      <h3 id="central-comandos-titulo" className="flex items-center gap-2 font-medium">
        <Sparkles aria-hidden="true" className="size-4 text-primary" />
        Pedir à central
      </h3>
      <form
        className="space-y-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (texto.trim().length < 3) return;
          void comTrava("interpretando", async () => {
            setResultados([]);
            setPlano(null);
            setPlano(await interpretar({ data: { texto: texto.trim() } }));
          });
        }}
      >
        <label className="block space-y-1 text-sm">
          <span className="block text-muted-foreground">
            Escreva o que quer fazer. Ex.: “pausa o chip 3”, “sobe o limite da Bio Mundo para 8”,
            “divide a fila da Mundo Verde chip 1 com o chip 4”. Nada é feito sem você confirmar.
          </span>
          <textarea
            aria-label="Pedido para a central"
            className={cn(mimoCampo, "h-20 py-2")}
            maxLength={500}
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
          />
        </label>
        <Button size="sm" type="submit" disabled={!!ocupado || texto.trim().length < 3}>
          {ocupado === "interpretando" ? "Entendendo…" : "Ver o que será feito"}
        </Button>
      </form>

      {erro && (
        <MimoAviso tom="erro" role="alert">
          {erro}
        </MimoAviso>
      )}

      {plano && (
        <div role="alertdialog" aria-label="Plano do comando" className="space-y-2 text-sm">
          {plano.resposta && <p>{plano.resposta}</p>}
          {plano.acoes.length > 0 && (
            <ol className="list-decimal space-y-1 pl-5">
              {plano.acoes.map((a, i) => (
                <li key={i}>
                  {a.descricao}
                  {a.aviso && (
                    <strong className="block font-medium text-[var(--warning)]">{a.aviso}</strong>
                  )}
                </li>
              ))}
            </ol>
          )}
          {plano.recusadas.length > 0 && (
            <ul className="space-y-0.5 text-muted-foreground">
              {plano.recusadas.map((r, i) => (
                <li key={i}>Não incluído: {r}</li>
              ))}
            </ul>
          )}
          <div className="flex flex-wrap gap-2">
            {plano.acoes.length > 0 && (
              <Button size="sm" disabled={!!ocupado} onClick={executar}>
                Confirmar e executar ({plano.acoes.length})
              </Button>
            )}
            <Button size="sm" variant="outline" disabled={!!ocupado} onClick={() => setPlano(null)}>
              {plano.acoes.length > 0 ? "Cancelar" : "Fechar"}
            </Button>
          </div>
        </div>
      )}

      {resultados.length > 0 && (
        <ul aria-label="Resultado do comando" className="space-y-0.5 text-sm" role="status">
          {resultados.map((r, i) => (
            <li key={i} className={r.ok ? "text-success" : "text-destructive"}>
              {r.ok ? "✓" : "✗"} {r.texto}
            </li>
          ))}
          {ocupado === "executando" && <li className="text-muted-foreground">Executando…</li>}
        </ul>
      )}
    </section>
  );
}
