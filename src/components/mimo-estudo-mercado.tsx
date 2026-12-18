import type { EstudoMercado } from "@/lib/mimo-estudo-mercado";

export function MimoEstudoMercado({ produto, estudo }: { produto: string; estudo: EstudoMercado }) {
  return (
    <section
      aria-label="Estudo de mercado"
      className="space-y-2 rounded-xl border border-border p-4"
    >
      <h3 className="text-base font-medium">Estudo de mercado: {produto}</h3>
      <p className="text-xs text-muted-foreground">
        Feito por IA com o que a Scanntech, a NielsenIQ e a imprensa publicam. A base completa delas
        (vendas por marca, loja e cidade) exige contrato. Confira a fonte antes de decidir.
      </p>
      {estudo.linhas.map((linha, i) => {
        const conteudo = linha.partes.map((p, j) => (
          <span key={j}>
            {p.texto}
            {p.fontes.map((n) => (
              <a
                key={n}
                href={estudo.fontes[n - 1].url}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`Fonte ${n}`}
                className="ml-0.5 text-xs text-primary underline-offset-2 hover:underline"
              >
                [{n}]
              </a>
            ))}
          </span>
        ));
        if (linha.tipo === "titulo")
          return (
            <h4 key={i} className="pt-2 text-sm font-medium">
              {conteudo}
            </h4>
          );
        return (
          <p key={i} className="text-sm">
            {linha.tipo === "item" && "• "}
            {conteudo}
            {linha.semFonte && (
              <span className="ml-1 text-xs text-destructive">(número sem fonte ligada)</span>
            )}
          </p>
        );
      })}
      <h4 className="pt-2 text-sm font-medium">Fontes</h4>
      <ol className="list-decimal space-y-1 pl-5 text-xs">
        {estudo.fontes.map((f) => (
          <li key={f.url}>
            <a
              href={f.url}
              target="_blank"
              rel="noopener noreferrer"
              className="underline-offset-2 hover:underline"
            >
              {f.titulo}
            </a>{" "}
            <span className="text-muted-foreground">({new URL(f.url).hostname})</span>
          </li>
        ))}
      </ol>
    </section>
  );
}
