import { useMemo, useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { MimoCarregando } from "@/components/mimo-carregando";
import { MimoAviso, MimoIndicador, MimoSelo, mimoCartao } from "@/components/mimo-ui";
import { diaComercial } from "@/lib/mimo-comercial";
import { resumoDistribuidores } from "@/lib/mimo-dashboard-canais";
import { dinheiro, PEDIDO_MINIMO_DISTRIBUIDOR } from "@/lib/mimo-pedido";
import { consultarDistribuidorRegional } from "@/lib/mimo-vendas-canal.functions";

const dataBr = (iso: string) => iso.split("-").reverse().join("/");

function Tabela({
  titulo,
  colunas,
  vazio,
  children,
}: {
  titulo: string;
  colunas: string[];
  vazio: string | null;
  children: ReactNode;
}) {
  return (
    <section className={mimoCartao} aria-label={titulo}>
      <h2 className="mb-3 text-lg font-semibold">{titulo}</h2>
      {vazio ? (
        <p className="text-sm text-muted-foreground">{vazio}</p>
      ) : (
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                {colunas.map((c) => (
                  <TableHead key={c}>{c}</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>{children}</TableBody>
          </Table>
        </div>
      )}
    </section>
  );
}

export function DashboardDistribuidorRegional() {
  const consultar = useServerFn(consultarDistribuidorRegional);
  const mesAtual = diaComercial(new Date().toISOString()).slice(0, 7);
  const [mes, setMes] = useState(mesAtual);
  const q = useQuery({
    queryKey: ["mimo-distribuidor-regional"],
    queryFn: () => consultar(),
    retry: false,
  });
  const r = useMemo(
    () => (q.data ? resumoDistribuidores(q.data.pedidos, mes) : null),
    [q.data, mes],
  );
  if (q.isError)
    return (
      <div role="alert" className={`${mimoCartao} space-y-3 text-sm`}>
        <p className="text-destructive">
          {q.error.message || "Não foi possível carregar o canal."}
        </p>
        <Button variant="outline" onClick={() => void q.refetch()}>
          Tentar novamente
        </Button>
      </div>
    );
  if (!q.data || !r) return <MimoCarregando />;
  const { precos } = q.data;
  return (
    <>
      <div className={`${mimoCartao} flex flex-wrap items-end gap-3`}>
        <label className="grid gap-1 text-sm">
          Mês
          <Input
            type="month"
            value={mes}
            max={mesAtual}
            onChange={(e) => {
              if (/^\d{4}-\d{2}$/.test(e.target.value) && e.target.value <= mesAtual)
                setMes(e.target.value);
            }}
          />
        </label>
        <p className="pb-2 text-sm text-muted-foreground">
          Pedido mínimo: {dinheiro(PEDIDO_MINIMO_DISTRIBUIDOR)} em produtos.
        </p>
      </div>
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <MimoIndicador rotulo="Faturamento" valor={dinheiro(r.valor)} />
        <MimoIndicador rotulo="Pedidos" valor={r.pedidos} />
        <MimoIndicador
          rotulo="Ticket médio"
          valor={r.ticketMedio === null ? "—" : dinheiro(r.ticketMedio)}
        />
        <MimoIndicador rotulo="Distribuidores ativos" valor={r.ativos} />
        <MimoIndicador rotulo="Distribuidores novos" valor={r.novos} />
      </dl>
      <MimoAviso>
        Pedidos do Tira-pedido com o canal Distribuidor Regional, sem frete, rascunhos, cancelados e
        amostras. Eles também contam no Tele-venda, nas metas e na comissão de quem vendeu.
      </MimoAviso>
      <Tabela
        titulo="Evolução por mês"
        colunas={["Mês", "Pedidos", "Faturamento"]}
        vazio={r.meses.length ? null : "Nenhum pedido neste canal ainda."}
      >
        {r.meses.map((m) => (
          <TableRow key={m.mes}>
            <TableCell>{dataBr(m.mes)}</TableCell>
            <TableCell>{m.pedidos}</TableCell>
            <TableCell>{dinheiro(m.valor)}</TableCell>
          </TableRow>
        ))}
      </Tabela>
      <Tabela
        titulo="Distribuidores por estado"
        colunas={["Estado", "Distribuidor", "Pedidos", "Total comprado", "Último pedido"]}
        vazio={r.distribuidores.length ? null : "Nenhum distribuidor com pedido ainda."}
      >
        {r.distribuidores.map((d) => (
          <TableRow key={d.chave}>
            <TableCell>{d.uf}</TableCell>
            <TableCell>{d.cliente}</TableCell>
            <TableCell>{d.pedidos}</TableCell>
            <TableCell>{dinheiro(d.valor)}</TableCell>
            <TableCell>{dataBr(d.ultimoDia)}</TableCell>
          </TableRow>
        ))}
      </Tabela>
      <Tabela
        titulo="Tabela comercial"
        colunas={[
          "Código",
          "Produto",
          "Unidade",
          "Distribuidor Regional",
          "Tabela normal",
          "Situação",
        ]}
        vazio={precos.length ? null : "Nenhum preço cadastrado para este canal."}
      >
        {precos.map((p) => (
          <TableRow key={p.codigo}>
            <TableCell>{p.codigo}</TableCell>
            <TableCell>{p.nome}</TableCell>
            <TableCell>{p.unidade || "—"}</TableCell>
            <TableCell className="font-medium">{dinheiro(p.distribuidor)}</TableCell>
            <TableCell>{p.normal === null ? "—" : dinheiro(p.normal)}</TableCell>
            <TableCell>
              {!p.vendavel ? (
                <MimoSelo>Indisponível para venda</MimoSelo>
              ) : p.normal !== null && p.distribuidor > p.normal ? (
                <MimoSelo tom="atencao">Mais caro que o normal</MimoSelo>
              ) : (
                <MimoSelo tom="ativo">À venda</MimoSelo>
              )}
            </TableCell>
          </TableRow>
        ))}
      </Tabela>
      <p className="text-sm text-muted-foreground">
        Os preços são editados em{" "}
        <Link to="/mimo/produtos" className="text-primary underline underline-offset-2">
          Produtos
        </Link>
        .
      </p>
    </>
  );
}
