"use strict";
const crypto = require("node:crypto");

const texto = (v, max = 160) => String(v ?? "").trim().slice(0, max);
const normal = v => texto(v, 500).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ");
function dataISO(v) {
  const s = String(v ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw new Error("Informe uma data válida.");
  const d = new Date(s + "T00:00:00Z");
  if (!Number.isFinite(d.valueOf()) || d.toISOString().slice(0, 10) !== s) throw new Error("Informe uma data válida.");
  return s;
}
function competencia(v) {
  const s = String(v ?? "").trim();
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(s)) throw new Error("Informe o mês de vencimento.");
  return s;
}
function centavos(v) {
  if (typeof v !== "number" || !Number.isSafeInteger(v) || v <= 0 || v > 1000000000) throw new Error("Informe um valor positivo em centavos.");
  return v;
}
function somarMes(mes, n) {
  const [a,b] = mes.split("-").map(Number);
  const d = new Date(Date.UTC(a,b-1+n,1));
  return d.toISOString().slice(0,7);
}
function fingerprint(r) {
  return crypto.createHash("sha256").update(JSON.stringify([
    r.tipo, normal(r.pessoa), normal(r.descricao), normal(r.cartao), r.data, r.competencia,
    r.valor_centavos, r.parcela, r.total_parcelas
  ])).digest("hex");
}
function construirRegistros(body) {
  const tipo = body.tipo === "pagamento" ? "pagamento" : body.tipo === "compra" ? "compra" : null;
  const pessoa = texto(body.pessoa, 100), descricao = texto(body.descricao), cartao = texto(body.cartao, 100);
  if (!tipo || !pessoa || !descricao) throw new Error("Informe tipo, pessoa e descrição.");
  const data = dataISO(body.data), mes = competencia(body.competencia), valor = centavos(body.valor_centavos);
  const bruto = tipo === "pagamento" || body.total_compra_centavos == null ? null : centavos(body.total_compra_centavos);
  if (tipo === "compra" && bruto != null && valor > bruto) throw new Error("A parte a receber não pode superar o valor da compra/parcela.");
  const total = tipo === "compra" ? Number(body.total_parcelas ?? 1) : 1;
  const inicial = tipo === "compra" ? Number(body.parcela ?? 1) : 1;
  if (!Number.isInteger(total) || total < 1 || total > 60 || !Number.isInteger(inicial) || inicial < 1 || inicial > total) throw new Error("Número de parcelas inválido.");
  const fonte = texto(body.source_key, 300) || null;
  const quantidade = body.gerar_futuras === true ? total - inicial + 1 : 1;
  const serie = quantidade > 1 ? crypto.randomUUID() : null;
  return Array.from({length: quantidade}, (_, i) => {
    const r = { tipo, pessoa, descricao, cartao, data, competencia: somarMes(mes,i), valor_centavos:valor,
      total_compra_centavos:bruto, parcela:inicial+i, total_parcelas:total, serie_id:serie,
      source_key:i === 0 ? fonte : null, projetado:i > 0, cancelado:false };
    return {...r, fingerprint:fingerprint(r)};
  });
}
function resumir(registros, mes, pessoa = "") {
  const relevantes = registros.filter(r => !r.cancelado && (!pessoa || normal(r.pessoa) === normal(pessoa)));
  const porMes = new Map();
  for (const r of relevantes) {
    const s = porMes.get(r.competencia) || {compras:0, recebidos:0, aConferir:0};
    if (r.tipo === "pagamento") s.recebidos += Number(r.valor_centavos);
    else {
      s.compras += Number(r.valor_centavos);
      if (!r.source_key || r.projetado) s.aConferir += Number(r.valor_centavos);
    }
    porMes.set(r.competencia,s);
  }
  const s = porMes.get(mes) || {compras:0, recebidos:0, aConferir:0};
  const anterior = [...porMes].filter(([m]) => m < mes).reduce((acc,[,v])=>acc + v.compras-v.recebidos,0);
  const futuras = [...porMes].filter(([m]) => m > mes).reduce((acc,[,v])=>acc + v.compras-v.recebidos,0);
  return {...s, anterior, saldo:s.compras-s.recebidos, total:anterior+s.compras-s.recebidos, futuras};
}
module.exports = {construirRegistros,resumir,fingerprint};
