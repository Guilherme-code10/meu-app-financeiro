const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const src = fs.readFileSync(__dirname + "/../server.js", "utf8");
const ini = src.indexOf("function calcularFaturasRecemFechadas");
const fim = src.indexOf("async function consultarFaturas");
const calcularFaturasRecemFechadas = new Function(src.slice(ini, fim) + "; return calcularFaturasRecemFechadas;")();

test("soma a fatura recém-fechada sem o pagamento da anterior", () => {
  const faturas = [{ accountId: "a", billClosingDate: "2026-11-05T00:00:00Z", dueDate: "2026-11-12T00:00:00Z", totalAmount: "2995.65" }];
  const tx = [
    { account_id: "a", amount: 1000, date: "2026-11-10", credit_card_data: { billId: "novo" } },
    { account_id: "a", amount: 529.17, date: "2026-11-20", credit_card_data: { billId: "novo" } },
    { account_id: "a", amount: -2995.65, date: "2026-11-12", description: "Pagamento recebido", credit_card_data: { billId: "novo" } },
    { account_id: "a", amount: -8.48, date: "2026-11-21", description: "Estorno", credit_card_data: { billId: "novo" } },
    { account_id: "a", amount: 500, date: "2026-10-20", bill_due_date: "2026-11-12", credit_card_data: { billId: "velho" } },
    { account_id: "a", amount: 32.8, date: "2026-12-06", credit_card_data: { billForecastDate: "2027-01" } },
  ];
  const [f] = calcularFaturasRecemFechadas(faturas, tx, "2026-12-07");
  assert.strictEqual(f.totalAmount, "1520.69");
  assert.strictEqual(f.dueDate.slice(0, 10), "2026-12-12");
});

test("antes do fechamento: fatura aberta, R$ 0,00 sem compras", () => {
  const faturas = [{ accountId: "a", billClosingDate: "2026-11-08T00:00:00Z", dueDate: "2026-11-13T00:00:00Z", totalAmount: "133.52" }];
  const tx = [{ account_id: "a", amount: -133.52, date: "2026-11-13", description: "Pagamento", credit_card_data: { billId: "x" } }];
  const [f] = calcularFaturasRecemFechadas(faturas, tx, "2026-12-07");
  assert.strictEqual(f.aberta, true);
  assert.strictEqual(f.totalAmount, "0");
  assert.strictEqual(f.dueDate.slice(0, 10), "2026-12-13");
});

test("prevê a próxima parcela de compra parcelada", () => {
  const faturas = [{ id: "b1", accountId: "a", billClosingDate: "2026-11-08T00:00:00Z", dueDate: "2026-11-13T00:00:00Z", totalAmount: "133.52" }];
  const tx = [
    { account_id: "a", amount: 133.52, date: "2026-08-01", description: "LOJA X 4/10", bill_due_date: "2026-11-13", credit_card_data: { billId: "b1", installmentNumber: 4, totalInstallments: 10 } },
    { account_id: "a", amount: -133.52, date: "2026-11-13", description: "Pagamento", credit_card_data: { billId: "x" } },
  ];
  const [f] = calcularFaturasRecemFechadas(faturas, tx, "2026-12-07");
  assert.strictEqual(f.totalAmount, "133.52");
  assert.strictEqual(f.parcelasPrevistas, 133.52);
});

test("não duplica parcela que o banco já mandou", () => {
  const faturas = [{ id: "b1", accountId: "a", billClosingDate: "2026-11-05T00:00:00Z", dueDate: "2026-11-12T00:00:00Z", totalAmount: "50" }];
  const tx = [
    { account_id: "a", amount: 50, date: "2026-08-01", description: "LOJA 2/3", bill_due_date: "2026-11-12", credit_card_data: { billId: "b1", installmentNumber: 2, totalInstallments: 3 } },
    { account_id: "a", amount: 50, date: "2026-08-01", description: "LOJA 3/3", credit_card_data: { billId: "novo", installmentNumber: 3, totalInstallments: 3 } },
    { account_id: "a", amount: 10, date: "2026-11-20", description: "Padaria", credit_card_data: { billId: "novo" } },
  ];
  const [f] = calcularFaturasRecemFechadas(faturas, tx, "2026-12-07");
  assert.strictEqual(f.totalAmount, "60");
});
