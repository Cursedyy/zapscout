import { describe,expect,it } from "vitest";
import { consolidarItensSeparacao,csvNotasLiquidas,csvSeparacao,csvSkuClientes,indicadorSkuClientes,normalizarNotasRelatorios } from "./mimo-relatorios-omie";

const periodo={inicio:"2026-11-01",fim:"2026-11-30"};
const nota=(o:Record<string,unknown>={})=>({compl:{nIdNF:1,nIdVendedor:7},ide:{nNF:"42",serie:"1",dEmi:"15/11/2026",tpNF:"1",finNFe:"1",tpAmb:"1",dCan:"",dInut:"",cDeneg:"N"},nfDestInt:{nCodCli:9,cRazao:"Mercado São José"},total:{ICMSTot:{vNF:120,vFrete:10,vDesc:5}},det:[{prod:{cProd:"SKU-A",xProd:"A"}}],...o});

describe("relatórios Omie",()=>{
 it("consolida quantidade e pedidos somente na etapa encontrada",()=>{
  const pedido=(id:number,q:number,etapa="30")=>({cabecalho:{codigo_pedido:id,numero_pedido:String(id),etapa},infoCadastro:{cancelado:"N"},det:[{produto:{codigo_produto:"SKU-A",descricao:"Produto A",quantidade:q}}]});
  expect(consolidarItensSeparacao([pedido(1,2),pedido(2,3),pedido(3,9,"20")],"30").linhas).toEqual([{sku:"SKU-A",produto:"Produto A",quantidade:5,pedidos:2}]);
 });
 it("calcula em centavos sem estimar campo ausente e filtra vendedor",()=>{
  const r=normalizarNotasRelatorios([nota(),nota({compl:{nIdNF:2,nIdVendedor:8}})],{...periodo,vendedor:7});
  expect(r.notas).toHaveLength(1); expect(r.notas[0]).toMatchObject({totalCentavos:12000,freteCentavos:1000,descontoCentavos:500,liquidoCentavos:10500});
  expect(r.compras.get(9)).toEqual(new Set(["SKU-A"]));
 });
 it("lista SKUs ativos não comprados por cliente",()=>{
  const r=normalizarNotasRelatorios([nota()],periodo);
  expect(indicadorSkuClientes(r.notas,r.compras,[{sku:"SKU-A",produto:"A"},{sku:"SKU-B",produto:"B"}])[0]).toMatchObject({comprados:1,totalCatalogo:2,naoCompra:[{sku:"SKU-B",produto:"B"}]});
 });
 it("exporta os três CSVs com proteção de fórmula",()=>{
  expect(csvSeparacao([{produto:"=X",sku:"A",quantidade:1,pedidos:1}])).toContain("'=X;A;1;1");
  const r=normalizarNotasRelatorios([nota()],periodo);
  expect(csvNotasLiquidas(r.notas)).toContain("1-42;15/11/2026;Mercado São José;120;10;5;105");
  expect(csvSkuClientes(indicadorSkuClientes(r.notas,r.compras,[{sku:"SKU-B",produto:"B"}]))).toContain("SKU-B — B");
 });
});
