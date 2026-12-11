const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

test("sincroniza em ordem, usa o saldo do trigger e mantém pendente uma retirada sem identificação", async () => {
  const source = fs.readFileSync(path.join(__dirname, "../server.js"), "utf8");
  const start = source.indexOf("function dataOriginalMovimentacaoPierre(");
  const end = source.indexOf("// ADICIONAR RENDIMENTO", start);
  const movements = [];
  const box = { id: "fox", nome: "Fox", saldo: 0 };
  const db = {
    from(table) {
      return {
        eq(_field, id) { this.id = id; return this; },
        select() { return table === "caixinhas" ? Object.assign(this, { data: [{ ...box }] }) : this; },
        update() {
          assert.equal(table, "sincronizacoes");
          return this;
        },
        insert([row]) {
          assert.equal(table, "movimentacoes_caixinhas");
          movements.push(row);
          box.saldo += row.tipo === "ENTRADA" ? row.valor : -row.valor;
          this.row = row;
          return this;
        },
        single() { return { data: this.row || { ...box } }; },
        maybeSingle() {
          const data = table === "sincronizacoes" ? { id: 1 } :
            movements.find((row) => row.transacao_pierre_id === this.id);
          return { data };
        },
      };
    },
  };
  let sync;
  vm.runInNewContext(source.slice(start, end), {
    Date: class extends Date {
      constructor(value = "2026-12-11T15:00:00Z") { super(value); }
    },
    app: { post: (_path, _auth, handler) => { sync = handler; } },
    exigirAdmin() {},
    console: { log() {}, error() {} },
    supabaseAdmin: db,
    normalizarTexto: (value) => value.toLowerCase(),
    pierreRequest: async () => ({ data: [
      { id: "withdrawal", description: "Dinheiro retirado Fox", date: "2026-12-10T12:00:00Z", amount: 20 },
      { id: "deposit", description: "Dinheiro reservado Fox", date: "2026-12-10T11:00:00Z", amount: -20 },
      { id: "unknown", description: "Dinheiro retirado", date: "2026-12-10", amount: 30 },
    ] }),
  });
  const run = async () => {
    let result;
    await sync({}, { json: (body) => { result = body; } });
    return result;
  };
  const first = await run();
  assert.equal(first.totalSincronizadas, 2);
  assert.equal(first.totalPendencias, 1);
  assert.equal(box.saldo, 0);
  assert.deepEqual(movements.map((row) => row.created_at), [
    "2026-12-10T11:00:00Z", "2026-12-10T12:00:00Z",
  ]);
  const second = await run();
  assert.equal(second.totalSincronizadas, 0);
  assert.equal(movements.length, 2);
});

test("dashboard usa o ciclo de 11 a 10 e exclui o saldo inicial e a conciliação", () => {
  const source = fs.readFileSync(path.join(__dirname, "../public/app.js"), "utf8");
  const start = source.indexOf("function obterResumoCaixinhasNoDeslocamento(");
  const end = source.indexOf("function renderizarResumoCaixinhasDashboard(", start);
  const rows = [
    ["2026-12-10", "ENTRADA", 500, ""],
    ["2026-12-11", "ENTRADA", 100, ""],
    ["2027-01-10", "SAIDA", 25, ""],
    ["2026-12-31", "RENDIMENTO", 0.12, ""],
    ["2026-12-31", "SAIDA", 7, "Ajuste manual de conciliação"],
    ["2026-12-31", "ENTRADA", 50, "Saldo inicial"],
    ["2027-01-11", "ENTRADA", 9, ""],
  ];
  const context = {
    Date: class extends Date {
      constructor(...args) { super(...(args.length ? args : [2027, 0, 5])); }
    },
    converterDataFinanceira: (value) => new Date(value + "T12:00:00"),
    normalizarTextoFinanceiro: (value) => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase(),
    historicoCaixinhasDashboard: rows.map(([data, tipo, valor, descricao]) => ({ data, tipo, valor, descricao })),
    deslocamentoMesDashboard: 0,
  };
  const ciclo = source.slice(source.indexOf("function obterCicloFinanceiroAtual("), source.indexOf("function converterDataFinanceira("));
  const filtro = source.slice(source.indexOf("function executarNoMesDashboard("), source.indexOf("function rotuloMesDashboard("));
  const december = vm.runInNewContext(ciclo + filtro + source.slice(start, end) + "\nobterResumoCaixinhasNoDeslocamento(0);", context);
  assert.equal(december.ciclo.anoReferencia, 2026);
  assert.equal(december.ciclo.mesReferencia, 11);
  assert.equal(december.adicionado, 100);
  assert.equal(december.retirado, 25);
  assert.equal(december.rendimento, 0.12);
  assert.equal(december.variacao, 75.12);
});
