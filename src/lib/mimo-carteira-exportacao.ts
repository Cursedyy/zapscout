import { gerarCsv } from "./mimo-relatorio";

export type UnidadeExportada = {
  id: string;
  nome: string;
  rede: string;
  grupo: string;
  cnpj: string;
  cidade: string;
  uf: string;
  canal: string;
  classe: string;
  situacao: string;
};

export type ContatoExportado = {
  id: string;
  nome: string;
  telefone: string;
  whatsapp: string;
  email: string;
};

export type VinculoExportado = {
  unidade_id: string;
  contato_id: string;
  papel: string;
};

export type TipoNumero = "celular" | "fixo" | "inválido" | "sem número";

const CABECALHO_EXPORTACAO = [
  "Rede",
  "Grupo",
  "Unidade",
  "CNPJ",
  "Cidade",
  "UF",
  "Canal",
  "Classe",
  "Situação",
  "Contato",
  "Papel",
  "Telefone",
  "WhatsApp",
  "E-mail",
  "Tipo do número",
];

const TAMANHO_FIXO = 10;
const TAMANHO_CELULAR = 11;
const TAMANHO_COM_PAIS = 13;
const DDI_BRASIL = "55";

export function classificarNumero(valor: string): TipoNumero {
  const digitos = valor.replace(/\D/g, "");
  const semPais =
    digitos.length === TAMANHO_COM_PAIS && digitos.startsWith(DDI_BRASIL)
      ? digitos.slice(DDI_BRASIL.length)
      : digitos;
  if (!semPais) return "sem número";
  if (semPais.length === TAMANHO_CELULAR && semPais[2] === "9") return "celular";
  if (semPais.length === TAMANHO_FIXO) return "fixo";
  return "inválido";
}

export function montarLinhasExportacao(
  unidades: readonly UnidadeExportada[],
  contatos: readonly ContatoExportado[],
  vinculos: readonly VinculoExportado[],
): string[][] {
  const contatoPorId = new Map(contatos.map((c) => [c.id, c]));
  const vinculosPorUnidade = new Map<string, VinculoExportado[]>();
  for (const v of vinculos) {
    vinculosPorUnidade.set(v.unidade_id, [...(vinculosPorUnidade.get(v.unidade_id) ?? []), v]);
  }
  return unidades.flatMap((u) => {
    const base = [u.rede, u.grupo, u.nome, u.cnpj, u.cidade, u.uf, u.canal, u.classe, u.situacao];
    const deUnidade = vinculosPorUnidade.get(u.id) ?? [];
    if (deUnidade.length === 0) return [[...base, "", "", "", "", "", "sem número"]];
    return deUnidade.map((v) => {
      const contato = contatoPorId.get(v.contato_id);
      const telefone = contato?.telefone ?? "";
      const whatsapp = contato?.whatsapp ?? "";
      return [
        ...base,
        contato?.nome ?? "",
        v.papel,
        telefone,
        whatsapp,
        contato?.email ?? "",
        classificarNumero(whatsapp || telefone),
      ];
    });
  });
}

export const csvBaseCarteira = (linhas: string[][]): string =>
  gerarCsv(CABECALHO_EXPORTACAO, linhas);

export const baixarCsv = (conteudo: string, nomeArquivo: string): void =>
  baixarArquivo(new Blob([conteudo], { type: "text/csv;charset=utf-8" }), nomeArquivo);

export function baixarArquivo(conteudo: Blob, nomeArquivo: string): void {
  const url = URL.createObjectURL(conteudo);
  const link = document.createElement("a");
  link.href = url;
  link.download = nomeArquivo;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
