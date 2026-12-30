const test = require("node:test");
const assert = require("node:assert/strict");
const {construirRegistros,resumir,fingerprint}=require("../lib/reembolsos");
const compra={tipo:"compra",pessoa:"Pessoa teste",descricao:"Compra exemplo",cartao:"Cartão teste",data:"2026-12-30",competencia:"2027-01",valor_centavos:5000,total_compra_centavos:10000,parcela:2,total_parcelas:4};
test("a cobrança considera só a parte da pessoa e a competência de vencimento",()=>{
  const [r]=construirRegistros({...compra,source_key:"tx:card:abc"});
  assert.equal(r.valor_centavos,5000);assert.equal(r.competencia,"2027-01");assert.equal(r.total_compra_centavos,10000);
  assert.deepEqual(resumir([r],"2027-01"),{compras:5000,recebidos:0,aConferir:0,anterior:0,saldo:5000,total:5000,futuras:0});
});
test("gera as parcelas restantes por mês, sem reaproveitar referência bancária",()=>{
  const rows=construirRegistros({...compra,gerar_futuras:true,source_key:"tx:card:abc"});
  assert.deepEqual(rows.map(r=>r.competencia),["2027-01","2027-02","2027-03"]);
  assert.deepEqual(rows.map(r=>r.parcela),[2,3,4]);
  assert.deepEqual(rows.map(r=>r.source_key),["tx:card:abc",null,null]);
  assert.deepEqual(rows.map(r=>r.projetado),[false,true,true]);
  assert.equal(new Set(rows.map(r=>r.serie_id)).size,1);
  assert.equal(resumir(rows,"2027-01").futuras,10000);
});
test("edição e vínculo preservam fingerprint para impedir registro duplicado",()=>{
  const [a]=construirRegistros(compra),[b]=construirRegistros({...compra,pessoa:" PESSOA TESTE ",source_key:"tx:card:abc"});
  assert.equal(a.fingerprint,b.fingerprint);
  assert.equal(fingerprint({...a,source_key:"tx:card:abc"}),a.fingerprint);
});
test("reembolso parcial, pagamento antecipado e saldo de competências anteriores",()=>{
  const rows=[...construirRegistros(compra),...construirRegistros({...compra,tipo:"pagamento",valor_centavos:2000,descricao:"PIX parcial",total_compra_centavos:null}),...construirRegistros({...compra,competencia:"2027-02",parcela:3})];
  assert.equal(resumir(rows,"2027-01").total,3000);
  assert.equal(resumir(rows,"2027-02").total,8000);
  assert.equal(resumir(rows,"2027-01").aConferir,5000);
  assert.equal(resumir([...rows,{...rows[0],cancelado:true}],"2027-01").total,3000);
  assert.equal(resumir(rows,"2027-01","outra pessoa").total,0);
});
test("não permite valor excedente, mês/data inválidos ou parcelas impossíveis",()=>{
  for(const alteracao of [{valor_centavos:10001},{valor_centavos:0},{valor_centavos:12.3},{competencia:"2027-13"},{data:"2026-02-30"},{parcela:7},{total_parcelas:61},{pessoa:""}]) assert.throws(()=>construirRegistros({...compra,...alteracao}));
});
