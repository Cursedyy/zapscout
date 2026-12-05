import { useState } from "react";
import { dec, str } from "@/lib/mimo-arvore";
import {
  ENTRADAS_DRE,
  METAS_PERCENTUAIS_DRE,
  TRIBUTOS_DRE,
  LINHAS_DRE,
  type DocumentoDre,
} from "@/lib/mimo-televendas-dre";
import { Button } from "./ui/button";
import { Input } from "./ui/input";

export function CampoDecimalTele({
  rotulo,
  valor,
  alterar,
  percentual = false,
  inteiro = false,
}: {
  rotulo: string;
  valor: string | number | null | undefined;
  alterar: (v: string | null) => void;
  percentual?: boolean;
  inteiro?: boolean;
}) {
  const [texto, setTexto] = useState(() =>
      valor == null
        ? ""
        : percentual && /^\d+(\.\d+)?$/.test(String(valor))
          ? str(dec(String(valor)) * 100n)
          : String(valor),
    ),
    [erro, setErro] = useState(false);
  // A keyed parent remounts this field after loading another saved revision.
  return (
    <label className="grid gap-1 text-sm">
      {rotulo}
      {percentual ? " (%)" : ""}
      <Input
        inputMode={inteiro ? "numeric" : "decimal"}
        value={texto}
        aria-invalid={erro}
        onChange={(e) => {
          const s = e.target.value.replace(",", ".");
          setTexto(e.target.value);
          if (!s) {
            setErro(false);
            alterar(null);
            return;
          }
          const valido = (
            inteiro
              ? /^\d{1,10}$/
              : percentual
                ? /^\d{1,12}(\.\d{1,10})?$/
                : /^\d{1,12}(\.\d{1,2})?$/
          ).test(s);
          setErro(!valido);
          // Invalid text must also invalidate the document, never silently retain the old amount.
          alterar(valido ? (percentual ? str(dec(s) / 100n) : s) : `inválido:${s}`);
        }}
      />
      {erro && <span className="text-destructive">Informe um valor não negativo válido.</span>}
    </label>
  );
}

export function MimoTelevendasEditor({
  documento,
  alterar,
}: {
  documento: DocumentoDre;
  alterar: (d: DocumentoDre) => void;
}) {
  const [tipo, setTipo] = useState<"orcado" | "realizado">("realizado"),
    lado = documento[tipo];
  const rotulo = (k: string) => LINHAS_DRE.find((l) => l.chave === k)?.rotulo ?? k;
  function campo(grupo: "valores" | "metasPercentuais", k: string, v: string | null) {
    alterar({ ...documento, [tipo]: { ...lado, [grupo]: { ...lado[grupo], [k]: v } } });
  }
  return (
    <section className="space-y-4">
      <div className="flex gap-2">
        <Button
          type="button"
          variant={tipo === "realizado" ? "default" : "outline"}
          onClick={() => setTipo("realizado")}
        >
          Realizado · Financeiro
        </Button>
        <Button
          type="button"
          variant={tipo === "orcado" ? "default" : "outline"}
          onClick={() => setTipo("orcado")}
        >
          Orçado
        </Button>
      </div>
      <p className="text-sm text-muted-foreground">
        Campos vazios são pendências. Informe zero somente quando confirmado. As despesas são
        positivas; as deduções são calculadas na DRE.
      </p>
      <div key={tipo} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <CampoDecimalTele
          rotulo="Receita bruta (R$)"
          valor={lado.valores.receitaBruta}
          alterar={(v) => campo("valores", "receitaBruta", v)}
        />
        <CampoDecimalTele
          rotulo="Clientes únicos faturados"
          inteiro
          valor={lado.clientes}
          alterar={(v) =>
            alterar({ ...documento, [tipo]: { ...lado, clientes: v === null ? null : Number(v) } })
          }
        />
        {tipo === "orcado" && (
          <CampoDecimalTele
            rotulo="Margem antes das deduções"
            percentual
            valor={lado.margemAntesDeducoes}
            alterar={(v) => alterar({ ...documento, orcado: { ...lado, margemAntesDeducoes: v } })}
          />
        )}
        {(tipo === "realizado"
          ? ENTRADAS_DRE.filter((k) => k !== "receitaBruta")
          : METAS_PERCENTUAIS_DRE
        ).map((k) => (
          <CampoDecimalTele
            key={k}
            rotulo={rotulo(k) + (tipo === "realizado" ? " (R$)" : "")}
            percentual={tipo === "orcado"}
            valor={tipo === "realizado" ? lado.valores[k] : lado.metasPercentuais[k]}
            alterar={(v) => campo(tipo === "realizado" ? "valores" : "metasPercentuais", k, v)}
          />
        ))}
      </div>
      <h3 className="font-semibold">Tributos · valor apurado prevalece sobre a taxa efetiva</h3>
      <div key={`tributos-${tipo}`} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {TRIBUTOS_DRE.map((k) => (
          <fieldset key={k} className="space-y-2 rounded border p-3">
            <legend>{rotulo(k)}</legend>
            <CampoDecimalTele
              rotulo="Taxa efetiva"
              percentual
              valor={lado.tributos[k]?.taxa}
              alterar={(v) =>
                alterar({
                  ...documento,
                  [tipo]: {
                    ...lado,
                    tributos: {
                      ...lado.tributos,
                      [k]: { apurado: null, ...lado.tributos[k], taxa: v },
                    },
                  },
                })
              }
            />
            <CampoDecimalTele
              rotulo="Valor apurado (R$)"
              valor={lado.tributos[k]?.apurado}
              alterar={(v) =>
                alterar({
                  ...documento,
                  [tipo]: {
                    ...lado,
                    tributos: {
                      ...lado.tributos,
                      [k]: { taxa: null, ...lado.tributos[k], apurado: v },
                    },
                  },
                })
              }
            />
          </fieldset>
        ))}
      </div>
    </section>
  );
}
