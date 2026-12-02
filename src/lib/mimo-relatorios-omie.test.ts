import { describe,expect,it } from "vitest";
import { consolidarItensSeparacao,csvNotasLiquidas,csvSeparacao,csvSkuClientes,indicadorSkuClientes,normalizarNotasRelatorios } from "./mimo-relatorios-omie";

const periodo={inicio:"2026-11-01",fim:"2026-11-30"};
const nota=(o:Record<string,unknown>={})=>({compl:{nIdNF:1},pedido:{nIdVendedor:7,cDevolvido:"N",cDevParcial:"N"},ide:{nNF:"42",serie:"1",dEmi:"15/11/2026",tpNF:"1",finNFe:"1",tpAmb:"1",dCan:"",dInut:"",cDeneg:"N"},nfDestInt:{nCodCli:9,cRazao:"Mercado São José"},total:{ICMSTot:{vNF:120,vFrete:10,vDesc:5}},det:[{prod:{cProd:"SKU-A",xProd:"A",qCom:2,vUnCom:50,vProd:100},itemPedido:{cItemDevolvido:"N",nItemQtdDevolvida:0}}],...o});

describe("relatórios Omie",()=>{
 it("consolida quantidade e pedidos somente na etapa encontrada",()=>{
  const pedido=(id:number,q:number,etapa="30")=>({cabecalho:{codigo_pedido:id,numero_pedido:String(id),etapa},infoCadastro:{cancelado:"N"},det:[{produto:{codigo_produto:"SKU-A",descricao:"Produto A",quantidade:q}}]});
  expect(consolidarItensSeparacao([pedido(1,2),pedido(2,3),pedido(3,9,"20")],"30").linhas).toEqual([{sku:"SKU-A",produto:"Produto A",quantidade:5,pedidos:2}]);
 });
 it("calcula em centavos sem estimar campo ausente e filtra vendedor",()=>{
  const r=normalizarNotasRelatorios([nota(),nota({compl:{nIdNF:2},pedido:{nIdVendedor:8,cDevolvido:"N",cDevParcial:"N"}})],{...periodo,vendedor:7});
  expect(r.notas).toHaveLength(1); expect(r.notas[0]).toMatchObject({totalCentavos:12000,freteCentavos:1000,descontoCentavos:500,liquidoCentavos:11000});
  expect(r.compras.get(9)).toEqual(new Set(["SKU-A"]));
 });
 it("exclui devolução total do líquido e dos SKUs",()=>{
  const r=normalizarNotasRelatorios([nota({pedido:{nIdVendedor:7,cDevolvido:"S",cDevParcial:"N"}})],periodo);
  expect(r.notas).toEqual([]); expect(r.notasParciais).toEqual([]); expect(r.compras.size).toBe(0);
 });
 it("abate devolução parcial detalhada e remove SKU devolvido por inteiro",()=>{
  const r=normalizarNotasRelatorios([nota({pedido:{nIdVendedor:7,cDevolvido:"S",cDevParcial:"S"},det:[{prod:{cProd:"SKU-A",xProd:"A",qCom:2,vUnCom:50,vProd:100},itemPedido:{cItemDevolvido:"S",nItemQtdDevolvida:2}}]})],periodo);
  expect(r.notas[0]).toMatchObject({devolvidoCentavos:10000,liquidoCentavos:1000,devolucaoParcial:true}); expect(r.notasParciais).toEqual([]); expect(r.compras.get(9)).toEqual(new Set());
 });
 it("mantém SKU quando só parte da quantidade voltou",()=>{
  const r=normalizarNotasRelatorios([nota({pedido:{nIdVendedor:7,cDevolvido:"S",cDevParcial:"S"},det:[{prod:{cProd:"SKU-A",xProd:"A",qCom:2,vUnCom:50,vProd:100},itemPedido:{cItemDevolvido:"S",nItemQtdDevolvida:1}}]})],periodo);
  expect(r.notas[0]).toMatchObject({devolvidoCentavos:5000,liquidoCentavos:6000}); expect(r.notasSku).toHaveLength(1); expect(r.compras.get(9)).toEqual(new Set(["SKU-A"]));
 });
 it("separa parcial sem detalhe e não presume SKUs",()=>{
  const r=normalizarNotasRelatorios([nota({pedido:{nIdVendedor:7,cDevolvido:"S",cDevParcial:"S"},det:[{prod:{cProd:"SKU-A",xProd:"A",qCom:2}}]})],periodo);
  expect(r.notasParciais).toHaveLength(1); expect(r.notasSku).toEqual([]); expect(r.compras.size).toBe(0);
 });
 it("lista SKUs ativos não comprados por cliente",()=>{
  const r=normalizarNotasRelatorios([nota()],periodo);
  expect(indicadorSkuClientes(r.notas,r.compras,[{sku:"SKU-A",produto:"A"},{sku:"SKU-B",produto:"B"}])[0]).toMatchObject({comprados:1,totalCatalogo:2,naoCompra:[{sku:"SKU-B",produto:"B"}]});
 });
 it("exporta os três CSVs com proteção de fórmula",()=>{
  expect(csvSeparacao([{produto:"=X",sku:"A",quantidade:1,pedidos:1}])).toContain("'=X;A;1;1");
  const r=normalizarNotasRelatorios([nota()],periodo);
  expect(csvNotasLiquidas(r.notas)).toContain("1-42;15/11/2026;Mercado São José;120;10;5;0;110");
  expect(csvSkuClientes(indicadorSkuClientes(r.notas,r.compras,[{sku:"SKU-B",produto:"B"}]))).toContain("SKU-B — B");
 });
});
