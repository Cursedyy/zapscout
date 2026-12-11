import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "./ui/button";
import { MimoAviso, MimoRecolhivel, mimoCampo } from "./mimo-ui";
import { cn } from "@/lib/utils";
import {
  listaSairCentralMimo,
  removerSairCentralMimo,
} from "@/lib/mimo-central-disparos.functions";
import type { SaidaCentral } from "@/lib/mimo-central-disparos.server";

const data = (iso: string) =>
  new Date(iso).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
/** (11) 99999-0000 a partir de 5511999990000. */
const formatar = (t: string) => {
  const n = t.slice(2);
  return `(${n.slice(0, 2)}) ${n.slice(2, -4)}-${n.slice(-4)}`;
};

/**
 * Lista de quem pediu para sair (SAIR) da prospecção. Tirar alguém da lista só com o pedido
 * explícito do próprio contato: a justificativa diz quem pediu, quando e por onde, e o nome de
 * quem tirou fica no histórico da central e na Carteira. Gestor só vê.
 */
export function MimoCentralSair({
  podeEditar,
  nomeChip,
  recarregar,
}: {
  podeEditar: boolean;
  nomeChip: (id: string | null) => string;
  recarregar: () => Promise<void>;
}) {
  const [aberto, setAberto] = useState(false);
  const lista = useServerFn(listaSairCentralMimo);
  const q = useQuery({
    queryKey: ["mimo-central-sair"],
    queryFn: () => lista(),
    enabled: aberto,
    retry: false,
  });
  const [busca, setBusca] = useState(""),
    [removendo, setRemovendo] = useState<string | null>(null),
    [aviso, setAviso] = useState("");
  const termo = busca.replace(/\D/g, "");
  const texto = busca.trim().toLowerCase();
  const linhas = (q.data ?? []).filter(
    (s) =>
      !busca.trim() ||
      (termo.length >= 3 && s.telefone.includes(termo)) ||
      `${s.nome} ${s.unidade}`.toLowerCase().includes(texto),
  );

  return (
    <MimoRecolhivel
      titulo={`Lista de SAIR${q.data ? ` (${q.data.length})` : ""}`}
      aoAlternar={setAberto}
    >
      <p className="text-muted-foreground">
        Quem respondeu SAIR (ou pediu para parar) nunca mais recebe prospecção. Só tire alguém daqui
        se o próprio contato pediu para voltar a receber.
      </p>
      {aviso && (
        <MimoAviso tom="ativo" role="status">
          {aviso}
        </MimoAviso>
      )}
      {q.isPending ? (
        <p role="status" className="text-muted-foreground">
          Consultando…
        </p>
      ) : q.isError ? (
        <MimoAviso tom="erro" role="alert">
          {q.error instanceof Error ? q.error.message : "Não foi possível consultar a lista."}
        </MimoAviso>
      ) : (
        <>
          <input
            aria-label="Buscar na lista de SAIR"
            placeholder="Buscar por número, nome ou loja"
            className={cn(mimoCampo, "max-w-xs")}
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
          />
          {linhas.length === 0 ? (
            <p className="text-muted-foreground">Ninguém na lista.</p>
          ) : (
            <ul aria-label="Lista de SAIR" className="max-h-96 space-y-2 overflow-y-auto">
              {linhas.slice(0, 200).map((s) => (
                <li key={s.telefone} className="rounded-lg border border-border p-2">
                  <div className="flex flex-wrap items-center gap-x-2">
                    <span className="font-medium tabular-nums">{formatar(s.telefone)}</span>
                    {(s.unidade || s.nome) && (
                      <span>· {[s.unidade, s.nome].filter(Boolean).join(" · ")}</span>
                    )}
                    <span className="text-muted-foreground">
                      · {data(s.quando)} · {nomeChip(s.vinculoId)}
                    </span>
                    {podeEditar && removendo !== s.telefone && (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="ml-auto"
                        onClick={() => {
                          setAviso("");
                          setRemovendo(s.telefone);
                        }}
                      >
                        Tirar da lista
                      </Button>
                    )}
                  </div>
                  {s.texto && <p className="text-muted-foreground">“{s.texto}”</p>}
                  {removendo === s.telefone && (
                    <FormRemover
                      s={s}
                      cancelar={() => setRemovendo(null)}
                      feito={async (msg) => {
                        setRemovendo(null);
                        setAviso(msg);
                        await Promise.all([q.refetch(), recarregar()]);
                      }}
                    />
                  )}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </MimoRecolhivel>
  );
}

function FormRemover({
  s,
  cancelar,
  feito,
}: {
  s: SaidaCentral;
  cancelar: () => void;
  feito: (msg: string) => Promise<void>;
}) {
  const remover = useServerFn(removerSairCentralMimo);
  const [justificativa, setJustificativa] = useState(""),
    [confirmacao, setConfirmacao] = useState(""),
    [erro, setErro] = useState(""),
    [ocupado, setOcupado] = useState(false);
  const trava = useRef(false);
  const final = s.telefone.slice(-4);
  const ok = justificativa.trim().length >= 15 && confirmacao.replace(/\D/g, "") === final;
  return (
    <form
      role="alertdialog"
      aria-label="Tirar da lista de SAIR"
      className="mt-2 space-y-2 rounded-lg border border-[var(--warning)]/40 p-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (!ok || trava.current) return;
        trava.current = true;
        setOcupado(true);
        setErro("");
        remover({
          data: { telefone: s.telefone, justificativa: justificativa.trim(), confirmacao },
        })
          .then(() => feito(`Final ${final} saiu da lista de SAIR. Registrado no histórico.`))
          .catch((x: unknown) =>
            setErro(x instanceof Error ? x.message : "Não foi possível tirar da lista."),
          )
          .finally(() => {
            trava.current = false;
            setOcupado(false);
          });
      }}
    >
      <label className="block space-y-1">
        <span className="block">
          Quem pediu para voltar a receber, quando e por onde (obrigatório)
        </span>
        <textarea
          className={cn(mimoCampo, "h-20 py-2")}
          maxLength={300}
          placeholder="Ex.: a compradora Ana pediu por WhatsApp em 11/12 para voltar a receber."
          value={justificativa}
          onChange={(e) => setJustificativa(e.target.value)}
        />
      </label>
      <label className="block space-y-1">
        <span className="block">Para confirmar, digite os 4 últimos números ({final})</span>
        <input
          className={cn(mimoCampo, "w-28")}
          inputMode="numeric"
          value={confirmacao}
          onChange={(e) => setConfirmacao(e.target.value)}
        />
      </label>
      {erro && <p className="text-destructive">{erro}</p>}
      <div className="flex gap-2">
        <Button size="sm" type="submit" disabled={ocupado || !ok}>
          Tirar da lista de SAIR
        </Button>
        <Button size="sm" type="button" variant="outline" disabled={ocupado} onClick={cancelar}>
          Cancelar
        </Button>
      </div>
    </form>
  );
}
