import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  aposentarChipSchema,
  aquecimentoAteSchema,
  removerSairSchema,
  configurarChipSchema,
  dividirFilaSchema,
  editarCampanhaSchema,
  encerrarCampanhaSchema,
  estadoCampanhaSchema,
  imagemCampanhaSchema,
  moverFilaSchema,
  prepararImagemCampanhaSchema,
  trocarChipCampanhaSchema,
} from "./mimo-central-disparos";
import { comandoSchema } from "./mimo-central-comandos";

/** Central de disparos: administrador e gestor veem; só o administrador altera. */
export const painelCentralDisparosMimo = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { painelCentral } = await import("./mimo-central-disparos.server");
    return painelCentral(context);
  });

export const statusChipsCentralMimo = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { statusChipsCentral } = await import("./mimo-central-disparos.server");
    return statusChipsCentral(context);
  });

export const configurarChipCentralMimo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) => configurarChipSchema.parse(v))
  .handler(async ({ context, data }) => {
    const { configurarChipCentral } = await import("./mimo-central-disparos.server");
    return configurarChipCentral(context, data);
  });

export const aposentarChipCentralMimo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) => aposentarChipSchema.parse(v))
  .handler(async ({ context, data }) => {
    const { aposentarChipCentral } = await import("./mimo-central-disparos.server");
    return aposentarChipCentral(context, data);
  });

const servidor = () => import("./mimo-central-disparos.server");

export const estadoCampanhaCentralMimo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) => estadoCampanhaSchema.parse(v))
  .handler(async ({ context, data }) => (await servidor()).estadoCampanhaCentral(context, data));

export const editarCampanhaCentralMimo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) => editarCampanhaSchema.parse(v))
  .handler(async ({ context, data }) => (await servidor()).editarCampanhaCentral(context, data));

export const prepararImagemCampanhaMimo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) => prepararImagemCampanhaSchema.parse(v))
  .handler(async ({ context, data }) => (await servidor()).prepararImagemCampanha(context, data));

export const imagemCampanhaMimo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) => imagemCampanhaSchema.parse(v))
  .handler(async ({ context, data }) => (await servidor()).imagemCampanha(context, data));

export const trocarChipCampanhaCentralMimo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) => trocarChipCampanhaSchema.parse(v))
  .handler(async ({ context, data }) =>
    (await servidor()).trocarChipCampanhaCentral(context, data),
  );

export const moverFilaCentralMimo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) => moverFilaSchema.parse(v))
  .handler(async ({ context, data }) => (await servidor()).moverFilaCentral(context, data));

export const dividirFilaCentralMimo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) => dividirFilaSchema.parse(v))
  .handler(async ({ context, data }) => (await servidor()).dividirFilaCentral(context, data));

export const encerrarCampanhaCentralMimo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) => encerrarCampanhaSchema.parse(v))
  .handler(async ({ context, data }) => (await servidor()).encerrarCampanhaCentral(context, data));

export const listaSairCentralMimo = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => (await servidor()).listaSairCentral(context));

export const removerSairCentralMimo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) => removerSairSchema.parse(v))
  .handler(async ({ context, data }) => (await servidor()).removerSairCentral(context, data));

export const aquecimentoAteCentralMimo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) => aquecimentoAteSchema.parse(v))
  .handler(async ({ context, data }) => (await servidor()).aquecimentoAteCentral(context, data));

/** Fase 2: a IA só monta o plano; executar é com os mesmos botões, depois da confirmação. */
export const interpretarComandoCentralMimo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) => comandoSchema.parse(v))
  .handler(async ({ context, data }) =>
    (await import("./mimo-central-comandos.server")).interpretarComandoCentral(context, data),
  );
