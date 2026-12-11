const state = {
  contas: [],
  contasFixas: [],
  cartoes: [],
  investimentos: [],
  transacoes: [],
  transacoesParcelas: [],
  parcelamentos: [],
  faturas: [],
  resumos: [],
  caixinhas: [],
};

// ==========================================
// AUTENTICAÇÃO
// ==========================================

let tokenSessao = null;

function obterToken() {
  return tokenSessao;
}

function salvarToken(token) {
  tokenSessao = token;

  if (token) {
    localStorage.setItem("meuFinanceiroToken", token);
  } else {
    localStorage.removeItem("meuFinanceiroToken");
  }
}

function carregarTokenSalvo() {
  tokenSessao = localStorage.getItem("meuFinanceiroToken");
}

function mostrarLogin() {
  const login = document.querySelector("#loginScreen");

  const app = document.querySelector("#appShell");

  if (login) {
    login.style.display = "flex";
  }

  if (app) {
    app.style.display = "none";
  }
  const botaoMenu = document.querySelector("#mobileMenuButton");

  if (botaoMenu) {
    botaoMenu.style.display = "none";
  }
}

function mostrarAplicacao() {
  const login = document.querySelector("#loginScreen");

  const app = document.querySelector("#appShell");

  if (login) {
    login.style.display = "none";
  }

  if (app) {
    app.style.display = "flex";
  }

  // Mostrar novamente o botão do menu
  // depois que o usuário fizer login
  const botaoMenu = document.querySelector("#mobileMenuButton");

  if (botaoMenu) {
    botaoMenu.style.display = "";
  }
}
function mostrarErroLogin(mensagem) {
  const elemento = document.querySelector("#loginError");

  if (!elemento) {
    return;
  }

  elemento.textContent = mensagem;

  elemento.style.display = "block";
}

function limparErroLogin() {
  const elemento = document.querySelector("#loginError");

  if (!elemento) {
    return;
  }

  elemento.textContent = "";

  elemento.style.display = "none";
}

function atualizarUsuarioLogado(usuario) {
  const nome = document.querySelector("#loggedUserName");

  const email = document.querySelector("#loggedUserEmail");

  if (nome) {
    nome.textContent = usuario?.nome || usuario?.email || "Usuário";
  }

  if (email) {
    email.textContent = usuario?.email || "";
  }
}

// ==========================================
// LOGIN
// ==========================================

async function realizarLogin(email, senha) {
  const resposta = await fetch("/api/auth/login", {
    method: "POST",

    headers: {
      "Content-Type": "application/json",
    },

    body: JSON.stringify({
      email,
      senha,
    }),
  });

  let dados;

  try {
    dados = await resposta.json();
  } catch {
    throw new Error("O servidor retornou uma resposta inválida.");
  }

  if (!resposta.ok || dados.sucesso === false) {
    throw new Error(dados.erro || "E-mail ou senha inválidos.");
  }

  if (!dados.token) {
    throw new Error("O servidor não retornou o token da sessão.");
  }

  salvarToken(dados.token);

  atualizarUsuarioLogado(dados.usuario);

  return dados;
}

// ==========================================
// VERIFICAR SESSÃO
// ==========================================

async function verificarSessao() {
  const token = obterToken();

  if (!token) {
    return false;
  }

  try {
    const resposta = await fetch("/api/auth/me", {
      method: "GET",

      headers: {
        Authorization: `Bearer ${token}`,
      },
    });

    if (!resposta.ok) {
      salvarToken(null);

      return false;
    }

    const dados = await resposta.json();

    if (!dados.sucesso || !dados.autenticado || !dados.usuario) {
      salvarToken(null);

      return false;
    }

    atualizarUsuarioLogado(dados.usuario);

    return true;
  } catch (erro) {
    console.error("Erro ao verificar sessão:", erro);

    return false;
  }
}

// ==========================================
// LOGOUT
// ==========================================

async function realizarLogout() {
  try {
    const token = obterToken();

    if (token) {
      await fetch("/api/auth/logout", {
        method: "POST",

        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
    }
  } catch (erro) {
    console.error("Erro ao fazer logout:", erro);
  } finally {
    salvarToken(null);

    mostrarLogin();

    const email = document.querySelector("#loginEmail");

    const senha = document.querySelector("#loginSenha");

    if (senha) {
      senha.value = "";
    }

    if (email) {
      email.focus();
    }

    limparErroLogin();
  }
}

// ==========================================
// EVENTO DO FORMULÁRIO DE LOGIN
// ==========================================

function configurarLogin() {
  const formulario = document.querySelector("#loginForm");

  const botao = document.querySelector("#loginButton");

  if (!formulario) {
    return;
  }

  formulario.addEventListener("submit", async (evento) => {
    evento.preventDefault();

    limparErroLogin();

    const email = document
      .querySelector("#loginEmail")
      ?.value.trim()
      .toLowerCase();

    const senha = document.querySelector("#loginSenha")?.value;

    if (!email || !senha) {
      mostrarErroLogin("E-mail e senha são obrigatórios.");

      return;
    }

    try {
      if (botao) {
        botao.disabled = true;

        botao.textContent = "Entrando...";
      }

      await realizarLogin(email, senha);

      mostrarAplicacao();

      await iniciarAplicacao();
    } catch (erro) {
      console.error("Erro ao realizar login:", erro);

      mostrarErroLogin(erro.message || "E-mail ou senha inválidos.");
    } finally {
      if (botao) {
        botao.disabled = false;

        botao.textContent = "Entrar";
      }
    }
  });
}

// ==========================================
// BOTÃO SAIR
// ==========================================

function configurarLogout() {
  const botao = document.querySelector("#logoutBtn");

  if (!botao) {
    return;
  }

  botao.addEventListener("click", async () => {
    const confirmou = confirm("Deseja realmente sair do Meu Financeiro?");

    if (!confirmou) {
      return;
    }

    botao.disabled = true;

    botao.textContent = "Saindo...";

    await realizarLogout();

    botao.disabled = false;

    botao.textContent = "Sair";
  });
}

// ==========================================
// FORMATAÇÃO
// ==========================================

function dinheiro(valor) {
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
  }).format(Number(valor || 0));
}

function escapar(valor) {
  return String(valor ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function dataBR(data) {
  if (!data) {
    return "—";
  }

  const parte = String(data).substring(0, 10);

  const [ano, mes, dia] = parte.split("-");

  if (!ano || !mes || !dia) {
    return data;
  }

  return `${dia}/${mes}/${ano}`;
}

// ==========================================
// CLASSIFICAÇÃO DAS TRANSAÇÕES
// ==========================================

function analisarTransacao(transacao) {
  const valorOriginal = Number(transacao.valor || 0);

  const tipoConta = String(transacao.tipoConta || "").toUpperCase();

  const tipo = String(transacao.tipo || "").toUpperCase();

  const ehCartao = tipoConta === "CREDIT";

  const ehDebito = tipo === "DEBIT" || tipo === "DÉBITO";

  const ehCredito = tipo === "CREDIT" || tipo === "CRÉDITO";

  // ------------------------------------------
  // CARTÃO
  // ------------------------------------------

  if (ehCartao) {
    if (ehDebito) {
      return {
        tipoVisual: "COMPRA NO CARTÃO",

        classe: "expense",

        sinal: "-",

        valor: Math.abs(valorOriginal),

        ehEntrada: false,

        ehSaida: true,

        ehCartao: true,
      };
    }

    if (ehCredito) {
      return {
        tipoVisual: "CRÉDITO NO CARTÃO",

        classe: "income",

        sinal: "+",

        valor: Math.abs(valorOriginal),

        ehEntrada: false,

        ehSaida: false,

        ehCartao: true,
      };
    }
  }

  // ------------------------------------------
  // CONTA BANCÁRIA
  // ------------------------------------------

  if (ehDebito) {
    return {
      tipoVisual: "SAÍDA",

      classe: "expense",

      sinal: "-",

      valor: Math.abs(valorOriginal),

      ehEntrada: false,

      ehSaida: true,

      ehCartao: false,
    };
  }

  if (ehCredito) {
    return {
      tipoVisual: "ENTRADA",

      classe: "income",

      sinal: "+",

      valor: Math.abs(valorOriginal),

      ehEntrada: true,

      ehSaida: false,

      ehCartao: false,
    };
  }

  // ------------------------------------------
  // FALLBACK
  // ------------------------------------------

  if (valorOriginal < 0) {
    return {
      tipoVisual: "SAÍDA",

      classe: "expense",

      sinal: "-",

      valor: Math.abs(valorOriginal),

      ehEntrada: false,

      ehSaida: true,

      ehCartao: false,
    };
  }

  return {
    tipoVisual: "ENTRADA",

    classe: "income",

    sinal: "+",

    valor: Math.abs(valorOriginal),

    ehEntrada: true,

    ehSaida: false,

    ehCartao: false,
  };
}

// ==========================================
// REQUISIÇÃO AO BACKEND
// ==========================================

async function buscarDados(url, opcoes = {}) {
  const token = obterToken();

  const headers = {
    ...(opcoes.headers || {}),
  };

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  // Botão Atualizar: pede ao servidor para ignorar o cache curto do Pierre
  if (window.v4ForcarAtualizacao) {
    headers["X-Atualizar"] = "1";
  }

  const resposta = await fetch(url, {
    ...opcoes,
    cache: "no-store",
    headers,
  });

  let dados;

  try {
    dados = await resposta.json();
  } catch {
    throw new Error("O servidor retornou uma resposta inválida.");
  }

  // ------------------------------------------
  // SESSÃO EXPIRADA
  // ------------------------------------------

  if (resposta.status === 401) {
    salvarToken(null);

    mostrarLogin();

    throw new Error("Sua sessão expirou. Faça login novamente.");
  }

  if (!resposta.ok || dados.sucesso === false) {
    throw new Error(dados.erro || dados.message || "Erro ao buscar dados.");
  }

  return dados;
}

// ==========================================
// CONTAS
// ==========================================

function mostrarContas() {
  const container = document.querySelector("#accountsGrid");

  if (!container) {
    return;
  }

  if (!state.contas.length) {
    container.innerHTML = `
      <div class="empty">
        Nenhuma conta bancária encontrada.
      </div>
    `;

    return;
  }

  container.innerHTML = state.contas
    .map(
      (conta) => `
          <article class="panel account-card">

            <div class="account-top">

              <div>

                <div class="account-name">
                  ${escapar(conta.nome)}
                </div>

                <div class="account-bank">
                  ${escapar(conta.banco)}
                </div>

              </div>

              <span class="badge">
                ${escapar(conta.subtipo)}
              </span>

            </div>

            <div class="account-balance">
              ${dinheiro(conta.saldo)}
            </div>

            <div class="account-bank">
              ${escapar(conta.moeda)}
            </div>

          </article>
        `,
    )
    .join("");
}

// ==========================================
// TRANSAÇÕES RECENTES
// ==========================================

function mostrarTransacao(transacao) {
  const analise = analisarTransacao(transacao);

  const identificacaoCartao = analise.ehCartao
    ? "💳 Compra no cartão"
    : "🏦 Conta bancária";

  return `
    <div class="transaction">

      <div>

        <div class="desc">
          ${escapar(transacao.descricao)}
        </div>

        <div class="meta">
          ${dataBR(transacao.data)}
          ·
          ${escapar(transacao.categoria)}
          ·
          ${escapar(transacao.conta)}
        </div>

        <div class="meta">
          ${identificacaoCartao}
          ·
          ${analise.tipoVisual}
        </div>

      </div>

      <div class="amount ${analise.classe}">
        ${analise.sinal}
        ${dinheiro(analise.valor)}
      </div>

    </div>
  `;
}

function mostrarRecentes() {
  const container = document.querySelector("#recentTransactions");

  if (!container) {
    return;
  }

  const recentes = [...state.transacoes]
    .sort((a, b) => String(b.data).localeCompare(String(a.data)))
    .slice(0, 7);

  if (!recentes.length) {
    container.innerHTML = `
      <div class="empty">
        Nenhuma movimentação encontrada.
      </div>
    `;

    return;
  }

  container.innerHTML = recentes.map(mostrarTransacao).join("");
}

// ==========================================
// RESUMO DAS CONTAS FIXAS DO MÊS
// ==========================================

function obterResumoContasFixasMes() {
  const contas = pegarContasFixas();

  const ano = mesContasFixas.getFullYear();

  const mes = mesContasFixas.getMonth();

  let total = 0;

  let pago = 0;

  let pendente = 0;

  contas.forEach((conta) => {
    const ehParcelada =
      conta.tipo === "parcelada" || Number(conta.totalParcelas || 0) > 0;

    // ----------------------------------------
    // VERIFICAR SE A CONTA EXISTE NESTE MÊS
    // ----------------------------------------

    if (ehParcelada) {
      const totalParcelas = Number(conta.totalParcelas || 0);

      const parcelaInicial = Number(conta.parcelaAtual || 1);

      const anoInicial = Number(conta.anoInicioParcela || ano);

      const mesInicial = Number(conta.mesInicioParcela ?? mes);

      const diferencaMeses = (ano - anoInicial) * 12 + (mes - mesInicial);

      const parcelaDoMes = parcelaInicial + diferencaMeses;

      if (parcelaDoMes < parcelaInicial || parcelaDoMes > totalParcelas) {
        return;
      }
    }

    // ----------------------------------------
    // VALOR
    // ----------------------------------------

    const valor = Number(conta.amount || 0);

    total += valor;

    // ----------------------------------------
    // PAGO
    // ----------------------------------------

    const chaveMes = `${ano}-${String(mes + 1).padStart(2, "0")}`;

    const foiPaga =
      Array.isArray(conta.pagamentos) && conta.pagamentos.includes(chaveMes);

    if (foiPaga) {
      pago += valor;
    } else {
      pendente += valor;
    }
  });

  return {
    total,
    pago,
    pendente,
  };
}


// ==========================================
// RESUMO FINANCEIRO DO MÊS
// ==========================================

function normalizarTextoFinanceiro(valor) {
  return String(valor || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

// ==========================================
// IDENTIFICAR MOVIMENTAÇÕES INTERNAS
// ==========================================

function ehMovimentacaoInterna(transacao) {
  const texto = normalizarTextoFinanceiro(
    [
      transacao.descricao,
      transacao.categoria,
      transacao.operationType,
      transacao.operation_type,
    ]
      .filter(Boolean)
      .join(" "),
  );

  const termos = [
    "caixinha",
    "caixinhas",
    "dinheiro guardado",
    "guardar dinheiro",
    "aplicacao",
    "aplicação",
    "resgate",
    "reserva",
  ];

  return termos.some((termo) =>
    texto.includes(
      normalizarTextoFinanceiro(termo),
    ),
  );
}

// ==========================================
// VERIFICAR SE TRANSAÇÃO É DO MÊS ATUAL
// ==========================================


let deslocamentoMesDashboard = 0;


function alterarMesDashboard(delta) {
  deslocamentoMesDashboard += delta;

  atualizarDashboard();
  if (typeof mostrarCartoesEFaturas === "function") mostrarCartoesEFaturas();
}


function voltarMesAtualDashboard() {
  deslocamentoMesDashboard = 0;

  atualizarDashboard();
  if (typeof mostrarCartoesEFaturas === "function") mostrarCartoesEFaturas();
}


function obterCicloFinanceiroAtual() {
  const hoje = new Date();

  let anoReferencia =
    hoje.getFullYear();

  let mesReferencia =
    hoje.getMonth();

  // Do dia 1 ao dia 10 ainda estamos
  // fechando o mês anterior.
  if (hoje.getDate() <= 10) {
    mesReferencia -= 1;

    if (mesReferencia < 0) {
      mesReferencia = 11;
      anoReferencia -= 1;
    }
  }

  mesReferencia +=
    deslocamentoMesDashboard;

  while (mesReferencia < 0) {
    mesReferencia += 12;
    anoReferencia -= 1;
  }

  while (mesReferencia > 11) {
    mesReferencia -= 12;
    anoReferencia += 1;
  }

  const inicio = new Date(
    anoReferencia,
    mesReferencia,
    11,
    0,
    0,
    0,
    0,
  );

  const fim = new Date(
    anoReferencia,
    mesReferencia + 1,
    10,
    23,
    59,
    59,
    999,
  );

  return {
    inicio,
    fim,
    anoReferencia,
    mesReferencia,
  };
}

function converterDataFinanceira(valor) {
  if (!valor) {
    return null;
  }

  const texto = String(valor);

  // Evita o problema de UTC em datas YYYY-MM-DD.
  const parteData = texto.substring(0, 10);
  const partes = parteData.split("-");

  if (partes.length === 3) {
    const ano = Number(partes[0]);
    const mes = Number(partes[1]);
    const dia = Number(partes[2]);

    if (ano && mes && dia) {
      return new Date(
        ano,
        mes - 1,
        dia,
        12,
        0,
        0,
        0,
      );
    }
  }

  const data = new Date(valor);

  if (Number.isNaN(data.getTime())) {
    return null;
  }

  return data;
}


function transacaoEhDoMesAtual(transacao) {
  const ciclo =
    obterCicloFinanceiroAtual();

  const chaveCiclo =
    `${ciclo.anoReferencia}-${String(
      ciclo.mesReferencia + 1,
    ).padStart(2, "0")}`;

  const chaveTransacao =
    obterChaveTransacao(
      transacao,
    );

  const competenciaManual =
    competenciasTransacoes[
      chaveTransacao
    ];

  // Se existe competência manual,
  // ela passa a definir em qual ciclo
  // a movimentação deve aparecer.
  if (competenciaManual) {
    return (
      competenciaManual ===
      chaveCiclo
    );
  }

  const data =
    converterDataFinanceira(
      transacao?.data,
    );

  if (!data) {
    return false;
  }

  return (
    data >= ciclo.inicio &&
    data <= ciclo.fim
  );
}


// ==========================================
// ENTRADAS / SAÍDAS REAIS DO MÊS
// ==========================================


// ==========================================
// CONCILIAR TRANSFERÊNCIAS ENTRE MINHAS CONTAS
// ==========================================


const CHAVE_INTERNAS_MANUAIS =
  "meuFinanceiroInternasManuais";

const CHAVE_EXTERNAS_MANUAIS =
  "meuFinanceiroExternasManuais";


function obterChaveTransacao(transacao) {
  const id =
    transacao.id ||
    transacao.transactionId ||
    transacao.transaction_id ||
    "";

  const conta =
    normalizarTextoFinanceiro(
      transacao.conta ||
      transacao.accountName ||
      "",
    );

  if (id) {
    return `id:${conta}:${id}`;
  }

  return [
    conta,

    String(
      transacao.data || "",
    ),

    normalizarTextoFinanceiro(
      transacao.descricao || "",
    ),

    String(
      transacao.tipo || "",
    ),

    Math.abs(
      Number(
        transacao.valor || 0,
      ),
    ).toFixed(2),
  ].join("|");
}





let origensEntradas = {};


async function carregarOrigensEntradas() {
  try {
    const dados =
      await buscarDados(
        "/api/origens-entradas",
      );

    origensEntradas =
      dados.origens &&
      typeof dados.origens === "object"
        ? dados.origens
        : {};
  } catch (erro) {
    console.error(
      "Erro ao carregar origem das entradas:",
      erro,
    );

    origensEntradas = {};
  }
}


// Entrada sem origem escolhida: "Rendimentos" já vem como Rendimento
function origemEntradaDe(transacao, chave) {
  if (origensEntradas[chave]) return origensEntradas[chave];
  const texto = String(transacao?.descricao || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  return texto.includes("rendimento") ? "RENDIMENTO" : "OUTRAS";
}

function nomeOrigemEntrada(origem) {
  const nomes = {
    SALARIO_CALVO:
      "Salário / Calvo",

    RAFA:
      "Rafa",

    REEMBOLSO:
      "Reembolso",

    RENDIMENTO:
      "Rendimento",

    RENDA_EXTRA:
      "Renda extra",

    OUTRAS:
      "Outras",
  };

  return nomes[origem] || "Outras";
}


async function alterarOrigemEntrada(
  transacao,
) {
  const chave =
    obterChaveTransacao(
      transacao,
    );

  const atual =
    origemEntradaDe(transacao, chave);

  const resposta = prompt(
    "Qual é a origem desta entrada?\n\n" +
      "1 - Salário / Calvo\n" +
      "2 - Rafa\n" +
      "3 - Reembolso\n" +
      "4 - Outras\n" +
      "5 - Rendimento\n" +
      "6 - Renda extra\n\n" +
      "Digite 0 para remover a classificação manual.",
    atual === "SALARIO_CALVO"
      ? "1"
      : atual === "RAFA"
        ? "2"
        : atual === "REEMBOLSO"
          ? "3"
        : atual === "RENDIMENTO"
          ? "5"
        : atual === "RENDA_EXTRA"
          ? "6"
          : "4",
  );

  if (resposta === null) {
    return;
  }

  const escolha =
    String(resposta).trim();

  const mapa = {
    "1": "SALARIO_CALVO",
    "2": "RAFA",
    "3": "REEMBOLSO",
    "4": "OUTRAS",
    "5": "RENDIMENTO",
    "6": "RENDA_EXTRA",
  };

  try {
    if (escolha === "0") {
      await buscarDados(
        "/api/origens-entradas",
        {
          method: "DELETE",

          headers: {
            "Content-Type":
              "application/json",
          },

          body: JSON.stringify({
            chave,
          }),
        },
      );

      delete origensEntradas[
        chave
      ];

      atualizarDashboard();

      return;
    }

    const origem =
      mapa[escolha];

    if (!origem) {
      alert(
        "Escolha 1, 2, 3, 4, 5, 6 ou 0.",
      );

      return;
    }

    await buscarDados(
      "/api/origens-entradas",
      {
        method: "POST",

        headers: {
          "Content-Type":
            "application/json",
        },

        body: JSON.stringify({
          chave,
          origem,
        }),
      },
    );

    origensEntradas[chave] =
      origem;

    atualizarDashboard();
  } catch (erro) {
    console.error(
      "Erro ao alterar origem da entrada:",
      erro,
    );

    alert(
      "Não foi possível salvar a origem da entrada.",
    );
  }
}


function mostrarResumoOrigensEntradas(
  fluxo,
) {
  const container =
    document.querySelector(
      "#incomeOrigins",
    );

  if (!container) {
    return;
  }

  const totais = {
    SALARIO_CALVO: 0,
    RAFA: 0,
    REEMBOLSO: 0,
    RENDIMENTO: 0,
    RENDA_EXTRA: 0,
    OUTRAS: 0,
  };

  const entradas =
    fluxo.entradasLista || [];

  entradas.forEach((item) => {
    const chave =
      obterChaveTransacao(
        item.transacao,
      );

    const origem =
      origemEntradaDe(item.transacao, chave);

    totais[origem] =
      (totais[origem] || 0) +
      Number(item.valor || 0);
  });

  const total =
    Object.values(totais)
      .reduce(
        (soma, valor) =>
          soma + valor,
        0,
      );

  const linhasEntradas =
    entradas.length
      ? entradas
          .map((item) => {
            const transacao =
              item.transacao;

            const chave =
              obterChaveTransacao(
                transacao,
              );

            const chaveCodificada =
              encodeURIComponent(
                chave,
              );

            const origem =
              origemEntradaDe(transacao, chave);

            return `
              <div
                class="account-flow-item"
                style="
                  margin-top:10px;
                  padding-top:12px;
                  border-top:1px solid #e5e7eb;
                "
              >

                <div class="account-flow-name">

                  <strong>
                    ${escapar(
                      transacao.descricao ||
                      "Entrada",
                    )}
                  </strong>

                  <small
                    style="
                      display:block;
                      margin-top:4px;
                      color:#64748b;
                    "
                  >
                    ${dataBR(
                      transacao.data,
                    )}
                    ·
                    ${escapar(
                      transacao.conta ||
                      "Conta",
                    )}
                    ·
                    ${nomeOrigemEntrada(
                      origem,
                    )}
                  </small>

                </div>

                <div
                  style="
                    display:flex;
                    align-items:center;
                    gap:12px;
                  "
                >

                  <strong class="income">
                    + ${dinheiro(
                      item.valor,
                    )}
                  </strong>

                  <button
                    type="button"
                    class="primary"
                    data-classificar-origem="${chaveCodificada}"
                  >
                    Classificar
                  </button>

                </div>

              </div>
            `;
          })
          .join("")
      : `
          <div class="empty">
            Nenhuma entrada externa neste mês.
          </div>
        `;

  container.innerHTML = `
    <div class="account-flow-item">
      <div class="account-flow-name">
        💼 Salário / Calvo
      </div>

      <div class="account-flow-values">
        <strong class="income">
          ${dinheiro(
            totais.SALARIO_CALVO,
          )}
        </strong>
      </div>
    </div>

    <div class="account-flow-item">
      <div class="account-flow-name">
        👩 Rafa
      </div>

      <div class="account-flow-values">
        <strong class="income">
          ${dinheiro(
            totais.RAFA,
          )}
        </strong>
      </div>
    </div>

    <div class="account-flow-item">
      <div class="account-flow-name">
        ↩️ Reembolsos
      </div>

      <div class="account-flow-values">
        <strong class="income">
          ${dinheiro(
            totais.REEMBOLSO,
          )}
        </strong>
      </div>
    </div>

    <div class="account-flow-item">
      <div class="account-flow-name">
        📈 Rendimentos
      </div>

      <div class="account-flow-values">
        <strong class="income">
          ${dinheiro(
            totais.RENDIMENTO,
          )}
        </strong>
      </div>
    </div>

    <div class="account-flow-item">
      <div class="account-flow-name">
        💵 Renda extra
      </div>

      <div class="account-flow-values">
        <strong class="income">
          ${dinheiro(
            totais.RENDA_EXTRA,
          )}
        </strong>
      </div>
    </div>

    <div class="account-flow-item">
      <div class="account-flow-name">
        💰 Outras / não classificadas
      </div>

      <div class="account-flow-values">
        <strong class="income">
          ${dinheiro(
            totais.OUTRAS,
          )}
        </strong>
      </div>
    </div>

    <div class="account-flow-item">
      <div class="account-flow-name">
        <strong>
          Total das entradas
        </strong>
      </div>

      <div class="account-flow-values">
        <strong class="income">
          ${dinheiro(total)}
        </strong>
      </div>
    </div>

    <div
      style="
        margin-top:22px;
      "
    >
      <h3
        style="
          margin-bottom:8px;
        "
      >
        Classificar entradas
      </h3>

      <p
        style="
          color:#64748b;
          margin-bottom:10px;
        "
      >
        Defina de onde veio cada entrada deste mês.
      </p>

      ${linhasEntradas}
    </div>
  `;

  container
    .querySelectorAll(
      "[data-classificar-origem]",
    )
    .forEach((botao) => {
      botao.addEventListener(
        "click",
        async () => {
          const chave =
            decodeURIComponent(
              botao.dataset
                .classificarOrigem,
            );

          const transacao =
            obterTransacoesFinanceirasUnicas()
              .find(
                (item) =>
                  obterChaveTransacao(
                    item,
                  ) === chave,
              );

          if (transacao) {
            await alterarOrigemEntrada(
              transacao,
            );
          }
        },
      );
    });
}

async function carregarCompetenciasTransacoes() {
  try {
    const dados =
      await buscarDados(
        "/api/competencias-transacoes",
      );

    competenciasTransacoes =
      dados.competencias &&
      typeof dados.competencias === "object"
        ? dados.competencias
        : {};
  } catch (erro) {
    console.error(
      "Erro ao carregar competências das transações:",
      erro,
    );

    competenciasTransacoes = {};
  }
}


function obterCompetenciaNaturalTransacao(
  transacao,
) {
  const data =
    converterDataFinanceira(
      transacao?.data,
    );

  if (!data) {
    return "";
  }

  let ano = data.getFullYear();
  let mes = data.getMonth();

  // O ciclo financeiro vai do dia 11
  // até o dia 10 do mês seguinte.
  if (data.getDate() <= 10) {
    mes -= 1;

    if (mes < 0) {
      mes = 11;
      ano -= 1;
    }
  }

  return `${ano}-${String(
    mes + 1,
  ).padStart(2, "0")}`;
}


function obterCompetenciaTransacao(
  transacao,
) {
  const chave =
    obterChaveTransacao(
      transacao,
    );

  return (
    competenciasTransacoes[chave] ||
    obterCompetenciaNaturalTransacao(
      transacao,
    )
  );
}


async function alterarCompetenciaTransacao(
  transacao,
) {
  const chave =
    obterChaveTransacao(
      transacao,
    );

  const competenciaAtual =
    obterCompetenciaTransacao(
      transacao,
    );

  const resposta = prompt(
    "Mês de referência da movimentação:\n\n" +
      "Use o formato AAAA-MM.\n" +
      "Exemplo: 2026-09\n\n" +
      "Deixe vazio para voltar ao mês original da transação.",
    competenciaAtual,
  );

  if (resposta === null) {
    return;
  }

  const competencia =
    String(resposta).trim();

  try {
    if (!competencia) {
      await buscarDados(
        "/api/competencias-transacoes",
        {
          method: "DELETE",

          headers: {
            "Content-Type": "application/json",
          },

          body: JSON.stringify({
            chave,
          }),
        },
      );

      delete competenciasTransacoes[
        chave
      ];
    } else {
      if (
        !/^\d{4}-\d{2}$/.test(
          competencia,
        )
      ) {
        alert(
          "Digite o mês no formato AAAA-MM.\nExemplo: 2026-09",
        );

        return;
      }

      const mes =
        Number(
          competencia.split("-")[1],
        );

      if (
        mes < 1 ||
        mes > 12
      ) {
        alert(
          "Informe um mês válido entre 01 e 12.",
        );

        return;
      }

      await buscarDados(
        "/api/competencias-transacoes",
        {
          method: "POST",

          headers: {
            "Content-Type": "application/json",
          },

          body: JSON.stringify({
            chave,
            competencia,
          }),
        },
      );

      competenciasTransacoes[
        chave
      ] = competencia;
    }

    atualizarDashboard();

    alert(
      competencia
        ? `Movimentação atribuída a ${competencia}.`
        : "Mês de referência restaurado para o original.",
    );
  } catch (erro) {
    console.error(
      "Erro ao alterar competência:",
      erro,
    );

    alert(
      "Erro ao alterar o mês de referência: " +
        erro.message,
    );
  }
}


function obterExternasManuais() {
  try {
    const dados =
      JSON.parse(
        localStorage.getItem(
          CHAVE_EXTERNAS_MANUAIS,
        ) || "[]",
      );

    return new Set(
      Array.isArray(dados)
        ? dados
        : [],
    );
  } catch {
    return new Set();
  }
}


function salvarExternasManuais(conjunto) {
  localStorage.setItem(
    CHAVE_EXTERNAS_MANUAIS,
    JSON.stringify(
      [...conjunto],
    ),
  );
}



async function salvarClassificacaoFinanceiraServidor(
  chave,
  classificacao,
) {
  return buscarDados(
    "/api/classificacoes-financeiras",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        chave,
        classificacao,
      }),
    },
  );
}

async function excluirClassificacaoFinanceiraServidor(
  chave,
) {
  return buscarDados(
    "/api/classificacoes-financeiras",
    {
      method: "DELETE",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        chave,
      }),
    },
  );
}

async function sincronizarClassificacoesFinanceiras() {
  try {
    const internasLocais =
      obterInternasManuais();

    const externasLocais =
      obterExternasManuais();

    const dados =
      await buscarDados(
        "/api/classificacoes-financeiras",
      );

    const internasServidor =
      Array.isArray(dados.internas)
        ? dados.internas
        : [];

    const externasServidor =
      Array.isArray(dados.externas)
        ? dados.externas
        : [];

    const servidorVazio =
      internasServidor.length === 0 &&
      externasServidor.length === 0;

    const possuiDadosLocais =
      internasLocais.size > 0 ||
      externasLocais.size > 0;

    if (
      servidorVazio &&
      possuiDadosLocais
    ) {
      await buscarDados(
        "/api/classificacoes-financeiras/importar",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            internas: [
              ...internasLocais,
            ],
            externas: [
              ...externasLocais,
            ],
          }),
        },
      );

      return;
    }

    salvarInternasManuais(
      new Set(internasServidor),
    );

    salvarExternasManuais(
      new Set(externasServidor),
    );
  } catch (erro) {
    console.error(
      "Erro ao sincronizar classificações:",
      erro,
    );
  }
}

function ehExternaManual(transacao) {
  return obterExternasManuais()
    .has(
      obterChaveTransacao(
        transacao,
      ),
    );
}


async function marcarComoExterna(transacao) {
  const chave =
    obterChaveTransacao(
      transacao,
    );

  const externas =
    obterExternasManuais();

  const internas =
    obterInternasManuais();

  externas.add(chave);
  internas.delete(chave);

  salvarExternasManuais(
    externas,
  );

  salvarInternasManuais(
    internas,
  );

  atualizarDashboard();

  try {
    await salvarClassificacaoFinanceiraServidor(
      chave,
      "EXTERNA",
    );
  } catch (erro) {
    console.error(
      "Erro ao salvar classificação externa:",
      erro,
    );
  }
}

async function marcarComoInterna(transacao) {
  const chave =
    obterChaveTransacao(
      transacao,
    );

  const externas =
    obterExternasManuais();

  const internas =
    obterInternasManuais();

  externas.delete(chave);
  internas.add(chave);

  salvarExternasManuais(
    externas,
  );

  salvarInternasManuais(
    internas,
  );

  atualizarDashboard();

  try {
    await salvarClassificacaoFinanceiraServidor(
      chave,
      "INTERNA",
    );
  } catch (erro) {
    console.error(
      "Erro ao salvar classificação interna:",
      erro,
    );
  }
}

async function limparClassificacaoFinanceira(transacao) {
  const chave =
    obterChaveTransacao(
      transacao,
    );

  const externas =
    obterExternasManuais();

  const internas =
    obterInternasManuais();

  externas.delete(chave);
  internas.delete(chave);

  salvarExternasManuais(
    externas,
  );

  salvarInternasManuais(
    internas,
  );

  atualizarDashboard();

  try {
    await excluirClassificacaoFinanceiraServidor(
      chave,
    );
  } catch (erro) {
    console.error(
      "Erro ao limpar classificação:",
      erro,
    );
  }
}

function obterInternasManuais() {
  try {
    const dados =
      JSON.parse(
        localStorage.getItem(
          CHAVE_INTERNAS_MANUAIS,
        ) || "[]",
      );

    return new Set(
      Array.isArray(dados)
        ? dados
        : [],
    );
  } catch {
    return new Set();
  }
}


function salvarInternasManuais(conjunto) {
  localStorage.setItem(
    CHAVE_INTERNAS_MANUAIS,
    JSON.stringify(
      [...conjunto],
    ),
  );
}


function ehInternaManual(transacao) {
  return obterInternasManuais()
    .has(
      obterChaveTransacao(
        transacao,
      ),
    );
}


function alternarInternaManual(transacao) {
  const conjunto =
    obterInternasManuais();

  const chave =
    obterChaveTransacao(
      transacao,
    );

  if (conjunto.has(chave)) {
    conjunto.delete(chave);
  } else {
    conjunto.add(chave);
  }

  salvarInternasManuais(
    conjunto,
  );

  atualizarDashboard();
}


function obterTransacoesFinanceirasUnicas() {
  const transacoes =
    Array.isArray(state.transacoes)
      ? state.transacoes
      : [];

  const vistas =
    new Set();

  const resultado = [];

  transacoes.forEach(
    (transacao) => {
      const chave =
        obterChaveTransacao(
          transacao,
        );

      if (
        vistas.has(chave)
      ) {
        return;
      }

      vistas.add(chave);

      resultado.push(
        transacao,
      );
    },
  );

  return resultado;
}


function pareceTransferencia(transacao) {
  const texto =
    normalizarTextoFinanceiro(
      [
        transacao.descricao,
        transacao.categoria,
        transacao.operationType,
        transacao.operation_type,
      ]
        .filter(Boolean)
        .join(" "),
    );

  const termos = [
    "pix",
    "transferencia",
    "transfer",
    "ted",
    "doc",
    "entre contas",
    "recebimento pix",
    "envio pix",
    "pix recebido",
    "pix enviado",
    "resgate",
    "aplicacao",
  ];

  return termos.some(
    (termo) =>
      texto.includes(
        normalizarTextoFinanceiro(
          termo,
        ),
      ),
  );
}


let cacheConciliacaoTransferencias = {
  transacoesReferencia: null,
  resultado: null,
};

function obterConciliacaoTransferencias() {
  if (
    cacheConciliacaoTransferencias.transacoesReferencia ===
      state.transacoes &&
    cacheConciliacaoTransferencias.resultado
  ) {
    return cacheConciliacaoTransferencias.resultado;
  }

  const transacoes =
    obterTransacoesFinanceirasUnicas();

  const internas =
    new Set();

  const pares = [];

  function obterData(
    transacao,
  ) {
    const data =
      new Date(
        transacao?.data,
      );

    return Number.isNaN(
      data.getTime(),
    )
      ? null
      : data;
  }

  function obterConta(
    transacao,
  ) {
    return normalizarTextoFinanceiro(
      transacao?.conta ||
      transacao?.accountName ||
      "",
    );
  }

  for (
    let i = 0;
    i < transacoes.length;
    i++
  ) {
    const primeira =
      transacoes[i];

    if (
      internas.has(
        primeira,
      )
    ) {
      continue;
    }

    const analisePrimeira =
      analisarTransacao(
        primeira,
      );

    if (
      analisePrimeira.ehCartao
    ) {
      continue;
    }

    // Movimentações de caixinha, reserva e investimento
    // não podem formar pares de transferência bancária.
    if (
      ehInternaEvidente(primeira) ||
      ehMovimentacaoInterna(primeira)
    ) {
      continue;
    }

    const dataPrimeira =
      obterData(
        primeira,
      );

    if (!dataPrimeira) {
      continue;
    }

    const contaPrimeira =
      obterConta(
        primeira,
      );

    let melhor = null;

    for (
      let j = 0;
      j < transacoes.length;
      j++
    ) {
      if (i === j) {
        continue;
      }

      const segunda =
        transacoes[j];

      if (
        internas.has(
          segunda,
        )
      ) {
        continue;
      }

      const textoPrimeira =
        normalizarTextoFinanceiro(
          primeira.descricao || ""
        );

      const textoSegunda =
        normalizarTextoFinanceiro(
          segunda.descricao || ""
        );

      const envolveRafa =
        textoPrimeira.includes("rafaella") ||
        textoPrimeira.includes("rafa ") ||
        textoSegunda.includes("rafaella") ||
        textoSegunda.includes("rafa ");

      if (envolveRafa) {
        continue;
      }

      const analiseSegunda =
        analisarTransacao(
          segunda,
        );

      if (
        analiseSegunda.ehCartao
      ) {
        continue;
      }

      // Não usar movimentações de caixinha/reserva
      // para conciliar transferências entre contas.
      if (
        ehInternaEvidente(segunda) ||
        ehMovimentacaoInterna(segunda)
      ) {
        continue;
      }

      const sentidosOpostos =
        (
          analisePrimeira.ehEntrada &&
          analiseSegunda.ehSaida
        ) ||
        (
          analisePrimeira.ehSaida &&
          analiseSegunda.ehEntrada
        );

      if (!sentidosOpostos) {
        continue;
      }

      const diferencaValor =
        Math.abs(
          analisePrimeira.valor -
          analiseSegunda.valor,
        );

      if (
        diferencaValor > 0.05
      ) {
        continue;
      }

      const contaSegunda =
        obterConta(
          segunda,
        );

      if (
        !contaPrimeira ||
        !contaSegunda ||
        contaPrimeira ===
          contaSegunda
      ) {
        continue;
      }

      const dataSegunda =
        obterData(
          segunda,
        );

      if (!dataSegunda) {
        continue;
      }

      const diferencaDias =
        Math.abs(
          dataPrimeira -
          dataSegunda,
        ) /
        (
          1000 *
          60 *
          60 *
          24
        );

      if (
        diferencaDias > 3
      ) {
        continue;
      }

      let pontos = 0;

      // Mesmo valor
      if (
        diferencaValor <= 0.01
      ) {
        pontos += 2;
      }

      // Quanto mais perto no tempo,
      // maior a confiança.
      if (
        diferencaDias < 0.25
      ) {
        pontos += 4;
      } else if (
        diferencaDias <= 1.1
      ) {
        pontos += 3;
      } else if (
        diferencaDias <= 2.1
      ) {
        pontos += 2;
      } else {
        pontos += 1;
      }

      if (
        pareceTransferencia(
          primeira,
        )
      ) {
        pontos += 2;
      }

      if (
        pareceTransferencia(
          segunda,
        )
      ) {
        pontos += 2;
      }

      if (
        ehMovimentacaoInterna(
          primeira,
        )
      ) {
        pontos += 3;
      }

      if (
        ehMovimentacaoInterna(
          segunda,
        )
      ) {
        pontos += 3;
      }

      if (
        !melhor ||
        pontos >
          melhor.pontos ||
        (
          pontos ===
            melhor.pontos &&
          diferencaDias <
            melhor.diferencaDias
        )
      ) {
        melhor = {
          segunda,
          analiseSegunda,
          pontos,
          diferencaDias,
        };
      }
    }

    // Mesmo valor + mesmo dia
    // já é evidência forte.
    //
    // Em datas diferentes exigimos
    // algum indício adicional.
    if (
      !melhor ||
      melhor.pontos < 5
    ) {
      continue;
    }

    const segunda =
      melhor.segunda;

    internas.add(
      primeira,
    );

    internas.add(
      segunda,
    );

    const saida =
      analisePrimeira.ehSaida
        ? primeira
        : segunda;

    const entrada =
      analisePrimeira.ehEntrada
        ? primeira
        : segunda;

    pares.push({
      saida,
      entrada,

      valor:
        analisePrimeira.valor,

      confianca:
        melhor.pontos,
    });
  }

  const resultado = {
    internas,
    pares,
    transacoes,
  };

  cacheConciliacaoTransferencias = {
    transacoesReferencia: state.transacoes,
    resultado,
  };

  return resultado;
}



// ==========================================
// REGRAS FINAIS DO FLUXO FINANCEIRO
// ==========================================

function ehInternaEvidente(transacao) {
  const texto =
    normalizarTextoFinanceiro(
      [
        transacao.descricao,
        transacao.categoria,
        transacao.operationType,
        transacao.operation_type,
      ]
        .filter(Boolean)
        .join(" "),
    );

  const termosInternos = [
    "dinheiro retirado",
    "valor recebido de investimentos",
    "valor recebido de investimento",
    "resgate de investimento",
    "resgate investimento",
    "resgate caixinha",
    "retirada caixinha",
    "retirada de caixinha",
    "dinheiro guardado",
    "guardar dinheiro",
    "aplicacao",
    "aplicação",
    "caixinha",
  ];

  return termosInternos.some(
    (termo) =>
      texto.includes(
        normalizarTextoFinanceiro(
          termo,
        ),
      ),
  );
}


function ehRendimento(transacao) {
  const texto = normalizarTextoFinanceiro(
    [transacao?.descricao, transacao?.categoria]
      .filter(Boolean)
      .join(" "),
  );

  return texto.includes("rendimento");
}


function ehEntradaExternaEvidente(
  transacao,
  analise,
) {
  if (
    !analise ||
    !analise.ehEntrada
  ) {
    return false;
  }

  const texto =
    normalizarTextoFinanceiro(
      [
        transacao.descricao,
        transacao.categoria,
        transacao.operationType,
        transacao.operation_type,
      ]
        .filter(Boolean)
        .join(" "),
    );

  // Salário, rendimento, estorno etc.
  const termosExternos = [
    "salario",
    "salário",
    "rendimentos",
    "rendimento",
    "dividendos",
    "estorno",
    "cashback",
    "reembolso",
  ];

  if (
    termosExternos.some(
      (termo) =>
        texto.includes(
          normalizarTextoFinanceiro(
            termo,
          ),
        ),
    )
  ) {
    return true;
  }

  // PIX RECEBIDO de pessoa/empresa é entrada externa,
  // desde que já não tenha sido pareado com outra conta sua.
  if (
    texto.includes("pix recebido") ||
    texto.includes("pix recebido de") ||
    texto.includes("recebimento pix")
  ) {
    return true;
  }

  return false;
}


function obterResumoFluxoMes() {
  let entradas = 0;
  let saidas = 0;

  let pendenteEntradas = 0;
  let pendenteSaidas = 0;

  const entradasLista = [];
  const saidasLista = [];

  const pendentesEntradaLista = [];
  const pendentesSaidaLista = [];

  const internasManuaisLista = [];
  const internasAutomaticasLista = [];

  // Rendimentos (Mercado Pago, caixinhas...) não são renda:
  // ficam numa conta separada e não precisam ser classificados.
  let rendimentos = 0;
  const rendimentosLista = [];

  const conciliacao =
    obterConciliacaoTransferencias();

  const internasAvulsas =
    new Set();


  conciliacao.transacoes.forEach(
    (transacao) => {
      if (
        !transacaoEhDoMesAtual(
          transacao,
        )
      ) {
        return;
      }

      const analise =
        analisarTransacao(
          transacao,
        );

      if (analise.ehCartao) {
        return;
      }


      // ======================================
      // TRANSFERÊNCIA ENTRE CONTAS PRÓPRIAS
      // ======================================

      if (
        conciliacao.internas.has(
          transacao,
        )
      ) {
        return;
      }


      // ======================================
      // RENDIMENTO: SEPARADO, NÃO É RENDA
      // ======================================

      if (
        analise.ehEntrada &&
        ehRendimento(transacao)
      ) {
        rendimentos += analise.valor;

        rendimentosLista.push({
          transacao,
          valor: analise.valor,
        });

        return;
      }


      // ======================================
      // MARCADA MANUALMENTE COMO INTERNA
      // ======================================

      if (
        ehInternaManual(
          transacao,
        )
      ) {
        internasAvulsas.add(
          transacao,
        );

        internasManuaisLista.push({
          transacao,
          valor:
            analise.valor,
        });

        return;
      }


      // ======================================
      // CAIXINHA / RESERVA / INVESTIMENTO
      // ======================================

      if (
        ehInternaEvidente(
          transacao,
        ) ||
        ehMovimentacaoInterna(
          transacao,
        )
      ) {
        internasAvulsas.add(
          transacao,
        );

        internasAutomaticasLista.push({
          transacao,
          valor:
            analise.valor,
        });

        return;
      }


      // ======================================
      // CLASSIFICAÇÃO MANUAL EXTERNA
      // ======================================

      if (
        ehExternaManual(
          transacao,
        )
      ) {
        if (
          analise.ehEntrada
        ) {
          entradas +=
            analise.valor;

          entradasLista.push({
            transacao,
            valor:
              analise.valor,
            confirmado:
              true,
          });
        }

        if (
          analise.ehSaida
        ) {
          saidas +=
            analise.valor;

          saidasLista.push({
            transacao,
            valor:
              analise.valor,
            confirmado:
              true,
          });
        }

        return;
      }


      // ======================================
      // ENTRADA CLARAMENTE EXTERNA
      // ======================================

      if (
        ehEntradaExternaEvidente(
          transacao,
          analise,
        )
      ) {
        entradas +=
          analise.valor;

        entradasLista.push({
          transacao,
          valor:
            analise.valor,
          confirmado:
            false,
        });

        return;
      }


      // ======================================
      // TRANSFERÊNCIA AMBÍGUA
      // ======================================

      if (
        pareceTransferencia(
          transacao,
        )
      ) {
        if (
          analise.ehEntrada
        ) {
          pendenteEntradas +=
            analise.valor;

          pendentesEntradaLista.push({
            transacao,
            valor:
              analise.valor,
          });
        }

        if (
          analise.ehSaida
        ) {
          pendenteSaidas +=
            analise.valor;

          pendentesSaidaLista.push({
            transacao,
            valor:
              analise.valor,
          });
        }

        return;
      }


      // ======================================
      // MOVIMENTAÇÃO NORMAL EXTERNA
      // ======================================

      if (
        analise.ehEntrada
      ) {
        entradas +=
          analise.valor;

        entradasLista.push({
          transacao,
          valor:
            analise.valor,
          confirmado:
            false,
        });
      }

      if (
        analise.ehSaida
      ) {
        saidas +=
          analise.valor;

        saidasLista.push({
          transacao,
          valor:
            analise.valor,
          confirmado:
            false,
        });
      }
    },
  );


  const paresDoMes =
    conciliacao.pares.filter(
      (par) =>
        transacaoEhDoMesAtual(
          par.saida,
        ) ||
        transacaoEhDoMesAtual(
          par.entrada,
        ),
    );


  const internasConciliadas =
    paresDoMes.reduce(
      (total, par) =>
        total +
        Number(
          par.valor || 0,
        ),
      0,
    );


  const internasNaoPareadas =
    [...internasAvulsas]
      .reduce(
        (
          total,
          transacao,
        ) => {
          const analise =
            analisarTransacao(
              transacao,
            );

          return (
            total +
            analise.valor
          );
        },
        0,
      );


  const totalOriginais =
    Array.isArray(
      state.transacoes,
    )
      ? state.transacoes.length
      : 0;


  const duplicadasRemovidas =
    Math.max(
      totalOriginais -
      conciliacao
        .transacoes
        .length,
      0,
    );


  return {
    entradas,
    saidas,

    resultado:
      entradas -
      saidas,

    internas:
      internasConciliadas +
      internasNaoPareadas,

    internasConciliadas,

    quantidadeTransferencias:
      paresDoMes.length,

    entradasLista,
    saidasLista,

    pendenteEntradas,
    pendenteSaidas,

    pendentesEntradaLista,
    pendentesSaidaLista,

    internasManuaisLista,
    internasAutomaticasLista,

    rendimentos,
    rendimentosLista,

    paresDoMes,

    duplicadasRemovidas,

    conciliacao,
  };
}

// ==========================================
// CONTAS FIXAS PENDENTES DO MÊS ATUAL
// ==========================================

function obterMesAutomaticoContasFixas() {
  const hoje = new Date();

  let ano = hoje.getFullYear();
  let mes = hoje.getMonth();

  // A partir do dia 11, começamos a preparar
  // as contas do próximo mês.
  if (hoje.getDate() >= 11) {
    mes += 1;

    if (mes > 11) {
      mes = 0;
      ano += 1;
    }
  }

  return {
    ano,
    mes,
    data: new Date(
      ano,
      mes,
      1,
    ),
  };
}


function obterResumoContasFixasPorMes(
  ano,
  mes,
) {
  const contas =
    pegarContasFixas();

  let fixasTotal = 0;
  let fixasPago = 0;
  let fixasPendente = 0;

  let parcelasTotal = 0;
  let parcelasPago = 0;
  let parcelasPendente = 0;

  const pendentes = [];

  contas.forEach((conta) => {
    if (conta.finalizada === true) {
      return;
    }

    const ehParcelada =
      conta.tipo === "parcelada" ||
      Number(
        conta.totalParcelas || 0,
      ) > 0;

    if (ehParcelada) {
      const totalParcelas =
        Number(
          conta.totalParcelas || 0,
        );

      const parcelaInicial =
        Number(
          conta.parcelaAtual || 1,
        );

      const anoInicial =
        Number(
          conta.anoInicioParcela ||
          ano,
        );

      const mesInicial =
        Number(
          conta.mesInicioParcela ??
          mes,
        );

      const diferencaMeses =
        (ano - anoInicial) * 12 +
        (mes - mesInicial);

      const parcelaDoMes =
        parcelaInicial +
        diferencaMeses;

      if (
        parcelaDoMes <
          parcelaInicial ||
        parcelaDoMes >
          totalParcelas
      ) {
        return;
      }
    }

    const valor =
      Math.abs(
        Number(
          conta.amount || 0,
        ),
      );

    const chaveMes =
      `${ano}-${String(
        mes + 1,
      ).padStart(2, "0")}`;

    const foiPaga =
      Array.isArray(
        conta.pagamentos,
      ) &&
      conta.pagamentos.includes(
        chaveMes,
      );

    if (ehParcelada) {
      parcelasTotal += valor;

      if (foiPaga) {
        parcelasPago += valor;
      } else {
        parcelasPendente += valor;

        pendentes.push({
          nome:
            conta.name ||
            "Parcela",
          valor,
        });
      }

      return;
    }

    fixasTotal += valor;

    if (foiPaga) {
      fixasPago += valor;
    } else {
      fixasPendente += valor;

      pendentes.push({
        nome:
          conta.name ||
          "Conta fixa",
        valor,
      });
    }
  });

  return {
    total:
      fixasTotal +
      parcelasTotal,

    pago:
      fixasPago +
      parcelasPago,

    pendente:
      fixasPendente +
      parcelasPendente,

    fixasTotal,
    fixasPago,
    fixasPendente,

    parcelasTotal,
    parcelasPago,
    parcelasPendente,

    pendentes,
  };
}


function obterResumoContasFixasPorCiclo(ciclo) {
  const contas = pegarContasFixas();

  let fixasTotal = 0;
  let fixasPago = 0;
  let fixasPendente = 0;
  let parcelasTotal = 0;
  let parcelasPago = 0;
  let parcelasPendente = 0;
  let quantidade = 0;

  const pendentes = [];

  contas.forEach((conta) => {
    if (conta.finalizada === true) {
      return;
    }

    const diaVencimento = Math.max(
      1,
      Math.min(31, Number(conta.day || 1)),
    );

    // O ciclo financeiro vai do dia 11 até o dia 10 do mês seguinte.
    // Logo, vencimentos de 1 a 10 pertencem ao mês seguinte do ciclo.
    let anoCompetencia = ciclo.anoReferencia;
    let mesCompetencia = ciclo.mesReferencia;

    if (diaVencimento <= 10) {
      mesCompetencia += 1;

      if (mesCompetencia > 11) {
        mesCompetencia = 0;
        anoCompetencia += 1;
      }
    }

    const ehParcelada =
      conta.tipo === "parcelada" ||
      Number(conta.totalParcelas || 0) > 0;

    if (ehParcelada) {
      const totalParcelas = Number(conta.totalParcelas || 0);
      const parcelaInicial = Number(conta.parcelaAtual || 1);
      const anoInicial = Number(conta.anoInicioParcela || anoCompetencia);
      const mesInicial = Number(conta.mesInicioParcela ?? mesCompetencia);
      const diferencaMeses =
        (anoCompetencia - anoInicial) * 12 +
        (mesCompetencia - mesInicial);
      const parcelaDoMes =
        parcelaInicial + diferencaMeses;

      if (
        parcelaDoMes < parcelaInicial ||
        parcelaDoMes > totalParcelas
      ) {
        return;
      }
    } else {
      const anoInicio = Number(conta.anoInicioParcela || 0);
      const mesInicio = Number(conta.mesInicioParcela);

      if (anoInicio && Number.isFinite(mesInicio)) {
        const competencia =
          anoCompetencia * 12 + mesCompetencia;
        const inicio =
          anoInicio * 12 + mesInicio;

        if (competencia < inicio) {
          return;
        }
      }
    }

    const valor = Math.abs(Number(conta.amount || 0));
    const chaveMes =
      `${anoCompetencia}-${String(
        mesCompetencia + 1,
      ).padStart(2, "0")}`;

    const foiPaga =
      Array.isArray(conta.pagamentos) &&
      conta.pagamentos.includes(chaveMes);

    quantidade += 1;

    if (ehParcelada) {
      parcelasTotal += valor;

      if (foiPaga) {
        parcelasPago += valor;
      } else {
        parcelasPendente += valor;
        pendentes.push({
          nome: conta.name || "Parcela",
          valor,
          vencimento: chaveMes,
        });
      }

      return;
    }

    fixasTotal += valor;

    if (foiPaga) {
      fixasPago += valor;
    } else {
      fixasPendente += valor;
      pendentes.push({
        nome: conta.name || "Conta fixa",
        valor,
        vencimento: chaveMes,
      });
    }
  });

  return {
    total: fixasTotal + parcelasTotal,
    pago: fixasPago + parcelasPago,
    pendente: fixasPendente + parcelasPendente,
    fixasTotal,
    fixasPago,
    fixasPendente,
    parcelasTotal,
    parcelasPago,
    parcelasPendente,
    quantidade,
    pendentes,
  };
}


function obterResumoContasFixasMesAtual() {
  const ciclo =
    obterCicloFinanceiroAtual();

  return {
    ...obterResumoContasFixasPorCiclo(
      ciclo,
    ),

    ano:
      ciclo.anoReferencia,

    mes:
      ciclo.mesReferencia,
  };
}


// ==========================================
// VALOR DA FATURA
// ==========================================

function obterValorFaturaDashboard(fatura) {
  if (!fatura) {
    return 0;
  }

  const cartao =
    (state.cartoes || []).find(
      (item) =>
        String(item.id) ===
        String(fatura.accountId)
    );

  if (fatura.virtual === true) return null;
  if (!cartao) {
    const bruto = fatura.totalAmount ?? fatura.valor;
    if (bruto == null || bruto === "") return null;
    const valor = Number(bruto);
    return Number.isFinite(valor) ? Math.abs(valor) : null;
  }

  return obterValorCorretoFatura(cartao, fatura);
}

// ==========================================
// FATURAS COM VENCIMENTO NO MÊS
// ==========================================

function obterResumoFaturasMesAtual() {
  const ciclo =
    obterCicloFinanceiroAtual();

  // Só o ciclo financeiro presente pode usar get-bill-summary: a API
  // descreve a fatura aberta de hoje, nunca um mês histórico ou futuro.
  if (deslocamentoMesDashboard === 0) {
    const ids = new Set();
    const cartoesAtual = (state.cartoes || []).filter(cartao => {
      const id = String(cartao?.id || "");
      if (!id || modoCartao(cartao) === "ESCONDER" || ids.has(id)) return false;
      ids.add(id);
      return true;
    });
    const entradas = cartoesAtual.map(cartao => ({
      accountId: cartao.id,
      valor: valorFaturaDoCartao(cartao),
    }));
    const informadas = entradas.filter(c => c.valor != null);
    const pendentes = entradas.length - informadas.length;
    return {
      total: informadas.reduce((s, c) => s + c.valor, 0),
      quantidade: informadas.length,
      pendentes,
      incompleto: pendentes > 0,
      estimada: true,
      faturas: [],
      anoVencimento: ciclo.mesReferencia === 11 ? ciclo.anoReferencia + 1 : ciclo.anoReferencia,
      mesVencimento: (ciclo.mesReferencia + 1) % 12,
    };
  }

  // A fatura referente ao mês financeiro
  // vence no mês seguinte.
  let anoVencimento =
    ciclo.anoReferencia;

  let mesVencimento =
    ciclo.mesReferencia + 1;

  if (mesVencimento > 11) {
    mesVencimento = 0;
    anoVencimento += 1;
  }

  const faturasMes =
    state.faturas.filter((fatura) => {
      if (!fatura?.dueDate || fatura.virtual === true) {
        return false;
      }

      const cartaoDaFatura =
        (state.cartoes || []).find(
          (cartao) =>
            String(cartao.id) ===
            String(fatura.accountId)
        );

      if (
        cartaoDaFatura &&
        cartaoItauAuxiliar(
          cartaoDaFatura
        )
      ) {
        return false;
      }

      const partes =
        String(fatura.dueDate)
          .substring(0, 10)
          .split("-");

      if (partes.length !== 3) {
        return false;
      }

      const ano =
        Number(partes[0]);

      const mes =
        Number(partes[1]) - 1;

      return (
        ano === anoVencimento &&
        mes === mesVencimento
      );
    });

  // Evita duplicidade de fatura virtual + real.
  const faturasPorCartao =
    new Map();

  faturasMes.forEach((fatura) => {
    const chave =
      String(
        fatura.accountId ||
        fatura.id ||
        "",
      );

    const existente =
      faturasPorCartao.get(chave);

    if (!existente) {
      faturasPorCartao.set(
        chave,
        fatura,
      );

      return;
    }

    // Prefere fatura real.
    if (
      existente.virtual &&
      !fatura.virtual
    ) {
      faturasPorCartao.set(
        chave,
        fatura,
      );

      return;
    }

    if (
      obterValorFaturaDashboard(fatura) >
      obterValorFaturaDashboard(existente)
    ) {
      faturasPorCartao.set(
        chave,
        fatura,
      );
    }
  });

  const faturas =
    [...faturasPorCartao.values()];

  const valores = faturas.map(f => obterValorFaturaDashboard(f));
  const total = valores.reduce((soma,v) => soma + (v == null ? 0 : v), 0);
  const comValor = new Set(faturas.filter((_,i) => valores[i] != null).map(f => String(f.accountId)));
  const pendentes = (state.cartoes || [])
    .filter(c => modoCartao(c) !== "ESCONDER" && !comValor.has(String(c.id)))
    .length;
  return {
    total,
    quantidade: valores.filter(v => v != null).length,
    pendentes,
    incompleto: pendentes > 0,
    faturas,
    anoVencimento,
    mesVencimento,
  };
}

// ==========================================
// COMPROMISSOS DO MÊS
// ==========================================

function atualizarCompromissosMes() {
  const faturas =
    obterResumoFaturasMesAtual();

  const fixas =
    obterResumoContasFixasMesAtual();

  const total =
    faturas.total +
    fixas.fixasPendente +
    fixas.parcelasPendente;

  const caixinhaSalarios =
    (state.caixinhas || []).find(
      (caixinha) =>
        normalizarTextoFinanceiro(
          caixinha.nome || ""
        ) === "salarios"
    );

  const saldoSalarios =
    Number(
      caixinhaSalarios?.saldo || 0
    );

  const saldoDepois =
    saldoSalarios - total;

  const faturasElemento =
    document.querySelector(
      "#monthlyBillsTotal",
    );

  const quantidadeElemento =
    document.querySelector(
      "#monthlyBillsCount",
    );

  const fixasElemento =
    document.querySelector(
      "#monthlyFixedPending",
    );

  const parcelasElemento =
    document.querySelector(
      "#monthlyInstallmentsPending",
    );

  const totalElemento =
    document.querySelector(
      "#monthlyCommitmentsTotal",
    );

  const saldoElemento =
    document.querySelector(
      "#balanceAfterCommitments",
    );

  if (faturasElemento) {
    faturasElemento.textContent = faturas.incompleto
      ? (faturas.quantidade > 0 ? dinheiro(faturas.total) + " · parcial" : "Aguardando faturas")
      : (faturas.estimada ? dinheiro(faturas.total) + " · estimado" : dinheiro(faturas.total));
  }

  if (quantidadeElemento) {
    quantidadeElemento.textContent =
      `${faturas.quantidade} fatura${faturas.quantidade === 1 ? "" : "s"} informada${faturas.quantidade === 1 ? "" : "s"}` +
      (faturas.pendentes ? ` · ${faturas.pendentes} pendente(s)` : "");
  }

  if (fixasElemento) {
    fixasElemento.textContent =
      dinheiro(
        fixas.fixasPendente
      );
  }

  if (parcelasElemento) {
    parcelasElemento.textContent =
      dinheiro(
        fixas.parcelasPendente
      );
  }

  if (totalElemento) {
    totalElemento.textContent = faturas.incompleto
      ? `Pelo menos ${dinheiro(total)}`
      : faturas.estimada ? `≈ ${dinheiro(total)}` : dinheiro(total);
  }

  if (saldoElemento) {
    saldoElemento.textContent = faturas.incompleto
      ? "Indisponível · faltam faturas"
      : faturas.estimada ? `≈ ${dinheiro(saldoDepois)}` : dinheiro(saldoDepois);
    saldoElemento.classList.toggle("income", !faturas.incompleto && saldoDepois >= 0);
    saldoElemento.classList.toggle("expense", !faturas.incompleto && saldoDepois < 0);
  }
}

// ==========================================
// FLUXO POR CONTA
// ==========================================


// ==========================================
// CONFERÊNCIA DO FLUXO EXTERNO
// ==========================================

function mostrarDetalhesFluxo() {
  const fluxo =
    obterResumoFluxoMes();

  mostrarResumoOrigensEntradas(
    fluxo,
  );

  renderizarGraficoFluxoMensal();

  renderizarResumoCaixinhasDashboard();

  const referencia =
    document.querySelector(
      ".account-flow-panel",
    );

  if (!referencia) {
    return;
  }

  let painel =
    document.querySelector(
      "#flowAuditPanel",
    );

  if (!painel) {
    painel =
      document.createElement(
        "article",
      );

    painel.id =
      "flowAuditPanel";

    painel.className =
      "panel flow-audit-panel";

    referencia.insertAdjacentElement(
      "afterend",
      painel,
    );
  }


  const todas =
    [
      ...fluxo.entradasLista.map(
        (item) => ({
          ...item,
          grupo:
            "entrada",
        }),
      ),

      ...fluxo.saidasLista.map(
        (item) => ({
          ...item,
          grupo:
            "saida",
        }),
      ),

      ...fluxo.pendentesEntradaLista.map(
        (item) => ({
          ...item,
          grupo:
            "pendente-entrada",
        }),
      ),

      ...fluxo.pendentesSaidaLista.map(
        (item) => ({
          ...item,
          grupo:
            "pendente-saida",
        }),
      ),
    ];


  const contas =
    [...new Set(
      todas
        .map(
          (item) =>
            item.transacao.conta ||
            item.transacao.accountName ||
            "Conta",
        )
        .filter(Boolean),
    )]
      .sort(
        (a, b) =>
          a.localeCompare(
            b,
            "pt-BR",
          ),
      );


  painel.innerHTML = `

    <div class="panel-head">

      <div>

        <p class="eyebrow">
          CONFERÊNCIA
        </p>

        <h2>
          Entradas e saídas externas
        </h2>

        <p>
          PIX e transferências sem confirmação ficam
          pendentes para não inflar seus valores.
        </p>

      </div>

    </div>


    <div class="flow-audit-summary">

      <div>
        <span>
          Entradas externas
        </span>

        <strong class="income">
          ${dinheiro(
            fluxo.entradas,
          )}
        </strong>
      </div>


      <div>
        <span>
          Saídas externas
        </span>

        <strong class="expense">
          ${dinheiro(
            fluxo.saidas,
          )}
        </strong>
      </div>


      <div>
        <span>
          Transferências internas
        </span>

        <strong class="internal">
          ${dinheiro(
            fluxo.internas,
          )}
        </strong>
      </div>


      <div class="flow-review-card">

        <span>
          A revisar
        </span>

        <strong>
          ${dinheiro(
            fluxo.pendenteEntradas +
            fluxo.pendenteSaidas,
          )}
        </strong>

        <small>
          ${
            fluxo.pendentesEntradaLista.length +
            fluxo.pendentesSaidaLista.length
          }
          movimentação(ões)
        </small>

      </div>

    </div>


    <div class="flow-filter-panel">

      <input
        type="search"
        id="flowSearch"
        placeholder="Buscar PIX, nome, descrição..."
      />


      <select id="flowTypeFilter">

        <option value="todos">
          Todos
        </option>

        <option value="pendente-entrada">
          Entradas a revisar
        </option>

        <option value="entrada">
          Entradas externas
        </option>

        <option value="pendente-saida">
          Saídas a revisar
        </option>

        <option value="saida">
          Saídas externas
        </option>

      </select>


      <select id="flowAccountFilter">

        <option value="">
          Todas as contas
        </option>

        ${contas
          .map(
            (conta) => `
              <option
                value="${escapar(conta)}"
              >
                ${escapar(conta)}
              </option>
            `,
          )
          .join("")}

      </select>


      <input
        type="number"
        id="flowMinValue"
        min="0"
        step="0.01"
        placeholder="Valor mín."
      />


      <input
        type="number"
        id="flowMaxValue"
        min="0"
        step="0.01"
        placeholder="Valor máx."
      />

    </div>


    <div class="flow-filter-result">

      <strong id="flowResultCount">
        0 movimentações
      </strong>

      <span>
        Duplicatas ignoradas:
        ${fluxo.duplicadasRemovidas}
      </span>

    </div>


    <div
      id="flowFilteredList"
      class="flow-audit-list"
    ></div>

  `;


  function textoDaTransacao(
    transacao,
  ) {
    return normalizarTextoFinanceiro(
      [
        transacao.descricao,
        transacao.categoria,
        transacao.conta,
        transacao.accountName,
        transacao.operationType,
        transacao.operation_type,
      ]
        .filter(Boolean)
        .join(" "),
    );
  }


  function renderizarLista() {
    const busca =
      normalizarTextoFinanceiro(
        document.querySelector(
          "#flowSearch",
        )?.value || "",
      );

    const tipo =
      document.querySelector(
        "#flowTypeFilter",
      )?.value || "todos";

    const contaSelecionada =
      document.querySelector(
        "#flowAccountFilter",
      )?.value || "";

    const minimo =
      Number(
        document.querySelector(
          "#flowMinValue",
        )?.value || 0,
      );

    const maxTexto =
      document.querySelector(
        "#flowMaxValue",
      )?.value;

    const maximo =
      maxTexto
        ? Number(maxTexto)
        : Infinity;


    const filtradas =
      todas.filter(
        (item) => {
          const transacao =
            item.transacao;

          const conta =
            transacao.conta ||
            transacao.accountName ||
            "Conta";

          if (
            tipo !== "todos" &&
            item.grupo !== tipo
          ) {
            return false;
          }

          if (
            contaSelecionada &&
            conta !==
              contaSelecionada
          ) {
            return false;
          }

          if (
            item.valor < minimo ||
            item.valor > maximo
          ) {
            return false;
          }

          if (
            busca &&
            !textoDaTransacao(
              transacao,
            ).includes(busca)
          ) {
            return false;
          }

          return true;
        },
      );


    const contador =
      document.querySelector(
        "#flowResultCount",
      );

    if (contador) {
      contador.textContent =
        `${filtradas.length} movimentação${
          filtradas.length === 1
            ? ""
            : "ões"
        }`;
    }


    const lista =
      document.querySelector(
        "#flowFilteredList",
      );

    if (!lista) {
      return;
    }


    if (!filtradas.length) {
      lista.innerHTML = `
        <div class="empty">
          Nenhuma movimentação encontrada.
        </div>
      `;

      return;
    }


    lista.innerHTML =
      filtradas
        .sort(
          (a, b) =>
            String(
              b.transacao.data,
            ).localeCompare(
              String(
                a.transacao.data,
              ),
            ),
        )
        .map(
          (item) => {
            const transacao =
              item.transacao;

            const pendente =
              item.grupo.startsWith(
                "pendente",
              );

            const entrada =
              item.grupo.includes(
                "entrada",
              );

            const chave =
              encodeURIComponent(
                obterChaveTransacao(
                  transacao,
                ),
              );

            return `

              <div
                class="flow-audit-row ${
                  pendente
                    ? "flow-row-pending"
                    : ""
                }"
              >

                <div class="flow-audit-description">

                  <strong>
                    ${escapar(
                      transacao.descricao ||
                      "Movimentação",
                    )}
                  </strong>

                  <small>
                    ${dataBR(
                      transacao.data,
                    )}

                    ·

                    ${escapar(
                      transacao.conta ||
                      transacao.accountName ||
                      "Conta",
                    )}
                  </small>

                  ${
                    entrada &&
                    !pendente
                      ? `
                        <button
                          type="button"
                          class="flow-confirm-external"
                          data-origem="${chave}"
                        >
                          Origem
                        </button>
                      `
                      : ""
                  }

                  ${
                    pendente
                      ? `
                        <span class="flow-pending-label">
                          Precisa de revisão
                        </span>
                      `
                      : `
                        <span class="flow-external-label">
                          ${
                            entrada
                              ? "Entrada externa"
                              : "Saída externa"
                          }
                        </span>
                      `
                  }

                </div>


                <div class="flow-audit-actions">

                  <strong
                    class="${
                      entrada
                        ? "income"
                        : "expense"
                    }"
                  >
                    ${
                      entrada
                        ? "+"
                        : "-"
                    }

                    ${dinheiro(
                      item.valor,
                    )}
                  </strong>

                  <button
                    type="button"
                    class="flow-change-competence"
                    data-competencia="${chave}"
                  >
                    Alterar mês
                  </button>

                  ${
                    pendente
                      ? `
                        <button
                          type="button"
                          class="flow-confirm-external"
                          data-external="${chave}"
                        >
                          É externa
                        </button>

                        <button
                          type="button"
                          class="flow-confirm-internal"
                          data-internal="${chave}"
                        >
                          É minha transferência
                        </button>
                      `
                      : `
                        <button
                          type="button"
                          class="flow-confirm-internal"
                          data-internal="${chave}"
                        >
                          Marcar como interna
                        </button>
                      `
                  }

                </div>

              </div>

            `;
          },
        )
        .join("");


    lista
      .querySelectorAll(
        "[data-internal]",
      )
      .forEach(
        (botao) => {
          botao.addEventListener(
            "click",
            () => {
              const chave =
                decodeURIComponent(
                  botao.dataset.internal,
                );

              const transacao =
                obterTransacoesFinanceirasUnicas()
                  .find(
                    (item) =>
                      obterChaveTransacao(
                        item,
                      ) === chave,
                  );

              if (transacao) {
                marcarComoInterna(
                  transacao,
                );
              }
            },
          );
        },
      );


    lista
      .querySelectorAll(
        "[data-external]",
      )
      .forEach(
        (botao) => {
          botao.addEventListener(
            "click",
            () => {
              const chave =
                decodeURIComponent(
                  botao.dataset.external,
                );

              const transacao =
                obterTransacoesFinanceirasUnicas()
                  .find(
                    (item) =>
                      obterChaveTransacao(
                        item,
                      ) === chave,
                  );

              if (transacao) {
                marcarComoExterna(
                  transacao,
                );
              }
            },
          );
        },
      );



    lista
      .querySelectorAll(
        "[data-origem]",
      )
      .forEach(
        (botao) => {
          botao.addEventListener(
            "click",
            async () => {
              const chave =
                decodeURIComponent(
                  botao.dataset.origem,
                );

              const transacao =
                obterTransacoesFinanceirasUnicas()
                  .find(
                    (item) =>
                      obterChaveTransacao(
                        item,
                      ) === chave,
                  );

              if (transacao) {
                await alterarOrigemEntrada(
                  transacao,
                );
              }
            },
          );
        },
      );


    lista
      .querySelectorAll(
        "[data-competencia]",
      )
      .forEach(
        (botao) => {
          botao.addEventListener(
            "click",
            async () => {
              const chave =
                decodeURIComponent(
                  botao.dataset.competencia,
                );

              const transacao =
                obterTransacoesFinanceirasUnicas()
                  .find(
                    (item) =>
                      obterChaveTransacao(
                        item,
                      ) === chave,
                  );

              if (transacao) {
                await alterarCompetenciaTransacao(
                  transacao,
                );
              }
            },
          );
        },
      );


  }


  [
    "#flowSearch",
    "#flowTypeFilter",
    "#flowAccountFilter",
    "#flowMinValue",
    "#flowMaxValue",
  ].forEach(
    (seletor) => {
      const elemento =
        document.querySelector(
          seletor,
        );

      if (!elemento) {
        return;
      }

      elemento.addEventListener(
        "input",
        renderizarLista,
      );

      elemento.addEventListener(
        "change",
        renderizarLista,
      );
    },
  );


  // Começa mostrando o que precisa
  // de revisão primeiro.
  const filtroTipo =
    document.querySelector(
      "#flowTypeFilter",
    );

  if (
    filtroTipo &&
    fluxo.pendentesEntradaLista.length
  ) {
    filtroTipo.value =
      "pendente-entrada";
  }


  renderizarLista();
}


function mostrarFluxoPorConta() {
  const container =
    document.querySelector(
      "#accountFlow",
    );

  if (!container) {
    return;
  }

  const contas = {};

  const conciliacao =
    obterConciliacaoTransferencias();

  state.transacoes.forEach(
    (transacao) => {
      if (
        !transacaoEhDoMesAtual(
          transacao,
        )
      ) {
        return;
      }

      const analise =
        analisarTransacao(
          transacao,
        );

      if (analise.ehCartao) {
        return;
      }

      const conta =
        transacao.conta ||
        transacao.accountName ||
        "Conta";

      if (!contas[conta]) {
        contas[conta] = {
          entradas: 0,
          saidas: 0,
          internas: 0,
        };
      }

      if (
        conciliacao.internas.has(
          transacao,
        ) ||
        ehMovimentacaoInterna(
          transacao,
        )
      ) {
        contas[conta].internas +=
          analise.valor;

        return;
      }

      if (analise.ehEntrada) {
        contas[conta].entradas +=
          analise.valor;
      }

      if (analise.ehSaida) {
        contas[conta].saidas +=
          analise.valor;
      }
    },
  );

  const lista =
    Object.entries(contas)
      .sort(
        (a, b) =>
          a[0].localeCompare(
            b[0],
            "pt-BR",
          ),
      );

  if (!lista.length) {
    container.innerHTML = `
      <div class="empty">
        Nenhuma movimentação bancária
        encontrada neste mês.
      </div>
    `;

    return;
  }

  container.innerHTML =
    lista
      .map(
        ([conta, valores]) => {
          const liquido =
            valores.entradas -
            valores.saidas;

          return `
            <div class="account-flow-item">

              <div class="account-flow-name">
                ${escapar(conta)}
              </div>

              <div class="account-flow-values">

                <div>
                  <span>Entrou</span>

                  <strong class="income">
                    ${dinheiro(
                      valores.entradas,
                    )}
                  </strong>
                </div>

                <div>
                  <span>Saiu</span>

                  <strong class="expense">
                    ${dinheiro(
                      valores.saidas,
                    )}
                  </strong>
                </div>

                <div>
                  <span>Interno</span>

                  <strong class="internal">
                    ${dinheiro(
                      valores.internas,
                    )}
                  </strong>
                </div>

                <div>
                  <span>Líquido</span>

                  <strong
                    class="${
                      liquido >= 0
                        ? "income"
                        : "expense"
                    }"
                  >
                    ${dinheiro(
                      liquido,
                    )}
                  </strong>
                </div>

              </div>

            </div>
          `;
        },
      )
      .join("");
}



// ==========================================
// HISTÓRICO E GRÁFICOS DO DASHBOARD
// ==========================================

let historicoCaixinhasDashboard = [];


function executarNoMesDashboard(
  deslocamento,
  callback,
) {
  const original =
    deslocamentoMesDashboard;

  deslocamentoMesDashboard =
    deslocamento;

  try {
    return callback();
  } finally {
    deslocamentoMesDashboard =
      original;
  }
}


function rotuloMesDashboard(ciclo) {
  return new Date(
    ciclo.anoReferencia,
    ciclo.mesReferencia,
    1,
  )
    .toLocaleDateString(
      "pt-BR",
      {
        month: "short",
        year: "2-digit",
      },
    )
    .replace(".", "");
}


function obterFluxoHistoricoDashboard(
  deslocamento,
) {
  return executarNoMesDashboard(
    deslocamento,
    () => {
      const ciclo =
        obterCicloFinanceiroAtual();

      const resumo =
        obterResumoFluxoMes();

      return {
        ciclo,
        entradas:
          Number(
            resumo.entradas || 0,
          ),

        saidas:
          Number(
            resumo.saidas || 0,
          ),

        resultado:
          Number(
            resumo.resultado || 0,
          ),
      };
    },
  );
}


function renderizarGraficoFluxoMensal() {
  const container =
    document.querySelector(
      "#monthlyFlowChart",
    );

  if (!container) {
    return;
  }

  const meses = [];

  for (
    let indice = 5;
    indice >= 0;
    indice--
  ) {
    const deslocamento =
      deslocamentoMesDashboard -
      indice;

    meses.push(
      obterFluxoHistoricoDashboard(
        deslocamento,
      ),
    );
  }

  const maior =
    Math.max(
      1,
      ...meses.flatMap(
        (mes) => [
          mes.entradas,
          mes.saidas,
        ],
      ),
    );

  container.innerHTML =
    meses
      .map((mes) => {
        const larguraEntrada =
          mes.entradas > 0
            ? Math.max(
                3,
                (
                  mes.entradas /
                  maior
                ) * 100,
              )
            : 0;

        const larguraSaida =
          mes.saidas > 0
            ? Math.max(
                3,
                (
                  mes.saidas /
                  maior
                ) * 100,
              )
            : 0;

        return `
          <div class="monthly-chart-row">

            <div class="monthly-chart-month">
              ${rotuloMesDashboard(
                mes.ciclo,
              )}
            </div>

            <div class="monthly-chart-bars">

              <div class="monthly-chart-line">
                <span>
                  Entrou
                </span>

                <div class="monthly-chart-track">
                  <div
                    class="monthly-chart-bar income-bar"
                    style="width:${larguraEntrada}%"
                  ></div>
                </div>

                <strong class="income">
                  ${dinheiro(
                    mes.entradas,
                  )}
                </strong>
              </div>

              <div class="monthly-chart-line">
                <span>
                  Saiu
                </span>

                <div class="monthly-chart-track">
                  <div
                    class="monthly-chart-bar expense-bar"
                    style="width:${larguraSaida}%"
                  ></div>
                </div>

                <strong class="expense">
                  ${dinheiro(
                    mes.saidas,
                  )}
                </strong>
              </div>

            </div>

          </div>
        `;
      })
      .join("");
}


async function carregarHistoricosCaixinhasDashboard() {
  if (
    !Array.isArray(
      state.caixinhas,
    ) ||
    !state.caixinhas.length
  ) {
    historicoCaixinhasDashboard =
      [];

    renderizarResumoCaixinhasDashboard();

    return;
  }

  const resultados =
    await Promise.all(
      state.caixinhas.map(
        async (caixinha) => {
          try {
            const dados =
              await buscarDados(
                `/api/caixinhas/${caixinha.id}/dashboard`,
              );

            const historico =
              Array.isArray(
                dados.historico,
              )
                ? dados.historico
                : [];

            return historico.map(
              (item) => ({
                ...item,

                caixinhaId:
                  caixinha.id,

                caixinhaNome:
                  caixinha.nome,
              }),
            );
          } catch (erro) {
            console.error(
              "Erro ao carregar histórico da caixinha:",
              caixinha.nome,
              erro,
            );

            return [];
          }
        },
      ),
    );

  historicoCaixinhasDashboard =
    resultados.flat();

  renderizarResumoCaixinhasDashboard();
}


function obterResumoCaixinhasNoDeslocamento(deslocamento) {
  const ciclo = executarNoMesDashboard(deslocamento, obterCicloFinanceiroAtual);

  let adicionado = 0;
  let retirado = 0;
  let rendimento = 0;

  for (const item of historicoCaixinhasDashboard) {
    const data = converterDataFinanceira(item.data);
    if (!data || data < ciclo.inicio || data > ciclo.fim) continue;

    const descricao = normalizarTextoFinanceiro(item.descricao || "");
    if (/^(?:ajuste(?: manual)? de conciliacao|saldo inicial)\b/.test(descricao)) continue;

    const tipo = String(item.tipo || "").toUpperCase();
    const valorEmCentavos = Math.round(Math.abs(Number(item.valor)) * 100);
    if (!Number.isSafeInteger(valorEmCentavos)) continue;

    if (tipo === "ENTRADA") adicionado += valorEmCentavos;
    if (tipo === "SAIDA" || tipo === "RETIRADA") retirado += valorEmCentavos;
    if (tipo === "RENDIMENTO") rendimento += valorEmCentavos;
  }

  return {
    ciclo,
    adicionado: adicionado / 100,
    retirado: retirado / 100,
    rendimento: rendimento / 100,
    variacao: (adicionado - retirado + rendimento) / 100,
  };
}


function renderizarResumoCaixinhasDashboard() {
  const resumoContainer =
    document.querySelector(
      "#caixinhasMonthSummary",
    );

  const grafico =
    document.querySelector(
      "#caixinhasMonthlyChart",
    );

  const titulo =
    document.querySelector(
      "#caixinhasMonthTitle",
    );

  if (
    !resumoContainer ||
    !grafico
  ) {
    return;
  }

  const atual =
    obterResumoCaixinhasNoDeslocamento(
      deslocamentoMesDashboard,
    );

  if (titulo) {
    titulo.textContent =
      new Date(
        atual.ciclo.anoReferencia,
        atual.ciclo.mesReferencia,
        1,
      ).toLocaleDateString(
        "pt-BR",
        {
          month: "long",
          year: "numeric",
        },
      );
  }

  resumoContainer.innerHTML = `
    <article class="mini-finance-card">
      <span>
        ➕ Adicionado
      </span>

      <strong class="income">
        ${dinheiro(
          atual.adicionado,
        )}
      </strong>
    </article>

    <article class="mini-finance-card">
      <span>
        ➖ Retirado
      </span>

      <strong class="expense">
        ${dinheiro(
          atual.retirado,
        )}
      </strong>
    </article>

    <article class="mini-finance-card">
      <span>
        📈 Rendimentos
      </span>

      <strong class="internal">
        ${dinheiro(
          atual.rendimento,
        )}
      </strong>
    </article>

    <article class="mini-finance-card">
      <span>
        Variação líquida
      </span>

      <strong
        class="${
          atual.variacao >= 0
            ? "income"
            : "expense"
        }"
      >
        ${dinheiro(
          atual.variacao,
        )}
      </strong>
    </article>
  `;

  const meses = [];

  for (
    let indice = 5;
    indice >= 0;
    indice--
  ) {
    meses.push(
      obterResumoCaixinhasNoDeslocamento(
        deslocamentoMesDashboard -
        indice,
      ),
    );
  }

  const maior =
    Math.max(
      1,
      ...meses.flatMap(
        (mes) => [
          mes.adicionado,
          mes.retirado,
          mes.rendimento,
        ],
      ),
    );

  grafico.innerHTML =
    meses
      .map((mes) => {
        const entrada =
          mes.adicionado > 0
            ? Math.max(
                3,
                (
                  mes.adicionado /
                  maior
                ) * 100,
              )
            : 0;

        const saida =
          mes.retirado > 0
            ? Math.max(
                3,
                (
                  mes.retirado /
                  maior
                ) * 100,
              )
            : 0;

        const rendimento =
          mes.rendimento > 0
            ? Math.max(
                3,
                (
                  mes.rendimento /
                  maior
                ) * 100,
              )
            : 0;

        return `
          <div class="monthly-chart-row">

            <div class="monthly-chart-month">
              ${rotuloMesDashboard(
                mes.ciclo,
              )}
            </div>

            <div class="monthly-chart-bars">

              <div class="monthly-chart-line">
                <span>
                  Adicionado
                </span>

                <div class="monthly-chart-track">
                  <div
                    class="monthly-chart-bar income-bar"
                    style="width:${entrada}%"
                  ></div>
                </div>

                <strong>
                  ${dinheiro(
                    mes.adicionado,
                  )}
                </strong>
              </div>

              <div class="monthly-chart-line">
                <span>
                  Retirado
                </span>

                <div class="monthly-chart-track">
                  <div
                    class="monthly-chart-bar expense-bar"
                    style="width:${saida}%"
                  ></div>
                </div>

                <strong>
                  ${dinheiro(
                    mes.retirado,
                  )}
                </strong>
              </div>

              <div class="monthly-chart-line">
                <span>
                  Rendeu
                </span>

                <div class="monthly-chart-track">
                  <div
                    class="monthly-chart-bar yield-bar"
                    style="width:${rendimento}%"
                  ></div>
                </div>

                <strong>
                  ${dinheiro(
                    mes.rendimento,
                  )}
                </strong>
              </div>

            </div>

          </div>
        `;
      })
      .join("");
}


function mostrarRecentesDashboardSelecionado() {
  const container =
    document.querySelector(
      "#recentTransactions",
    );

  if (!container) {
    return;
  }

  const transacoes =
    (state.transacoes || [])
      .filter(
        (transacao) =>
          transacaoEhDoMesAtual(
            transacao,
          ),
      )
      .sort(
        (a, b) =>
          String(
            b.data || "",
          ).localeCompare(
            String(
              a.data || "",
            ),
          ),
      )
      .slice(0, 8);

  if (!transacoes.length) {
    container.innerHTML = `
      <div class="empty">
        Nenhuma movimentação neste mês.
      </div>
    `;

    return;
  }

  container.innerHTML =
    transacoes
      .map((transacao) => {
        const analise =
          analisarTransacao(
            transacao,
          );

        return `
          <div class="transaction">

            <div>

              <div class="desc">
                ${
                  analise.ehCartao
                    ? "💳 "
                    : "🏦 "
                }
                ${escapar(
                  transacao.descricao ||
                  "Movimentação",
                )}
              </div>

              <div class="meta">
                ${dataBR(
                  transacao.data,
                )}
                ·
                ${escapar(
                  transacao.conta ||
                  "Conta",
                )}
              </div>

            </div>

            <div
              class="amount ${
                analise.ehEntrada
                  ? "income"
                  : "expense"
              }"
            >
              ${
                analise.ehEntrada
                  ? "+"
                  : "-"
              }
              ${dinheiro(
                analise.valor,
              )}
            </div>

          </div>
        `;
      })
      .join("");
}


// ==========================================
// DASHBOARD
// ==========================================

function atualizarPeriodoFinanceiroDashboard() {
  const ciclo =
    obterCicloFinanceiroAtual();

  const nomesMeses = [
    "Janeiro",
    "Fevereiro",
    "Março",
    "Abril",
    "Maio",
    "Junho",
    "Julho",
    "Agosto",
    "Setembro",
    "Outubro",
    "Novembro",
    "Dezembro",
  ];

  const nomeMes =
    nomesMeses[
      ciclo.mesReferencia
    ];

  const inicio =
    ciclo.inicio.toLocaleDateString(
      "pt-BR",
    );

  const fim =
    ciclo.fim.toLocaleDateString(
      "pt-BR",
    );

  const periodo =
    document.querySelector(
      "#dashboardFinancialPeriod",
    );

  if (periodo) {
    periodo.innerHTML = `
      <div class="dashboard-month-navigation">

        <button
          type="button"
          id="dashboardPrevMonth"
          class="dashboard-month-button"
          title="Mês anterior"
        >
          ‹
        </button>

        <button
          type="button"
          id="dashboardCurrentMonth"
          class="dashboard-month-current"
          title="Voltar ao mês atual"
        >
          ${nomeMes}/${ciclo.anoReferencia}
        </button>

        <button
          type="button"
          id="dashboardNextMonth"
          class="dashboard-month-button"
          title="Próximo mês"
        >
          ›
        </button>

        <span>
          Ciclo financeiro:
          ${inicio}
          até
          ${fim}
        </span>

      </div>
    `;

    document
      .querySelector(
        "#dashboardPrevMonth",
      )
      ?.addEventListener(
        "click",
        () =>
          alterarMesDashboard(-1),
      );

    document
      .querySelector(
        "#dashboardNextMonth",
      )
      ?.addEventListener(
        "click",
        () =>
          alterarMesDashboard(1),
      );

    document
      .querySelector(
        "#dashboardCurrentMonth",
      )
      ?.addEventListener(
        "click",
        voltarMesAtualDashboard,
      );
  }

  const compromissoMes =
    document.querySelector(
      "#dashboardCommitmentMonth",
    );

  if (compromissoMes) {
    compromissoMes.textContent =
      `${nomeMes}/${ciclo.anoReferencia}`;
  }
}

function atualizarDashboard() {
  atualizarPeriodoFinanceiroDashboard();

  const saldoContas =
    state.contas.reduce(
      (total, conta) =>
        total +
        Number(conta.saldo || 0),
      0,
    );

  const fluxo =
    obterResumoFluxoMes();

  const cicloDashboard =
    obterCicloFinanceiroAtual();

  const resumoFixas =
    obterResumoContasFixasPorCiclo(
      cicloDashboard,
    );

  const elementoFixedTotal =
    document.querySelector(
      "#fixedTotal",
    );

  const elementoFixedCount =
    document.querySelector(
      "#fixedCount",
    );

  const elementoFixedPaid =
    document.querySelector(
      "#fixedPaid",
    );

  const elementoFixedPending =
    document.querySelector(
      "#fixedPending",
    );

  if (elementoFixedTotal) {
    elementoFixedTotal.textContent =
      dinheiro(
        resumoFixas.total,
      );
  }

  if (elementoFixedCount) {
    elementoFixedCount.textContent =
      `${resumoFixas.quantidade} cadastrada${
        resumoFixas.quantidade === 1 ? "" : "s"
      }`;
  }

  if (elementoFixedPaid) {
    elementoFixedPaid.textContent =
      dinheiro(
        resumoFixas.pago,
      );
  }

  if (elementoFixedPending) {
    elementoFixedPending.textContent =
      dinheiro(
        resumoFixas.pendente,
      );
  }

  const elementoSaldo =
    document.querySelector(
      "#totalBalance",
    );

  const elementoEntradas =
    document.querySelector(
      "#totalIncome",
    );

  const elementoSaidas =
    document.querySelector(
      "#totalExpense",
    );

  const elementoInternas =
    document.querySelector(
      "#internalMovementTotal",
    );

  const elementoResultadoReal =
    document.querySelector(
      "#realNetTotal",
    );

  const elementoTransferencias =
    document.querySelector(
      "#internalMovementCount",
    );

  if (elementoSaldo) {
    elementoSaldo.textContent =
      dinheiro(saldoContas);
  }

  if (elementoEntradas) {
    elementoEntradas.textContent =
      dinheiro(
        fluxo.entradas,
      );
  }

  const elementoRendimentos =
    document.querySelector(
      "#totalRendimentos",
    );

  if (elementoRendimentos) {
    elementoRendimentos.textContent =
      dinheiro(
        fluxo.rendimentos || 0,
      );

    const detalhe =
      document.querySelector(
        "#totalRendimentosDetalhe",
      );

    if (detalhe) {
      const n = (fluxo.rendimentosLista || []).length;
      detalhe.textContent = n
        ? `${n} rendimento${n === 1 ? "" : "s"} no mês · não entra na renda`
        : "Nenhum rendimento neste mês";
    }
  }

  if (elementoSaidas) {
    elementoSaidas.textContent =
      dinheiro(
        fluxo.saidas,
      );
  }

  if (elementoInternas) {
    elementoInternas.textContent =
      dinheiro(
        fluxo.internas,
      );
  }

  if (elementoTransferencias) {
    elementoTransferencias.textContent =
      `${fluxo.quantidadeTransferencias} transferência${
        fluxo.quantidadeTransferencias === 1
          ? ""
          : "s"
      } conciliada${
        fluxo.quantidadeTransferencias === 1
          ? ""
          : "s"
      } automaticamente`;
  }

  if (elementoResultadoReal) {
    elementoResultadoReal.textContent =
      dinheiro(
        fluxo.resultado,
      );

    elementoResultadoReal.classList.toggle(
      "income",
      fluxo.resultado >= 0,
    );

    elementoResultadoReal.classList.toggle(
      "expense",
      fluxo.resultado < 0,
    );
  }

  atualizarCompromissosMes();

  mostrarFluxoPorConta();

  mostrarDetalhesFluxo();

  mostrarRecentesDashboardSelecionado();

  mostrarCategorias();
}

// ==========================================
// TOTAL DAS CAIXINHAS NO DASHBOARD
// ==========================================

function atualizarTotalCaixinhas() {
  const elemento = document.querySelector("#totalCaixinhas");

  if (!elemento) {
    return;
  }

  const total = state.caixinhas.reduce(
    (soma, caixinha) => soma + Number(caixinha.saldo || 0),
    0,
  );

  elemento.textContent = dinheiro(total);
}

// ==========================================
// CLIQUE NO TOTAL DAS CAIXINHAS
// ==========================================

function configurarCardTotalCaixinhas() {
  const card = document.querySelector("#totalCaixinhasCard");

  if (!card) {
    return;
  }

  card.addEventListener("click", () => {
    navegar("caixinhas");
  });
}

function mostrarCategorias() {
  const container =
    document.querySelector(
      "#categoryChart",
    );

  if (!container) {
    return;
  }

  const fluxo =
    obterResumoFluxoMes();

  const categorias = {};

  (fluxo.saidasLista || [])
    .forEach((item) => {
      const categoria =
        item.transacao?.categoria ||
        "Sem categoria";

      categorias[categoria] =
        (categorias[categoria] || 0) +
        Number(item.valor || 0);
    });

  const lista =
    Object.entries(categorias)
      .sort(
        (a, b) =>
          b[1] - a[1],
      )
      .slice(0, 7);

  if (!lista.length) {
    container.innerHTML = `
      <div class="empty">
        Nenhuma saída externa encontrada neste mês.
      </div>
    `;

    return;
  }

  const maior =
    lista[0][1] || 1;

  container.innerHTML =
    lista
      .map(
        ([categoria, valor], indice) => {
          const porcentagem =
            Math.max(
              5,
              (
                valor /
                maior
              ) * 100,
            );

          const classeCor =
            `grafico-cor-${(indice % 7) + 1}`;

          return `
            <div class="bar-row">

              <div class="bar-label">

                <span>
                  ${escapar(
                    categoria,
                  )}
                </span>

                <strong>
                  ${dinheiro(valor)}
                </strong>

              </div>

              <div class="bar-track">

                <div
                  class="bar ${classeCor}"
                  style="width:${porcentagem}%"
                ></div>

              </div>

            </div>
          `;
        },
      )
      .join("");
}


// ==========================================
// TABELA DE TRANSAÇÕES
// ==========================================

function mostrarTabela() {
  const container = document.querySelector("#transactionTable");

  if (!container) {
    return;
  }

  const transacoes = [...state.transacoes].sort((a, b) =>
    String(b.data).localeCompare(String(a.data)),
  );

  if (!transacoes.length) {
    container.innerHTML = `
      <div class="empty">
        Nenhuma transação encontrada.
      </div>
    `;

    return;
  }

  container.innerHTML = `
    <table>

      <thead>

        <tr>
          <th>Data</th>
          <th>Descrição</th>
          <th>Categoria</th>
          <th>Conta</th>
          <th>Tipo</th>
          <th>Valor</th>
        </tr>

      </thead>

      <tbody>

        ${transacoes
          .map((transacao) => {
            const analise = analisarTransacao(transacao);

            return `
                <tr>

                  <td>
                    ${dataBR(transacao.data)}
                  </td>

                  <td>
                    ${escapar(transacao.descricao)}
                  </td>

                  <td>
                    ${escapar(transacao.categoria)}
                  </td>

                  <td>
                    ${escapar(transacao.conta)}
                  </td>

                  <td>
                    ${analise.ehCartao ? "💳 " : "🏦 "}

                    ${analise.tipoVisual}
                  </td>

                  <td
                    class="${analise.classe}"
                  >
                    ${analise.sinal}
                    ${dinheiro(analise.valor)}
                  </td>

                </tr>
              `;
          })
          .join("")}

      </tbody>

    </table>
  `;
}

// ==========================================
// CONTAS FIXAS
// ==========================================

function obterMesAtual() {
  const agora = new Date();

  return (
    agora.getFullYear() + "-" + String(agora.getMonth() + 1).padStart(2, "0")
  );
}

function contaFoiPaga(conta) {
  const mesAtual = obterMesAtual();

  return Array.isArray(conta.pagamentos) && conta.pagamentos.includes(mesAtual);
}

// ==========================================
// MARCAR / DESMARCAR CONTA COMO PAGA
// ==========================================

async function marcarContaComoPaga(id) {
  try {
    const contas = pegarContasFixas();

    const conta = contas.find((item) => String(item.id) === String(id));

    if (!conta) {
      return;
    }

    const pagamentosAtuais = Array.isArray(conta.pagamentos)
      ? [...conta.pagamentos]
      : [];

    const mesAtual =
      `${mesContasFixas.getFullYear()}-${String(
        mesContasFixas.getMonth() + 1,
      ).padStart(2, "0")}`;

    const indice =
      pagamentosAtuais.indexOf(
        mesAtual,
      );

    if (indice >= 0) {
      // Desmarcar como paga
      pagamentosAtuais.splice(indice, 1);
    } else {
      // Marcar como paga
      pagamentosAtuais.push(mesAtual);
    }

    await buscarDados(`/api/contas-fixas/${id}`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        name: conta.name,
        amount: conta.amount,
        day: conta.day,
        category: conta.category,
        tipo: conta.tipo,
        totalParcelas: conta.totalParcelas,
        parcelaAtual: conta.parcelaAtual,
        anoInicioParcela: conta.anoInicioParcela,
        mesInicioParcela: conta.mesInicioParcela,
        pagamentos: pagamentosAtuais,
        finalizada: conta.finalizada,
      }),
    });

    await carregarContasFixas();
  } catch (erro) {
    console.error("Erro ao atualizar pagamento da conta fixa:", erro);

    alert(
      "Não foi possível atualizar o pagamento da conta fixa:\n\n" +
        erro.message,
    );
  }
}

// ==========================================
// MÊS SELECIONADO NAS CONTAS FIXAS
// ==========================================

const referenciaAutomaticaContasFixas =
  obterMesAutomaticoContasFixas();

let mesContasFixas =
  referenciaAutomaticaContasFixas.data;

// ==========================================
// FORMATAR MÊS
// ==========================================

function formatarMesContasFixas(data) {
  return data.toLocaleDateString("pt-BR", {
    month: "long",
    year: "numeric",
  });
}

// ==========================================
// ATUALIZAR TÍTULO DO MÊS
// ==========================================

function atualizarAlertaContasFixas() {
  const alerta =
    document.querySelector(
      "#fixedPendingAlert",
    );

  if (!alerta) {
    return;
  }

  const hoje =
    new Date();

  // O alerta só aparece após o dia 10.
  if (hoje.getDate() < 11) {
    alerta.style.display =
      "none";

    return;
  }

  const anoAtual =
    hoje.getFullYear();

  const mesAtual =
    hoje.getMonth();

  const resumo =
    obterResumoContasFixasPorMes(
      anoAtual,
      mesAtual,
    );

  if (resumo.pendente <= 0) {
    alerta.style.display =
      "none";

    return;
  }

  const nomeMes =
    new Date(
      anoAtual,
      mesAtual,
      1,
    ).toLocaleDateString(
      "pt-BR",
      {
        month: "long",
        year: "numeric",
      },
    );

  alerta.style.display =
    "block";

  alerta.innerHTML = `
    <strong>
      ⚠️ Atenção:
      ainda existem contas de
      ${nomeMes}
      pendentes.
    </strong>

    <div>
      ${resumo.pendentes.length}
      compromisso${
        resumo.pendentes.length === 1
          ? ""
          : "s"
      }
      ·
      ${dinheiro(
        resumo.pendente,
      )}
      pendente${
        resumo.pendentes.length === 1
          ? ""
          : "s"
      }.
    </div>
  `;
}


function atualizarMesContasFixas() {
  const titulo = document.querySelector("#fixedMonthTitle");

  const subtitulo = document.querySelector("#fixedMonthSubtitle");

  if (titulo) {
    const texto = formatarMesContasFixas(mesContasFixas);

    titulo.textContent = texto.charAt(0).toUpperCase() + texto.slice(1);
  }

  if (subtitulo) {
    subtitulo.textContent =
      "Contas e parcelas deste mês";
  }

  atualizarAlertaContasFixas();
}

// ==========================================
// MÊS ANTERIOR
// ==========================================

function mesContasFixasAnterior() {
  mesContasFixas = new Date(
    mesContasFixas.getFullYear(),
    mesContasFixas.getMonth() - 1,
    1,
  );

  atualizarMesContasFixas();

  mostrarContasFixas();
}

// ==========================================
// PRÓXIMO MÊS
// ==========================================

function mesContasFixasProximo() {
  mesContasFixas = new Date(
    mesContasFixas.getFullYear(),
    mesContasFixas.getMonth() + 1,
    1,
  );

  atualizarMesContasFixas();

  mostrarContasFixas();
}

// ==========================================
// CONFIGURAR BOTÕES DOS MESES
// ==========================================

function configurarNavegacaoContasFixas() {
  const anterior = document.querySelector("#fixedPreviousMonth");

  const proximo = document.querySelector("#fixedNextMonth");

  if (anterior) {
    anterior.addEventListener("click", mesContasFixasAnterior);
  }

  if (proximo) {
    proximo.addEventListener("click", mesContasFixasProximo);
  }

  atualizarMesContasFixas();
}

// ==========================================
// MOSTRAR CONTAS FIXAS
// ==========================================

function mostrarContasFixas() {
  const contas = pegarContasFixas();

  // ==========================================
  // MÊS SELECIONADO
  // ==========================================

  const anoSelecionado = mesContasFixas.getFullYear();

  const mesSelecionado = mesContasFixas.getMonth();

  // ==========================================
  // CALCULAR INFORMAÇÕES DE CADA CONTA
  // ==========================================

  const contasDoMes = contas.filter((conta) => {
    // --------------------------------------
    // CONTAS FIXAS MENSAIS
    // --------------------------------------

    const ehParcelada =
      conta.tipo === "parcelada" || Number(conta.totalParcelas || 0) > 0;

    if (!ehParcelada) {
      const anoInicio =
        Number(
          conta.anoInicioParcela || 0
        );

      const mesInicio =
        Number(
          conta.mesInicioParcela
        );

      // Contas antigas, sem mês inicial,
      // continuam aparecendo normalmente.
      if (
        !anoInicio ||
        !Number.isFinite(mesInicio)
      ) {
        return true;
      }

      const mesDaTela =
        anoSelecionado * 12 +
        mesSelecionado;

      const mesDeInicio =
        anoInicio * 12 +
        mesInicio;

      return (
        mesDaTela >= mesDeInicio
      );
    }

    // --------------------------------------
    // PARCELADAS
    // --------------------------------------

    if (conta.finalizada === true) {
      return false;
    }

    return true;
  });

  // ==========================================
  // TOTAL DO MÊS
  // ==========================================

  let total = 0;

  let totalPago = 0;

  let quantidade = 0;

  contasDoMes.forEach((conta) => {
    const ehParcelada =
      conta.tipo === "parcelada" || Number(conta.totalParcelas || 0) > 0;

    let deveAparecer = true;

    let parcelaDoMes = null;

    // ----------------------------------------
    // PARCELADA
    // ----------------------------------------

    if (ehParcelada) {
      const totalParcelas = Number(conta.totalParcelas || 0);

      const parcelaInicial = Number(conta.parcelaAtual || 1);

      const anoInicial = Number(conta.anoInicioParcela || anoSelecionado);

      const mesInicial = Number(conta.mesInicioParcela ?? mesSelecionado);

      const diferencaMeses =
        (anoSelecionado - anoInicial) * 12 + (mesSelecionado - mesInicial);

      parcelaDoMes = parcelaInicial + diferencaMeses;

      if (parcelaDoMes < parcelaInicial || parcelaDoMes > totalParcelas) {
        deveAparecer = false;
      }
    }

    if (!deveAparecer) {
      return;
    }

    const valor = Number(conta.amount || 0);

    total += valor;

    quantidade += 1;

    // ----------------------------------------
    // VERIFICAR PAGAMENTO DO MÊS
    // ----------------------------------------

    const chaveMes = `${anoSelecionado}-${String(mesSelecionado + 1).padStart(
      2,
      "0",
    )}`;

    const paga =
      Array.isArray(conta.pagamentos) && conta.pagamentos.includes(chaveMes);

    if (paga) {
      totalPago += valor;
    }
  });

  const totalPendente = total - totalPago;

  // O resumo do Dashboard é calculado pelo ciclo financeiro
  // (dia 11 ao dia 10) e não deve ser sobrescrito pelo mês
  // selecionado nesta tela de Contas Fixas.

  // ==========================================
  // LISTA
  // ==========================================

  const lista = document.querySelector("#fixedList");

  if (!lista) {
    return;
  }

  if (
    contasDoMes.filter((conta) => {
      const ehParcelada =
        conta.tipo === "parcelada" || Number(conta.totalParcelas || 0) > 0;

      if (ehParcelada && conta.finalizada === true) {
        return false;
      }

      if (!ehParcelada) {
        return true;
      }

      const totalParcelas = Number(conta.totalParcelas || 0);

      const parcelaInicial = Number(conta.parcelaAtual || 1);

      const anoInicial = Number(conta.anoInicioParcela || anoSelecionado);

      const mesInicial = Number(conta.mesInicioParcela ?? mesSelecionado);

      const diferencaMeses =
        (anoSelecionado - anoInicial) * 12 + (mesSelecionado - mesInicial);

      const parcelaDoMes = parcelaInicial + diferencaMeses;

      return parcelaDoMes >= parcelaInicial && parcelaDoMes <= totalParcelas;
    }).length === 0
  ) {
    lista.innerHTML = `
      <div class="empty">
        Nenhuma conta para este mês.
      </div>
    `;

    return;
  }

  // ==========================================
  // MONTAR LISTA
  // ==========================================

  lista.innerHTML = contasDoMes
    .map((conta) => {
      const ehParcelada =
        conta.tipo === "parcelada" || Number(conta.totalParcelas || 0) > 0;

      let parcelaDoMes = null;

      if (ehParcelada) {
        const totalParcelas = Number(conta.totalParcelas || 0);

        const parcelaInicial = Number(conta.parcelaAtual || 1);

        const anoInicial = Number(conta.anoInicioParcela || anoSelecionado);

        const mesInicial = Number(conta.mesInicioParcela ?? mesSelecionado);

        const diferencaMeses =
          (anoSelecionado - anoInicial) * 12 + (mesSelecionado - mesInicial);

        parcelaDoMes = parcelaInicial + diferencaMeses;

        if (parcelaDoMes < parcelaInicial || parcelaDoMes > totalParcelas) {
          return "";
        }
      }

      const chaveMes = `${anoSelecionado}-${String(mesSelecionado + 1).padStart(
        2,
        "0",
      )}`;

      const paga =
        Array.isArray(conta.pagamentos) && conta.pagamentos.includes(chaveMes);

      let textoParcela = "Conta mensal";

      if (ehParcelada) {
        textoParcela = `Parcela ${parcelaDoMes}/${conta.totalParcelas}`;
      }

      return `
            <div class="fixed-item">

              <div>

                <strong>
                  ${escapar(conta.name)}
                </strong>

                <small>
                  Dia ${conta.day}
                  ·
                  ${escapar(conta.category)}
                </small>

                <small>
                  ${textoParcela}
                </small>

                <small>
                  ${paga ? "🟢 Paga" : "🔴 Pendente"}
                </small>

              </div>

              <div>

                <strong>
                  ${dinheiro(conta.amount)}
                </strong>

                <button
                  type="button"
                  class="primary"
                  data-pagar-fixa="${conta.id}"
                >
                  ${paga ? "↩ Desmarcar paga" : "✓ Marcar como paga"}
                </button>

                <button
                  type="button"
                  class="delete-btn"
                  data-delete-fixed="${conta.id}"
                >
                  Excluir
                </button>

              </div>

            </div>
          `;
    })
    .filter((html) => html)
    .join("");

  // ==========================================
  // BOTÃO PAGAR
  // ==========================================

  lista.querySelectorAll("[data-pagar-fixa]").forEach((botao) => {
    botao.addEventListener("click", () => {
      marcarContaComoPaga(botao.dataset.pagarFixa);
    });
  });

  // ==========================================
  // BOTÃO EXCLUIR
  // ==========================================

  lista.querySelectorAll("[data-delete-fixed]").forEach((botao) => {
    botao.addEventListener("click", async () => {
      const id = botao.dataset.deleteFixed;

      const confirmou = confirm("Deseja realmente excluir esta conta fixa?");

      if (!confirmou) {
        return;
      }

      try {
        botao.disabled = true;
        botao.textContent = "Excluindo...";

        await buscarDados(`/api/contas-fixas/${id}`, {
          method: "DELETE",
        });

        await carregarContasFixas();

        alert("Conta fixa excluída com sucesso!");
      } catch (erro) {
        console.error("Erro ao excluir conta fixa:", erro);

        alert("Não foi possível excluir a conta fixa:\n\n" + erro.message);

        botao.disabled = false;
        botao.textContent = "Excluir";
      }
    });
  });
}

// ==========================================
// CAIXINHAS
// ==========================================

async function carregarCaixinhas() {
  try {
    const dados = await buscarDados("/api/caixinhas");

    state.caixinhas = dados.caixinhas || [];

    mostrarCaixinhas();

    atualizarTotalCaixinhas();

    // Recalcula o saldo dos compromissos
    // usando a caixinha Salários já carregada.
    atualizarCompromissosMes();

    // Não bloquear a abertura do app esperando
    // o histórico completo de todas as caixinhas.
    // O resumo pesado é carregado em segundo plano.
    setTimeout(() => {
      carregarHistoricosCaixinhasDashboard().catch((erro) => {
        console.error(
          "Erro ao carregar históricos das caixinhas em segundo plano:",
          erro,
        );
      });
    }, 0);

  } catch (erro) {
    console.error("Erro ao carregar caixinhas:", erro);
  }
}

// ==========================================
// MOSTRAR CAIXINHAS
// ==========================================

function mostrarCaixinhas() {
  const lista = document.querySelector("#caixinhasList");

  if (!lista) {
    return;
  }

  if (!state.caixinhas.length) {
    lista.innerHTML = `
      <div class="empty">
        Nenhuma caixinha cadastrada.
      </div>
    `;

    return;
  }

  lista.innerHTML = state.caixinhas
    .map((caixinha) => {
      const meta = Number(caixinha.meta || 0);
      const saldo = Number(caixinha.saldo || 0);

      const progresso = meta > 0 ? Math.min((saldo / meta) * 100, 100) : 0;

      return `
        <div class="fixed-item">

          <div>
            <strong>
              ${escapar(caixinha.nome)}
            </strong>

            <small>
              ${escapar(caixinha.descricao || "")}
            </small>
          </div>

          <div>
            <strong>
              ${dinheiro(saldo)}
            </strong>

            <small>
              Meta:
              ${dinheiro(meta)}
            </small>
          </div>

        </div>

        <div
          style="
            margin-bottom:16px;
          "
        >

          <div class="bar-track">

            <div
              class="bar"
              style="
                width:${progresso}%
              "
            ></div>

          </div>

          <small>
            ${progresso.toFixed(1)}%
            da meta
          </small>

        </div>

        <div class="caixinha-acoes">
        
        <button
  type="button"
  class="primary"
  data-dashboard-caixinha="${caixinha.id}"
>
  📊 Dashboard
</button>

          <button
            type="button"
            class="primary"
            data-adicionar-caixinha="${caixinha.id}"
          >
            ➕ Adicionar
          </button>

          <button
            type="button"
            class="primary"
            data-retirar-caixinha="${caixinha.id}"
          >
            ➖ Retirar
          </button>

         <button
  type="button"
  class="caixinha-btn caixinha-btn-rendimento"
  data-rendimento-caixinha="${caixinha.id}"
>
  Rendimento
</button>

<button
  type="button"
  class="caixinha-btn caixinha-btn-editar"
  data-editar-caixinha="${caixinha.id}"
>
  Editar
</button>

<button
  type="button"
  class="caixinha-btn caixinha-btn-excluir"
  data-excluir-caixinha="${caixinha.id}"
>
  Excluir
</button>

        </div>
      `;
    })
    .join("");

  // ------------------------------------------
  // BOTÃO DASHBOARD
  // ------------------------------------------

  lista.querySelectorAll("[data-dashboard-caixinha]").forEach((botao) => {
    botao.addEventListener("click", () => {
      abrirDashboardCaixinha(botao.dataset.dashboardCaixinha);
    });
  });

  // ------------------------------------------
  // BOTÃO ADICIONAR
  // ------------------------------------------

  lista.querySelectorAll("[data-adicionar-caixinha]").forEach((botao) => {
    botao.addEventListener("click", () => {
      adicionarDinheiroCaixinha(botao.dataset.adicionarCaixinha);
    });
  });

  // ------------------------------------------
  // BOTÃO RETIRAR
  // ------------------------------------------

  lista.querySelectorAll("[data-retirar-caixinha]").forEach((botao) => {
    botao.addEventListener("click", () => {
      retirarDinheiroCaixinha(botao.dataset.retirarCaixinha);
    });
  });

  // ------------------------------------------
  // BOTÃO RENDIMENTO
  // ------------------------------------------

  lista.querySelectorAll("[data-rendimento-caixinha]").forEach((botao) => {
    botao.addEventListener("click", () => {
      adicionarRendimento(botao.dataset.rendimentoCaixinha);
    });
  });

  // ------------------------------------------
  // BOTÃO EDITAR
  // ------------------------------------------

  lista.querySelectorAll("[data-editar-caixinha]").forEach((botao) => {
    botao.addEventListener("click", () => {
      editarCaixinha(botao.dataset.editarCaixinha);
    });
  });

  // ------------------------------------------
  // BOTÃO EXCLUIR
  // ------------------------------------------

  lista.querySelectorAll("[data-excluir-caixinha]").forEach((botao) => {
    botao.addEventListener("click", () => {
      excluirCaixinha(botao.dataset.excluirCaixinha);
    });
  });
}
// ==========================================
// DASHBOARD DA CAIXINHA
// ==========================================

async function abrirDashboardCaixinha(id) {
  try {
    const dados = await buscarDados(`/api/caixinhas/${id}/dashboard`);

    if (!dados || !dados.sucesso) {
      throw new Error(dados?.erro || "Não foi possível carregar o dashboard.");
    }

    const caixinha = dados.caixinha;
    const resumo = dados.resumo;
    const historico = dados.historico || [];

    // ------------------------------------------
    // REMOVER DASHBOARD ANTERIOR
    // ------------------------------------------

    const dashboardAnterior = document.querySelector("#modalDashboardCaixinha");

    if (dashboardAnterior) {
      dashboardAnterior.remove();
    }

    // ------------------------------------------
    // FORMATAR HISTÓRICO
    // ------------------------------------------

    const historicoOrdenado = [...historico].sort(
      (a, b) => new Date(a.data) - new Date(b.data),
    );

    // ------------------------------------------
    // CALCULAR EVOLUÇÃO DO SALDO
    // ------------------------------------------

    let saldoGrafico = 0;

    const pontosGrafico = historicoOrdenado.map((item) => {
      const valor = Number(item.valor || 0);

      if (item.tipo === "ENTRADA" || item.tipo === "RENDIMENTO") {
        saldoGrafico += valor;
      }

      if (item.tipo === "SAIDA") {
        saldoGrafico -= valor;
      }

      return {
        data: item.data,
        saldo: saldoGrafico,
      };
    });

    // ------------------------------------------
    // GERAR GRÁFICO
    // ------------------------------------------

    let graficoHTML = `
      <div
        style="
          height:240px;
          display:flex;
          align-items:center;
          justify-content:center;
          color:#64748b;
          background:#f8fafc;
          border-radius:16px;
        "
      >
        Ainda não existem movimentações
        suficientes para mostrar o gráfico.
      </div>
    `;

    if (pontosGrafico.length > 0) {
      const largura = 700;
      const altura = 220;
      const margem = 35;

      const valores = pontosGrafico.map((ponto) => ponto.saldo);

      const maiorValor = Math.max(...valores, 1);

      const menorValor = Math.min(...valores, 0);

      const diferenca = maiorValor - menorValor || 1;

      const pontos = pontosGrafico
        .map((ponto, indice) => {
          const x =
            margem +
            (indice / Math.max(pontosGrafico.length - 1, 1)) *
              (largura - margem * 2);

          const y =
            altura -
            margem -
            ((ponto.saldo - menorValor) / diferenca) * (altura - margem * 2);

          return `${x},${y}`;
        })
        .join(" ");

      graficoHTML = `
        <div
          style="
            width:100%;
            overflow:hidden;
            background:#f8fafc;
            border-radius:16px;
            padding:10px;
          "
        >
          <svg
            viewBox="0 0 ${largura} ${altura}"
            width="100%"
            height="220"
            preserveAspectRatio="none"
          >

            <line
              x1="${margem}"
              y1="${altura - margem}"
              x2="${largura - margem}"
              y2="${altura - margem}"
              stroke="#cbd5e1"
              stroke-width="1"
            />

            <polyline
              points="${pontos}"
              fill="none"
              stroke="#4054c6"
              stroke-width="4"
              stroke-linecap="round"
              stroke-linejoin="round"
            />

            ${pontosGrafico
              .map((ponto, indice) => {
                const x =
                  margem +
                  (indice / Math.max(pontosGrafico.length - 1, 1)) *
                    (largura - margem * 2);

                const y =
                  altura -
                  margem -
                  ((ponto.saldo - menorValor) / diferenca) *
                    (altura - margem * 2);

                return `
                    <circle
                      cx="${x}"
                      cy="${y}"
                      r="4"
                      fill="#4054c6"
                    />
                  `;
              })
              .join("")}

          </svg>
        </div>
      `;
    }

    // ------------------------------------------
    // HISTÓRICO
    // ------------------------------------------

    const historicoHTML = historico.length
      ? historico
          .map((item) => {
            const tipo = item.tipo || "";

            let icone = "↔️";
            let classe = "#64748b";
            let sinal = "";

            if (tipo === "ENTRADA") {
              icone = "🟢";
              classe = "#16a34a";
              sinal = "+";
            }

            if (tipo === "SAIDA") {
              icone = "🔴";
              classe = "#dc2626";
              sinal = "-";
            }

            if (tipo === "RENDIMENTO") {
              icone = "📈";
              classe = "#2563eb";
              sinal = "+";
            }

            const origem =
              item.tipo === "RENDIMENTO"
                ? "Rendimento manual"
                : item.origem === "AUTOMATICO"
                  ? "Automático • Pierre"
                  : item.descricao?.toLowerCase().includes("saldo inicial")
                    ? "Saldo inicial"
                    : "Movimentação manual";

            const editavel = item.origem !== "AUTOMATICO";

            const acoesHTML = editavel
              ? `
                  <div
                    style="
                      display:flex;
                      gap:6px;
                      margin-top:6px;
                      justify-content:flex-end;
                    "
                  >
                    <button
                      type="button"
                      data-editar-lancamento="${item.id}"
                      data-tipo-lancamento="${item.tipo}"
                      style="
                        border:0;
                        background:#eef2ff;
                        color:#4054c6;
                        border-radius:8px;
                        padding:5px 8px;
                        cursor:pointer;
                        font-size:12px;
                      "
                    >
                      ✏️ Editar
                    </button>

                    <button
                      type="button"
                      data-excluir-lancamento="${item.id}"
                      data-tipo-lancamento="${item.tipo}"
                      style="
                        border:0;
                        background:#fee2e2;
                        color:#dc2626;
                        border-radius:8px;
                        padding:5px 8px;
                        cursor:pointer;
                        font-size:12px;
                      "
                    >
                      🗑️ Excluir
                    </button>
                  </div>
                `
              : "";

            return `
                <div
                  style="
                    display:flex;
                    align-items:center;
                    justify-content:space-between;
                    gap:16px;
                    padding:14px 0;
                    border-bottom:1px solid #e2e8f0;
                  "
                >

                  <div
                    style="
                      display:flex;
                      align-items:center;
                      gap:12px;
                      min-width:0;
                    "
                  >

                    <span
                      style="
                        font-size:20px;
                      "
                    >
                      ${icone}
                    </span>

                    <div
                      style="
                        min-width:0;
                      "
                    >

                      <strong>
                        ${escapar(item.descricao || "Movimentação")}
                      </strong>

                      <small
                        style="
                          display:block;
                          color:#64748b;
                          margin-top:3px;
                        "
                      >
                        ${origem}
                        ·
                        ${dataBR(item.data)}
                      </small>

                    </div>

                  </div>

                  <div
                    style="
                      display:flex;
                      flex-direction:column;
                      align-items:flex-end;
                      flex-shrink:0;
                    "
                  >
                    <strong
                      style="
                        color:${classe};
                        white-space:nowrap;
                      "
                    >
                      ${sinal}
                      ${dinheiro(Math.abs(Number(item.valor || 0)))}
                    </strong>

                    ${acoesHTML}
                  </div>

                </div>
              `;
          })
          .join("")
      : `
          <div class="empty">
            Nenhuma movimentação encontrada.
          </div>
        `;

    // ------------------------------------------
    // CRIAR MODAL
    // ------------------------------------------

    const modal = document.createElement("div");

    modal.id = "modalDashboardCaixinha";

    modal.style.cssText = `
      position:fixed;
      inset:0;
      background:rgba(15,23,42,.65);
      z-index:9999;
      display:flex;
      align-items:center;
      justify-content:center;
      padding:20px;
      overflow:auto;
    `;

    modal.innerHTML = `
      <div
        style="
          width:100%;
          max-width:1000px;
          max-height:92vh;
          overflow:auto;
          background:white;
          border-radius:24px;
          padding:28px;
          box-shadow:0 25px 60px rgba(0,0,0,.25);
        "
      >

        <!-- CABEÇALHO -->

        <div
          style="
            display:flex;
            align-items:flex-start;
            justify-content:space-between;
            gap:20px;
            margin-bottom:25px;
          "
        >

          <div>

            <small
              style="
                color:#4054c6;
                font-weight:700;
                text-transform:uppercase;
              "
            >
              Dashboard da caixinha
            </small>

            <h2
              style="
                margin:5px 0;
                font-size:28px;
              "
            >
              ${escapar(caixinha.nome)}
            </h2>

            <p
              style="
                margin:0;
                color:#64748b;
              "
            >
              ${escapar(caixinha.descricao || "")}
            </p>

          </div>

          <button
            type="button"
            id="fecharDashboardCaixinha"
            style="
              border:0;
              background:#f1f5f9;
              width:42px;
              height:42px;
              border-radius:50%;
              cursor:pointer;
              font-size:20px;
            "
          >
            ×
          </button>

        </div>

        <!-- CARDS -->

        <div
          style="
            display:grid;
            grid-template-columns:
              repeat(
                auto-fit,
                minmax(180px,1fr)
              );
            gap:16px;
            margin-bottom:22px;
          "
        >

          <div
            style="
              background:#f8fafc;
              border-radius:18px;
              padding:20px;
            "
          >
            <small>Saldo atual</small>

            <strong
              style="
                display:block;
                font-size:26px;
                margin-top:8px;
              "
            >
              ${dinheiro(caixinha.saldo)}
            </strong>
          </div>

          <div
            style="
              background:#f8fafc;
              border-radius:18px;
              padding:20px;
            "
          >
            <small>Meta</small>

            <strong
              style="
                display:block;
                font-size:26px;
                margin-top:8px;
              "
            >
              ${dinheiro(caixinha.meta)}
            </strong>
          </div>

          <div
            style="
              background:#f8fafc;
              border-radius:18px;
              padding:20px;
            "
          >
            <small>Total adicionado</small>

            <strong
              style="
                display:block;
                font-size:26px;
                margin-top:8px;
                color:#16a34a;
              "
            >
              ${dinheiro(resumo.totalEntradas)}
            </strong>
          </div>

          <div
            style="
              background:#f8fafc;
              border-radius:18px;
              padding:20px;
            "
          >
            <small>Total retirado</small>

            <strong
              style="
                display:block;
                font-size:26px;
                margin-top:8px;
                color:#dc2626;
              "
            >
              ${dinheiro(resumo.totalSaidas)}
            </strong>
          </div>

          <div
            style="
              background:#f8fafc;
              border-radius:18px;
              padding:20px;
            "
          >
            <small>Rendimentos</small>

            <strong
              style="
                display:block;
                font-size:26px;
                margin-top:8px;
                color:#2563eb;
              "
            >
              ${dinheiro(resumo.totalRendimentos)}
            </strong>
          </div>

        </div>

        <!-- PROGRESSO -->

        <div
          style="
            background:#f8fafc;
            padding:20px;
            border-radius:18px;
            margin-bottom:22px;
          "
        >

          <div
            style="
              display:flex;
              justify-content:space-between;
              margin-bottom:10px;
            "
          >

            <strong>
              Progresso da meta
            </strong>

            <strong>
              ${Number(caixinha.progresso || 0).toFixed(1)}%
            </strong>

          </div>

          <div
            style="
              height:12px;
              background:#e2e8f0;
              border-radius:20px;
              overflow:hidden;
            "
          >

            <div
              style="
                width:${Math.min(Number(caixinha.progresso || 0), 100)}%;
                height:100%;
                background:#4054c6;
                border-radius:20px;
              "
            ></div>

          </div>

        </div>

        <!-- GRÁFICO -->

        <div
          style="
            margin-bottom:22px;
          "
        >

          <h3>
            📈 Evolução do saldo
          </h3>

          ${graficoHTML}

        </div>

        <!-- HISTÓRICO -->

        <div>

          <h3>
            📋 Histórico completo
          </h3>

          <div>
            ${historicoHTML}
          </div>

        </div>

      </div>
    `;

    document.body.appendChild(modal);

    modal
      .querySelectorAll("[data-editar-lancamento]")
      .forEach((botao) => {
        botao.addEventListener("click", async () => {
          const lancamentoId = botao.dataset.editarLancamento;
          const tipo = botao.dataset.tipoLancamento;

          await editarLancamentoCaixinha(
            id,
            lancamentoId,
            tipo,
            historico,
          );
        });
      });

    modal
      .querySelectorAll("[data-excluir-lancamento]")
      .forEach((botao) => {
        botao.addEventListener("click", async () => {
          const lancamentoId = botao.dataset.excluirLancamento;
          const tipo = botao.dataset.tipoLancamento;

          await excluirLancamentoCaixinha(
            id,
            lancamentoId,
            tipo,
            historico,
          );
        });
      });

    // ------------------------------------------
    // FECHAR
    // ------------------------------------------

    const botaoFechar = document.querySelector("#fecharDashboardCaixinha");

    if (botaoFechar) {
      botaoFechar.addEventListener("click", () => {
        modal.remove();
      });
    }

    // ------------------------------------------
    // FECHAR CLICANDO FORA
    // ------------------------------------------

    modal.addEventListener("click", (evento) => {
      if (evento.target === modal) {
        modal.remove();
      }
    });
  } catch (erro) {
    console.error("Erro ao abrir dashboard da caixinha:", erro);

    alert("Erro ao carregar dashboard: " + erro.message);
  }
}

// ==========================================
// EDITAR LANÇAMENTO DA CAIXINHA
// ==========================================

async function editarLancamentoCaixinha(
  caixinhaId,
  lancamentoId,
  tipo,
  historico,
) {
  const item = historico.find(
    (registro) =>
      String(registro.id) === String(lancamentoId) &&
      registro.tipo === tipo,
  );

  if (!item) {
    alert("Lançamento não encontrado.");
    return;
  }

  if (item.origem === "AUTOMATICO") {
    alert("Movimentações automáticas do Pierre não podem ser editadas.");
    return;
  }

  let tipoAtual = "1";

  if (tipo === "SAIDA") {
    tipoAtual = "2";
  } else if (tipo === "RENDIMENTO") {
    tipoAtual = "3";
  } else if (
    String(item.descricao || "")
      .toLowerCase()
      .includes("saldo inicial")
  ) {
    tipoAtual = "4";
  }

  const tipoInformado = prompt(
    "Tipo do lançamento:\n\n" +
      "1 = Adição\n" +
      "2 = Subtração\n" +
      "3 = Rendimento\n" +
      "4 = Saldo inicial",
    tipoAtual,
  );

  if (tipoInformado === null) return;

  const mapaTipos = {
    "1": "ENTRADA",
    "2": "SAIDA",
    "3": "RENDIMENTO",
    "4": "SALDO_INICIAL",
  };

  const tipoDestino =
    mapaTipos[String(tipoInformado).trim()];

  if (!tipoDestino) {
    alert("Digite 1, 2, 3 ou 4.");
    return;
  }

  const valorInformado = prompt(
    "Valor do lançamento:",
    Number(item.valor || 0).toLocaleString("pt-BR", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }),
  );

  if (valorInformado === null) return;

  const valor = converterNumeroBR(valorInformado);

  if (!Number.isFinite(valor) || valor <= 0) {
    alert("Digite um valor válido maior que zero.");
    return;
  }

  const descricaoPadrao =
    tipoDestino === "SALDO_INICIAL"
      ? "Saldo inicial"
      : tipoDestino === "RENDIMENTO"
        ? item.descricao || "Rendimento"
        : item.descricao || "";

  const descricaoInformada = prompt(
    "Descrição:",
    descricaoPadrao,
  );

  if (descricaoInformada === null) return;

  const origem =
    tipo === "RENDIMENTO"
      ? "RENDIMENTO"
      : "MOVIMENTACAO";

  try {
    await buscarDados(
      `/api/caixinhas/${caixinhaId}/lancamentos/${origem}/${lancamentoId}`,
      {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          tipoDestino,
          valor,
          descricao: descricaoInformada.trim(),
        }),
      },
    );

    const modal =
      document.querySelector("#modalDashboardCaixinha");

    if (modal) modal.remove();

    await carregarCaixinhas();
    await abrirDashboardCaixinha(caixinhaId);

    alert("Lançamento atualizado com sucesso!");
  } catch (erro) {
    console.error("Erro ao editar lançamento:", erro);

    alert(
      "Erro ao editar lançamento: " +
        erro.message,
    );
  }
}

// ==========================================
// EXCLUIR LANÇAMENTO DA CAIXINHA
// ==========================================

async function excluirLancamentoCaixinha(
  caixinhaId,
  lancamentoId,
  tipo,
  historico,
) {
  const item = historico.find(
    (registro) =>
      String(registro.id) === String(lancamentoId) &&
      registro.tipo === tipo,
  );

  if (!item) {
    alert("Lançamento não encontrado.");
    return;
  }

  if (item.origem === "AUTOMATICO") {
    alert("Movimentações automáticas do Pierre não podem ser excluídas.");
    return;
  }

  const confirmar = confirm(
    `Excluir este lançamento?\n\n` +
      `${item.descricao || "Movimentação"}\n` +
      `${dinheiro(Math.abs(Number(item.valor || 0)))}\n\n` +
      "O saldo da caixinha será ajustado automaticamente.",
  );

  if (!confirmar) {
    return;
  }

  try {
    const rota =
      tipo === "RENDIMENTO"
        ? `/api/caixinhas/${caixinhaId}/rendimentos/${lancamentoId}`
        : `/api/caixinhas/${caixinhaId}/movimentacoes/${lancamentoId}`;

    await buscarDados(rota, {
      method: "DELETE",
    });

    const modal = document.querySelector("#modalDashboardCaixinha");

    if (modal) {
      modal.remove();
    }

    await carregarCaixinhas();
    await abrirDashboardCaixinha(caixinhaId);

    alert("Lançamento excluído com sucesso!");
  } catch (erro) {
    console.error("Erro ao excluir lançamento:", erro);

    alert("Erro ao excluir lançamento: " + erro.message);
  }
}

// ==========================================
// ADICIONAR DINHEIRO NA CAIXINHA
// ==========================================

async function adicionarDinheiroCaixinha(id) {
  const caixinha = state.caixinhas.find(
    (item) => String(item.id) === String(id),
  );

  if (!caixinha) {
    alert("Caixinha não encontrada.");

    return;
  }

  const valorInformado = prompt(
    `Adicionar dinheiro em "${caixinha.nome}"\n\n` +
      `Saldo atual: ${dinheiro(caixinha.saldo)}\n\n` +
      "Digite o valor:",
  );

  if (valorInformado === null) {
    return;
  }

  const valor = converterNumeroBR(valorInformado);

  if (!Number.isFinite(valor) || valor <= 0) {
    alert("Digite um valor válido maior que zero.");

    return;
  }

  const descricaoInformada = prompt("Descrição da entrada:", "Adição manual");

  if (descricaoInformada === null) {
    return;
  }

  try {
    const dados = await buscarDados(`/api/caixinhas/${id}/movimentacoes`, {
      method: "POST",

      headers: {
        "Content-Type": "application/json",
      },

      body: JSON.stringify({
        tipo: "ENTRADA",
        valor,
        descricao: descricaoInformada.trim() || "Adição manual",
      }),
    });

    alert(
      `Dinheiro adicionado com sucesso!\n\n` +
        `Novo saldo: ${dinheiro(dados.caixinha.saldo)}`,
    );

    await carregarCaixinhas();
  } catch (erro) {
    console.error("Erro ao adicionar dinheiro:", erro);

    alert("Erro ao adicionar dinheiro: " + erro.message);
  }
}

// ==========================================
// RETIRAR DINHEIRO DA CAIXINHA
// ==========================================

async function retirarDinheiroCaixinha(id) {
  const caixinha = state.caixinhas.find(
    (item) => String(item.id) === String(id),
  );

  if (!caixinha) {
    alert("Caixinha não encontrada.");

    return;
  }

  const saldoAtual = Number(caixinha.saldo || 0);

  const valorInformado = prompt(
    `Retirar dinheiro de "${caixinha.nome}"\n\n` +
      `Saldo atual: ${dinheiro(saldoAtual)}\n\n` +
      "Digite o valor:",
  );

  if (valorInformado === null) {
    return;
  }

  const valor = converterNumeroBR(valorInformado);

  if (!Number.isFinite(valor) || valor <= 0) {
    alert("Digite um valor válido maior que zero.");

    return;
  }

  if (valor > saldoAtual) {
    alert("Não é possível retirar um valor maior que o saldo da caixinha.");

    return;
  }

  const descricaoInformada = prompt(
    "Descrição da retirada:",
    "Retirada manual",
  );

  if (descricaoInformada === null) {
    return;
  }

  try {
    const dados = await buscarDados(`/api/caixinhas/${id}/movimentacoes`, {
      method: "POST",

      headers: {
        "Content-Type": "application/json",
      },

      body: JSON.stringify({
        tipo: "SAIDA",
        valor,
        descricao: descricaoInformada.trim() || "Retirada manual",
      }),
    });

    alert(
      `Retirada realizada com sucesso!\n\n` +
        `Novo saldo: ${dinheiro(dados.caixinha.saldo)}`,
    );

    await carregarCaixinhas();
  } catch (erro) {
    console.error("Erro ao retirar dinheiro:", erro);

    alert("Erro ao retirar dinheiro: " + erro.message);
  }
}

// ==========================================
// CONVERTER VALOR DIGITADO EM PT-BR
// ==========================================

function converterNumeroBR(valor) {
  const texto = String(valor ?? "").trim();

  if (!texto) {
    return NaN;
  }

  if (texto.includes(",")) {
    return Number(texto.replace(/\./g, "").replace(",", "."));
  }

  // "1.500" ou "1.250.000" (ponto só como separador de milhar) → 1500 / 1250000.
  if (/^\d{1,3}(\.\d{3})+$/.test(texto)) {
    return Number(texto.replace(/\./g, ""));
  }

  return Number(texto);
}

// ==========================================
// ADICIONAR RENDIMENTO
// ==========================================

async function adicionarRendimento(id) {
  const caixinha = state.caixinhas.find(
    (item) => String(item.id) === String(id),
  );

  if (!caixinha) {
    alert("Caixinha não encontrada.");
    return;
  }

  const valorInformado = prompt(
    `Adicionar rendimento para "${caixinha.nome}"\n\n` +
      `Saldo atual: ${dinheiro(caixinha.saldo)}\n\n` +
      "Digite o valor do rendimento:",
  );

  if (valorInformado === null) {
    return;
  }

  const valor = converterNumeroBR(valorInformado);

  if (!Number.isFinite(valor) || valor <= 0) {
    alert("Digite um valor de rendimento válido.");
    return;
  }

  const descricaoInformada = prompt("Descrição do rendimento:", "Rendimento");

  if (descricaoInformada === null) {
    return;
  }

  try {
    const dados = await buscarDados(`/api/caixinhas/${id}/rendimento`, {
      method: "POST",

      headers: {
        "Content-Type": "application/json",
      },

      body: JSON.stringify({
        valor,
        descricao: descricaoInformada.trim() || "Rendimento",
      }),
    });

    await carregarCaixinhas();

    alert(
      `Rendimento adicionado com sucesso!\n\n` +
        `Novo saldo: ${dinheiro(dados.caixinha.saldo)}`,
    );
  } catch (erro) {
    console.error("Erro ao adicionar rendimento:", erro);

    alert("Erro ao adicionar rendimento: " + erro.message);
  }
}

// ==========================================
// EDITAR CAIXINHA
// ==========================================

async function editarCaixinha(id) {
  const caixinha = state.caixinhas.find(
    (item) => String(item.id) === String(id),
  );

  if (!caixinha) {
    alert("Caixinha não encontrada.");
    return;
  }

  const novoNome = prompt("Nome da caixinha:", caixinha.nome || "");

  if (novoNome === null) {
    return;
  }

  const nome = novoNome.trim();

  if (!nome) {
    alert("O nome da caixinha não pode ficar vazio.");
    return;
  }

  const novaMeta = prompt(
    "Meta da caixinha:",
    Number(caixinha.meta || 0).toLocaleString("pt-BR", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }),
  );

  if (novaMeta === null) {
    return;
  }

  const meta = converterNumeroBR(novaMeta);

  if (!Number.isFinite(meta) || meta <= 0) {
    alert("Digite uma meta válida maior que zero.");
    return;
  }

  const novaDescricao = prompt(
    "Descrição da caixinha:",
    caixinha.descricao || "",
  );

  if (novaDescricao === null) {
    return;
  }

  try {
    await buscarDados(`/api/caixinhas/${id}`, {
      method: "PUT",

      headers: {
        "Content-Type": "application/json",
      },

      body: JSON.stringify({
        nome,
        meta,
        descricao: novaDescricao.trim(),
      }),
    });

    await carregarCaixinhas();

    alert("Caixinha atualizada com sucesso!");
  } catch (erro) {
    console.error("Erro ao editar caixinha:", erro);

    alert("Erro ao editar caixinha: " + erro.message);
  }
}

// ==========================================
// EXCLUIR CAIXINHA
// ==========================================

async function excluirCaixinha(id) {
  const caixinha = state.caixinhas.find(
    (item) => String(item.id) === String(id),
  );

  if (!caixinha) {
    alert("Caixinha não encontrada.");
    return;
  }

  const confirmou = confirm(
    `Tem certeza que deseja excluir a caixinha "${caixinha.nome}"?\n\n` +
      "As movimentações relacionadas a ela também serão excluídas.",
  );

  if (!confirmou) {
    return;
  }

  try {
    await buscarDados(`/api/caixinhas/${id}`, {
      method: "DELETE",
    });

    await carregarCaixinhas();

    alert("Caixinha excluída com sucesso!");
  } catch (erro) {
    console.error("Erro ao excluir caixinha:", erro);

    alert("Erro ao excluir caixinha: " + erro.message);
  }
}

// ==========================================
// CARTÕES E FATURAS
// ==========================================

// Ciclo das faturas: do dia 11 ao dia 10 do mês seguinte.
// Até o dia 10 continuam valendo as faturas que vencem no ciclo atual
// (mesmo que o vencimento já tenha passado); a partir do dia 11
// começam as faturas do ciclo seguinte.
function obterJanelaCicloFaturas(referencia = new Date()) {
  let ano = referencia.getFullYear();
  let mes = referencia.getMonth();
  if (referencia.getDate() <= 10) {
    mes -= 1;
    if (mes < 0) { mes = 11; ano -= 1; }
  }
  return {
    inicio: new Date(ano, mes, 11, 0, 0, 0, 0),
    fim: new Date(ano, mes + 1, 10, 23, 59, 59, 999),
  };
}

function dataVencimentoFatura(fatura) {
  if (!fatura?.dueDate) return null;
  const data = new Date(String(fatura.dueDate).slice(0, 10) + "T12:00:00");
  return Number.isNaN(data.getTime()) ? null : data;
}

// Mês de vencimento das faturas que valem agora: até o dia 10, as que
// vencem neste mês; a partir do dia 11, as que vencem no mês seguinte.
function mesVencimentoDoCiclo(referencia = new Date()) {
  const hoje = referencia.toLocaleDateString("sv-SE",{timeZone:"America/Sao_Paulo"});
  let [ano, mes, dia] = hoje.split("-").map(Number);
  if (dia > 10) mes += 1;
  // Setas de mês do topo (‹ ›) também valem para os cartões
  mes += typeof deslocamentoMesDashboard === "number" ? deslocamentoMesDashboard : 0;
  while (mes > 12) { mes -= 12; ano += 1; }
  while (mes < 1) { mes += 12; ano -= 1; }
  return ano + "-" + String(mes).padStart(2,"0");
}

// A fatura bancária atual tem referência própria, independente do ciclo
// de receitas/despesas (11 a 10). Faturas antigas ficam no histórico.
function obterFaturaDoCicloAtual(faturas, cartao = null, referencia = new Date()) {
  if (!Array.isArray(faturas) || !faturas.length) return null;
  const id = String(cartao?.id || faturas[0]?.accountId || "");
  const resumo = (state.resumos || []).find(r => String(r.account_id || r.accountId || "") === id && r.desatualizado !== true);
  const mes = mesVencimentoDoCiclo(referencia);
  const venc = String(resumo?.vencimento_referencia || cartao?.vencimento || "").slice(0,10);
  const candidatas = faturas.filter(f => f.virtual !== true && f.totalAmount != null && f.totalAmount !== "" && Number.isFinite(Number(f.totalAmount)) && String(f.dueDate || "").slice(0,7) === mes);
  candidatas.sort((a,b) => Number(b.sincronizada !== true || b.oficial === true) - Number(a.sincronizada !== true || a.oficial === true) || Number(String(b.dueDate).slice(0,10) === venc) - Number(String(a.dueDate).slice(0,10) === venc));
  return candidatas[0] || null;
}

function obterFaturaDestaqueDoCartao(faturas, cartao = null) {
  return obterFaturaDoCicloAtual(faturas,cartao);
}

function fonteFaturaAtual(cartao, faturas = (state.faturas || []).filter(f => String(f.accountId) === String(cartao.id))) {
  const fatura = obterFaturaDoCicloAtual(faturas,cartao);
  const resumo = (state.resumos || []).find(r => String(r.account_id || r.accountId || "") === String(cartao.id) && r.desatualizado !== true);
  const valorResumo = obterValorResumoAtualPorCartao(cartao);
  const mesResumo = String(resumo?.dueDate || resumo?.vencimento_referencia || "").slice(0,7);
  if (valorResumo != null && resumo?.tipo_valor === "FATURA_OFICIAL" && (!fatura || mesResumo === String(fatura.dueDate || "").slice(0,7))) return {fatura:null,resumo,valor:valorResumo};
  if (fatura && (fatura.sincronizada !== true || fatura.oficial === true)) return {fatura,resumo:null,valor:obterValorCorretoFatura(cartao,fatura)};
  if (valorResumo != null && deslocamentoMesDashboard === 0) return {fatura:null,resumo,valor:valorResumo};
  if (fatura) return {fatura,resumo:null,valor:obterValorCorretoFatura(cartao,fatura)};
  return {fatura:null,resumo:null,valor:null};
}

function obterNomeMesFatura(fatura) {
  if (!fatura?.dueDate) {
    return "Fatura";
  }

  const partes =
    String(fatura.dueDate)
      .substring(0, 10)
      .split("-");

  if (partes.length !== 3) {
    return "Fatura";
  }

  let ano = Number(partes[0]);
  let mes = Number(partes[1]) - 2;

  if (mes < 0) {
    mes = 11;
    ano -= 1;
  }

  const dataReferencia =
    new Date(ano, mes, 1);

  const nome =
    dataReferencia.toLocaleDateString(
      "pt-BR",
      {
        month: "long",
        year: "numeric",
      },
    );

  return (
    "Fatura de " +
    nome.charAt(0).toUpperCase() +
    nome.slice(1)
  );
}


// ==========================================
// CARTÕES E FATURAS
// ==========================================

function obterValorParcelasDaFatura(cartao, fatura) {
  if (
    !cartao ||
    !fatura?.dueDate ||
    !Array.isArray(state.parcelamentos)
  ) {
    return 0;
  }

  const mesFatura =
    String(fatura.dueDate)
      .substring(0, 7);

  let total = 0;

  state.parcelamentos.forEach(
    (compra) => {
      const cartaoCompra =
        compra.cartaoId ||
        compra.accountId ||
        compra.account_id ||
        "";

      // Só parcelas do mesmo cartão.
      if (
        String(cartaoCompra) !==
        String(cartao.id)
      ) {
        return;
      }

      const parcelas =
        Array.isArray(compra.parcelas)
          ? compra.parcelas
          : [];

      parcelas.forEach(
        (parcela) => {
          const vencimento =
            parcela.vencimento ||
            parcela.dueDate;

          if (!vencimento) {
            return;
          }

          if (
            String(vencimento)
              .substring(0, 7) !==
            mesFatura
          ) {
            return;
          }

          const status =
            String(
              parcela.status || ""
            ).toUpperCase();

          // Se já foi liquidada,
          // não entra na fatura aberta.
          if (
            [
              "PAID",
              "SETTLED",
            ].includes(status)
          ) {
            return;
          }

          total +=
            Math.abs(
              Number(
                parcela.valor || 0
              )
            );
        },
      );
    },
  );

  return total;
}


function obterValorCorretoFatura(cartao, fatura) {
  // Sem transações oficiais vinculadas à fatura, somar lançamentos soltos,
  // parcelas e saldo total do cartão gera totais incorretos.
  if (!cartao || !fatura || fatura.virtual === true) return null;
  const bruto = fatura.totalAmount ?? fatura.valor;
  if (bruto == null || bruto === "") return null;
  const valor = Number(bruto);
  return Number.isFinite(valor) ? Math.abs(valor) : null;
}

// Como cada cartão aparece (tela Cartões > "Seus cartões"):
// SEPARADO, SOMAR (na fatura de outro cartão) ou ESCONDER.
// Antes de carregar do servidor, mantém o cartão auxiliar do Itaú escondido.
let agrupamentoCartoes = {
  "0881d673-2da4-4eb2-aff3-c2f57e259963": { modo: "ESCONDER", somarEm: null },
};

async function carregarAgrupamentoCartoes() {
  try {
    const dados = await buscarDados("/api/cartoes/agrupamento");
    if (dados.agrupamento && typeof dados.agrupamento === "object") {
      agrupamentoCartoes = dados.agrupamento;
    }
  } catch (erro) {
    console.error("Erro ao carregar agrupamento dos cartões:", erro);
  }
}

function modoCartao(cartao) {
  const config = agrupamentoCartoes[String(cartao?.id)];
  if (!config) return "SEPARADO";
  if (config.modo === "SOMAR") {
    // Só soma se o cartão de destino existir e aparecer
    const destino = (state.cartoes || []).find((c) => String(c.id) === String(config.somarEm));
    if (!destino || modoCartao(destino) !== "SEPARADO") return "SEPARADO";
  }
  return config.modo || "SEPARADO";
}

function cartoesSomadosEm(cartao) {
  return (state.cartoes || []).filter(
    (c) =>
      modoCartao(c) === "SOMAR" &&
      String(agrupamentoCartoes[String(c.id)]?.somarEm) === String(cartao.id),
  );
}

// Mantido pelo nome antigo: "auxiliar" agora é qualquer cartão escondido
function cartaoItauAuxiliar(cartao) {
  return modoCartao(cartao) === "ESCONDER";
}

// Valor da fatura atual de UM cartão (sem somar outros)
function obterValorResumoAtualPorCartao(cartao) {
  const resumo = (state.resumos || []).find(
    r => String(r.account_id || r.accountId || "") === String(cartao?.id),
  );
  if (resumo?.desatualizado === true) return null;
  const bruto = resumo?.approx_current_bill_amount ?? resumo?.approxCurrentBillAmount;
  if (bruto == null || bruto === "") return null;
  const valor = Number(bruto);
  return Number.isFinite(valor) ? Math.abs(valor) : null;
}

function formatarValorInformado(valor) {
  if (valor == null || valor === "" || !Number.isFinite(Number(valor))) return "Não informado";
  return dinheiro(Number(valor));
}

// Retorna null quando a fatura do ciclo não foi fornecida pelo Pierre.
// Não confundir falta de dados com uma fatura de R$ 0,00.
function valorFaturaDoCartao(cartao) {
  return fonteFaturaAtual(cartao).valor;
}

function mostrarCartoesEFaturas() {
  const container = document.querySelector("#creditCards");

  const labelCiclo = document.querySelector("#cicloFaturasLabel");
  if (labelCiclo) {
    const { inicio, fim } = obterJanelaCicloFaturas();
    const fmt = d => d.toLocaleDateString("pt-BR", { day: "2-digit", month: "short" }).replace(".", "");
    labelCiclo.textContent = "Faturas atuais · vencimento de cada cartão";
  }

  if (!container) {
    return;
  }

  if (!state.cartoes.length) {
    container.innerHTML = `
      <div class="empty">
        Nenhum cartão encontrado.
      </div>
    `;

    return;
  }

  container.innerHTML = state.cartoes
    .filter(
      (cartao) =>
        modoCartao(cartao) === "SEPARADO"
    )
    .map((cartao) => {
      const faturas = state.faturas
        .filter((fatura) => String(fatura.accountId) === String(cartao.id))
        .sort((a, b) => new Date(b.dueDate) - new Date(a.dueDate));

      const fonteAtual = fonteFaturaAtual(cartao,faturas);
      const faturaAtual = fonteAtual.fatura;

      const resumoAtual =
        (state.resumos || []).find(
          (resumo) =>
            String(
              resumo.account_id ||
              resumo.accountId ||
              ""
            ) === String(cartao.id)
        );

      const valorResumo = fonteAtual.resumo ? fonteAtual.valor : null;

      const limiteCartao = resumoAtual?.desatualizado === true ? cartao.limite ?? resumoAtual.credit_limit ?? null : resumoAtual?.credit_limit ?? resumoAtual?.creditLimit ?? cartao.limite ?? null;
      const limiteDisponivelCartao = resumoAtual?.desatualizado === true ? cartao.limiteDisponivel ?? resumoAtual.available_credit_limit ?? null : resumoAtual?.available_credit_limit ?? resumoAtual?.availableCreditLimit ?? cartao.limiteDisponivel ?? null;
      const ultimaFaturaHistorica = faturas
        .filter(f => f.virtual !== true && f.dueDate && f.totalAmount != null)
        .sort((a,b) => new Date(b.dueDate)-new Date(a.dueDate))[0] || null;

      const somados =
        cartoesSomadosEm(cartao);

      const valoresDaFatura = [
        valorFaturaDoCartao(cartao),
        ...somados.map(outro => valorFaturaDoCartao(outro)),
      ];
      const valorFatura = valoresDaFatura.every(v => v != null && Number.isFinite(v))
        ? valoresDaFatura.reduce((acc,v) => acc + v, 0)
        : null;

      const textoSomados =
        somados.length
          ? `Inclui ${somados
              .map((outro) =>
                escapar(
                  outro.ultimos4
                    ? `final ${outro.ultimos4}`
                    : outro.nome,
                ),
              )
              .join(", ")}`
          : "";

      return `
            <article
              class="card credit-card-item"
              data-card-id="${cartao.id}"
              style="cursor: pointer;"
            >

              <div class="card-header">

                <div>

                  <strong>
                    💳 ${escapar(cartao.nome)}
                  </strong>

                  <div class="meta">
                    ${escapar(cartao.banco)}${cartao.ultimos4 ? ` · final ${escapar(cartao.ultimos4)}` : ""}
                  </div>

                </div>

              </div>

              <div class="credit-card-value">
                ${valorFatura == null ? "Aguardando fatura" : dinheiro(valorFatura)}
              </div>

              ${
                textoSomados
                  ? `<div class="meta">${textoSomados}</div>`
                  : ""
              }

              <div class="meta">
                ${
                  valorResumo != null
                    ? resumoAtual?.ajusteManual === true ? "Valor manual informado" : resumoAtual?.tipo_valor === "FATURA_OFICIAL" ? "Fatura atual oficial (Pierre)" : "Fatura estimada (Pierre)"
                    : faturaAtual
                      ? obterNomeMesFatura(faturaAtual) + (faturaAtual.calculadaPierre ? (faturaAtual.aberta ? " · aberta (Pierre)" : " · fechada (Pierre)") : faturaAtual.sincronizada ? " · fatura sincronizada" : " · banco")
                      : "Fatura atual indisponível na integração"
                }
              </div>

              ${
                faturaAtual
                  ? `
                    <div class="meta">
                      ${
                        faturaAtual.sincronizada
                          ? "🟡 Fatura sincronizada anteriormente"
                          : faturaAtual.calculadaPierre ? (faturaAtual.aberta ? "Fatura aberta, calculada pelas transações do Pierre" : "Fatura fechada, calculada pelas transações do Pierre") + (Number(faturaAtual.parcelasPrevistas) > 0 ? " · inclui " + dinheiro(Number(faturaAtual.parcelasPrevistas)) + " de parcelas previstas" : "") : "Fatura recuperada do banco"
                      }
                      · Vence em
                      ${dataBR(faturaAtual.dueDate)}
                    </div>
                  `
                  : ""
              }

              ${!faturaAtual && ultimaFaturaHistorica ? `
                <div class="meta">
                  Última fatura recebida: ${dinheiro(Math.abs(Number(ultimaFaturaHistorica.totalAmount) || 0))}
                  · vencimento ${dataBR(ultimaFaturaHistorica.dueDate)} (histórico)
                </div>` : ""}

              ${resumoAtual?.desatualizado === true ? `
                <div class="meta">Última estimativa disponível (desatualizada): ${formatarValorInformado(resumoAtual.approx_current_bill_amount ?? resumoAtual.approxCurrentBillAmount)}${resumoAtual.consultado_em ? ` · consulta ${escapar(dataBR(resumoAtual.consultado_em))}` : ""}. Não incluída como fatura atual.</div>
              ` : ""}
              ${valorResumo != null ? `
                <div class="meta">
                  ${resumoAtual?.closing_day
                    ? `Fechamento dia ${Number(resumoAtual.closing_day)}` : "Fechamento não informado"}
                  · ${resumoAtual?.fonte_fechamento === "CADASTRADO_PIERRE"
                    ? "cadastrado no Pierre"
                    : "referência a confirmar com o banco"}
                </div>
                ${resumoAtual?.period_start && resumoAtual?.period_end ? `
                  <div class="meta">
                    Período considerado: ${dataBR(resumoAtual.period_start)} até ${dataBR(resumoAtual.period_end)}
                  </div>` : ""}
                ${resumoAtual?.transactionsInfo ? `
                  <div class="meta">${escapar(resumoAtual.transactionsInfo)}</div>` : ""}
                ${resumoAtual?.vencimento_referencia ? `<div class="meta">Vencimento ${resumoAtual.vencimento_estimado ? "previsto" : "informado"}: ${dataBR(resumoAtual.vencimento_referencia)}</div>` : ""}
                ${resumoAtual?.tipo_valor === "FATURA_OFICIAL" ? "" : '<div class="meta">Valor aproximado, sujeito a atraso do Open Finance. Parcelas futuras são previsões separadas.</div>'}
              ` : ""}

              <div class="meta">
                Limite: ${formatarValorInformado(limiteCartao)}
              </div>

              <div class="meta">
                Disponível: ${formatarValorInformado(limiteDisponivelCartao)}
              </div>

              <div class="credit-card-footer">
                <span>
                  ${faturas.length}
                  fatura(s)
                </span>

                <strong>
                  Ver detalhes →
                </strong>
              </div>

            </article>
          `;
    })
    .join("");

  container.querySelectorAll("[data-card-id]").forEach((cartaoElemento) => {
    cartaoElemento.addEventListener("click", () => {
      mostrarDetalhesCartao(cartaoElemento.dataset.cardId);
    });
  });
}

function mostrarDetalhesCartao(cartaoId) {
  const cartao = state.cartoes.find(
    (item) => String(item.id) === String(cartaoId),
  );

  if (!cartao) {
    return;
  }

  const faturas = state.faturas
    .filter((fatura) => String(fatura.accountId) === String(cartao.id))
    .sort((a, b) => new Date(b.dueDate) - new Date(a.dueDate));

  const faturaDestaque =
    obterFaturaDestaqueDoCartao(
      faturas,
    );

  const cards = document.querySelector("#creditCards");

  const detalhes = document.querySelector("#creditCardDetails");

  if (!cards || !detalhes) {
    return;
  }

  cards.style.display = "none";

  detalhes.style.display = "block";

  detalhes.innerHTML = `

    <div class="section-title">

      <div>

        <button
          class="link-btn"
          id="voltarCartoes"
        >
          ← Voltar
        </button>

        <p class="eyebrow">
          CARTÃO
        </p>

        <h2>
          💳 ${escapar(cartao.nome)}
        </h2>

        <p>
          ${escapar(cartao.banco)}
        </p>

      </div>

    </div>


    ${!faturaDestaque ? `
      <div class="v3-note" role="status">
        A fatura atual deste cartão não foi informada pela integração.
        ${faturas.length ? "Você pode consultar abaixo as faturas anteriores recebidas do banco." : "Ainda não há faturas históricas disponíveis."}
        Não usamos projeções como valor oficial.
      </div>` : ""}

    <div class="panel">

      <div class="panel-head">

        <div>

          <h2>
            Faturas disponíveis
          </h2>

          <p>
            ${faturaDestaque ? "Consulte os vencimentos informados pelo banco." : "Histórico de faturas recebidas."}
          </p>

        </div>

        <select
          id="faturaSelecionada"
          ${faturas.length ? "" : "disabled"}
        >

          ${faturas
            .map((fatura, index) => {
              const data = new Date(fatura.dueDate);

              const texto = data.toLocaleDateString("pt-BR", {
                month: "long",
                year: "numeric",
              });

              return `
                  <option
                    value="${fatura.id}"
                    ${
                      String(fatura.id) ===
                      String(faturaDestaque?.id)
                        ? "selected"
                        : ""
                    }
                  >
                    ${texto}
                  </option>
                `;
            })
            .join("")}

        </select>

      </div>


      <div
        id="faturaDetalhes"
      ></div>

    </div>

  `;

  document.querySelector("#voltarCartoes").addEventListener("click", () => {
    detalhes.style.display = "none";

    cards.style.display = "";
  });

  const select = document.querySelector("#faturaSelecionada");
  if (!select || !faturas.length) {
    const vazio = document.querySelector("#faturaDetalhes");
    if (vazio) vazio.textContent = "O Pierre não disponibilizou faturas deste cartão.";
    return;
  }

  function renderizarFatura() {
    const fatura = faturas.find(
      (item) => String(item.id) === String(select.value),
    );

    if (!fatura) {
      return;
    }

    const fechamento = new Date(fatura.billClosingDate);

    const dataAnterior = new Date(fechamento);

    dataAnterior.setMonth(dataAnterior.getMonth() - 1);

    const transacoes = state.transacoes.filter((transacao) => {
      const mesmoCartaoPorId =
        transacao.accountId &&
        String(transacao.accountId) ===
          String(cartao.id);

      const nomeTransacao =
        String(transacao.conta || "")
          .trim()
          .toLowerCase();

      const nomesDoCartao = [
        cartao.nome,
        cartao.banco,
      ]
        .map((valor) =>
          String(valor || "")
            .trim()
            .toLowerCase()
        )
        .filter(Boolean);

      const mesmoCartaoPorNome =
        nomesDoCartao.includes(
          nomeTransacao
        );

      if (
        !mesmoCartaoPorId &&
        !mesmoCartaoPorNome
      ) {
        return false;
      }

      if (
        String(
          transacao.tipoConta || ""
        ).toUpperCase() !== "CREDIT"
      ) {
        return false;
      }

      const data = new Date(transacao.data);

      return (
        data > dataAnterior && data <= fechamento && transacao.tipo === "DEBIT"
      );
    });

    const totalCompras = transacoes.reduce(
      (total, transacao) => total + Math.abs(Number(transacao.valor)),
      0,
    );

    const totalDaFatura = obterValorCorretoFatura(cartao, fatura);

    const detalhes = document.querySelector("#faturaDetalhes");

    detalhes.innerHTML = `

      <div class="cards">

        <article class="card highlight">

          <span>
            Total da fatura
          </span>

     <strong>
  ${totalDaFatura == null ? "Não informado" : dinheiro(totalDaFatura)}
</strong>

        </article>


        <article class="card">

          <span>
            Vencimento
          </span>

          <strong>
            ${dataBR(fatura.dueDate)}
          </strong>

        </article>


        <article class="card">

          <span>
            Compras encontradas
          </span>

          <strong>
            ${transacoes.length}
          </strong>

        </article>

      </div>


      <div class="panel">

        <div class="panel-head">

          <div>

            <h2>
              Compras da fatura
            </h2>

            <p>
              Total identificado:
              ${dinheiro(totalCompras)}
            </p>

          </div>

        </div>


        <div class="transactions">

          ${
            transacoes.length
              ? transacoes
                  .sort((a, b) => new Date(b.data) - new Date(a.data))
                  .map(
                    (transacao) => `

                      <div
                        class="transaction"
                      >

                        <div>

                          <div
                            class="desc"
                          >
                            ${escapar(transacao.descricao)}
                          </div>

                          <div
                            class="meta"
                          >
                            ${dataBR(transacao.data)}
                            ·
                            ${escapar(transacao.categoria)}
                          </div>

                        </div>

                        <div
                          class="amount expense"
                        >
                          - ${dinheiro(Math.abs(Number(transacao.valor)))}
                        </div>

                      </div>

                    `,
                  )
                  .join("")
              : `
                <div class="empty">
                  Nenhuma compra encontrada
                  para esta fatura.
                </div>
              `
          }

        </div>

      </div>

    `;
  }

  select.addEventListener("change", renderizarFatura);

  renderizarFatura();
}

// ==========================================
// CRIAR CAIXINHA
// ==========================================

function configurarFormularioCaixinha() {
  const formularioCaixinha = document.querySelector("#caixinhaForm");

  if (!formularioCaixinha) {
    return;
  }

  formularioCaixinha.addEventListener("submit", async (evento) => {
    evento.preventDefault();

    const nome = document.querySelector("#caixinhaNome").value.trim();

    const meta = Number(document.querySelector("#caixinhaMeta").value);

    const descricao = document.querySelector("#caixinhaDescricao").value.trim();

    if (!nome) {
      alert("Digite o nome da caixinha.");

      return;
    }

    if (!Number.isFinite(meta) || meta <= 0) {
      alert("Digite uma meta válida.");

      return;
    }

    try {
      await buscarDados("/api/caixinhas", {
        method: "POST",

        headers: {
          "Content-Type": "application/json",
        },

        body: JSON.stringify({
          nome,

          meta,

          saldo: 0,

          descricao,
        }),
      });

      alert("Caixinha criada com sucesso!");

      formularioCaixinha.reset();

      await carregarCaixinhas();
    } catch (erro) {
      console.error("Erro ao criar caixinha:", erro);

      alert("Erro ao criar caixinha: " + erro.message);
    }
  });
}

// ==========================================
// CARREGAR DADOS
// ==========================================

async function carregarDados(silencioso = false) {
  try {
    const connectionText = document.querySelector("#connectionText");

    if (connectionText) {
      connectionText.textContent = "Sincronizando...";
    }

    const inicio = document.querySelector("#startDate")?.value;

    const fim = document.querySelector("#endDate")?.value;

    const parametros = new URLSearchParams();

    if (inicio) {
      parametros.set("startDate", inicio);
    }

    if (fim) {
      const fimBusca = new Date(`${fim}T00:00:00`);

      fimBusca.setDate(fimBusca.getDate() + 1);

      parametros.set("endDate", fimBusca.toISOString().slice(0, 10));
    }

    const hoje = new Date();

    const inicioParcelamentos = new Date(hoje);

    inicioParcelamentos.setFullYear(inicioParcelamentos.getFullYear() - 5);

    const fimParcelamentos = new Date(hoje);

    fimParcelamentos.setMonth(fimParcelamentos.getMonth() + 24);

    const formatarData = (data) => data.toISOString().slice(0, 10);

    const parametrosParcelamentos = new URLSearchParams();

    parametrosParcelamentos.set("startDate", formatarData(inicioParcelamentos));

    parametrosParcelamentos.set("endDate", formatarData(fimParcelamentos));

    // Uma falha isolada do Pierre (especialmente get-bills/get-bill-summary)
    // não deve derrubar contas, transações ou caixinhas.
    const resultados = await Promise.allSettled([
      buscarDados("/api/accounts"),
      buscarDados(`/api/transactions?${parametros.toString()}`),
      buscarDados(`/api/installments?${parametrosParcelamentos.toString()}`),
      buscarDados("/api/bills"),
    ]);
    const [dadosContas, dadosTransacoes, dadosParcelamentos, dadosFaturas] =
      resultados.map(r => r.status === "fulfilled" ? r.value : null);
    if (resultados.every(r => r.status === "rejected")) {
      throw resultados[0].reason;
    }

    if (dadosContas) {
      state.contas = dadosContas.contas || [];
      state.cartoes = dadosContas.cartoes || [];
      state.investimentos = dadosContas.investimentos || [];
    }

    if (dadosTransacoes) state.transacoes = dadosTransacoes.transacoes || [];
    if (dadosParcelamentos) state.parcelamentos = dadosParcelamentos.compras || [];
    if (dadosFaturas) {
      state.faturas = dadosFaturas.faturas || [];
      const novos = Array.isArray(dadosFaturas.resumos) ? dadosFaturas.resumos : [];
      const idsNovos = new Set(novos.map(r => String(r.account_id || r.accountId || "")));
      const idsAtivos = new Set(state.cartoes.map(c => String(c.id)));
      const anteriores = (state.resumos || []).filter(r => {
        const id = String(r.account_id || r.accountId || "");
        return id && idsAtivos.has(id) && !idsNovos.has(id);
      });
      state.resumos = [...novos, ...anteriores.map(r => ({...r, desatualizado: true}))];
    } else {
      // Referência anterior, nunca computada como fatura atual.
      state.resumos = (state.resumos || []).map(r => ({...r, desatualizado: true}));
    }

    mostrarContas();

    mostrarCartoesEFaturas();

    // Avisa claramente que a fatura pode estar indisponível ou antiga.
    const avisosFaturas = dadosFaturas?.avisos || (
      dadosFaturas ? [] : ["A consulta de faturas falhou. Outras áreas continuam disponíveis; confira os valores no banco."]
    );
    const secaoCartoes = document.querySelector("#cartoes");
    if (secaoCartoes) {
      let aviso = secaoCartoes.querySelector("#faturasPierreWarning");
      if (avisosFaturas.length) {
        if (!aviso) {
          aviso = document.createElement("div");
          aviso.id = "faturasPierreWarning";
          aviso.className = "v3-note";
          aviso.setAttribute("role", "status");
          secaoCartoes.prepend(aviso);
        }
        aviso.textContent = "⚠️ Faturas: " + avisosFaturas.join(" ");
        aviso.style.display = "block";
      } else if (aviso) {
        aviso.style.display = "none";
      }
    }

    atualizarDashboard();

    mostrarTabela();

    mostrarContasFixas();

    mostrarParcelas();

    await carregarCaixinhas();

    const parcial = resultados.some(r => r.status === "rejected") || dadosFaturas?.parcial === true;
    if (connectionText) {
      connectionText.textContent =
        `${state.contas.length} contas · ` + `${state.cartoes.length} cartões` +
        (parcial ? " · atualização parcial" : "");
    }
    const nomesConsultas = ["Contas", "Transações", "Parcelamentos", "Faturas"];
    return { ok: true, parcial, consultasComFalha: resultados.flatMap((r, i) => r.status === "rejected" ? [nomesConsultas[i]] : []) };
  } catch (erro) {
    console.error("Erro ao carregar dados:", erro);

    const connectionText = document.querySelector("#connectionText");

    if (connectionText) {
      connectionText.textContent = "Erro na conexão";
    }

    if (!silencioso && erro.message !== "Sua sessão expirou. Faça login novamente.") {
      alert("Erro ao carregar os dados: " + erro.message);
    }
    return { ok: false, erro: erro.message };
  }
}

// ==========================================
// NAVEGAÇÃO
// ==========================================

function navegar(secao) {
  document.querySelectorAll(".section").forEach((elemento) => {
    elemento.classList.toggle("active", elemento.id === secao);
  });

  document.querySelectorAll(".nav-item").forEach((botao) => {
    botao.classList.toggle("active", botao.dataset.section === secao);
  });

  const titulos = {
    dashboard: "Dashboard",

    contas: "Contas",

    cartoes: "Cartões e faturas",

    transacoes: "Transações",

    parcelas: "Parcelamentos",

    fixas: "Contas fixas",

    planejamento: "Planejamento futuro",

    caixinhas: "Caixinhas",
  };

  const titulo = document.querySelector("#pageTitle");

  if (titulo) {
    titulo.textContent = titulos[secao] || "Dashboard";
  }
}

// ==========================================
// EVENTOS DO MENU
// ==========================================

function configurarNavegacao() {
  document.querySelectorAll(".nav-item").forEach((botao) => {
    botao.addEventListener("click", () => {
      navegar(botao.dataset.section);
    });
  });

  document.querySelectorAll("[data-go]").forEach((botao) => {
    botao.addEventListener("click", () => {
      navegar(botao.dataset.go);
    });
  });
}

// ==========================================
// SINCRONIZAR CAIXINHAS COM O PIERRE
// ==========================================

async function sincronizarCaixinhas() {
  try {
    return await buscarDados("/api/caixinhas/sincronizar", {
      method: "POST",

      headers: {
        "Content-Type": "application/json",
      },
    });
  } catch (erro) {
    console.error("Erro ao sincronizar caixinhas:", erro);

    throw erro;
  }
}

// ==========================================
// BOTÃO ATUALIZAR
// ==========================================

function configurarBotaoAtualizar() {
  const botaoAtualizar = document.querySelector("#refreshBtn");

  if (!botaoAtualizar) {
    return;
  }

  function exibirStatusAtualizacao(titulo, detalhes, tipo) {
    let painel = document.querySelector("#refreshStatusPanel");
    if (!painel) {
      painel = document.createElement("div");
      painel.id = "refreshStatusPanel";
      painel.className = "panel v3-note";
      painel.style.marginBottom = "16px";
      painel.style.padding = "14px";
      painel.setAttribute("role", "status");
      painel.setAttribute("aria-live", "polite");
      botaoAtualizar.closest(".topbar").after(painel);
    }
    painel.replaceChildren();
    painel.style.borderLeft = "3px solid " + (tipo === "erro" ? "#ef4444" : tipo === "aviso" ? "#f59e0b" : "#16a34a");
    const cabecalho = document.createElement("strong");
    cabecalho.textContent = titulo;
    painel.append(cabecalho);
    for (const linha of detalhes) {
      const texto = document.createElement("div");
      texto.textContent = linha;
      texto.style.marginTop = "4px";
      painel.append(texto);
    }
    const fechar = document.createElement("button");
    fechar.type = "button";
    fechar.className = "refresh";
    fechar.textContent = "Fechar";
    fechar.style.marginTop = "8px";
    fechar.addEventListener("click", () => { painel.hidden = true; });
    painel.append(fechar);
    painel.hidden = false;
  }

  botaoAtualizar.addEventListener("click", async () => {
    if (botaoAtualizar.disabled) return;
    try {
      botaoAtualizar.disabled = true;

      window.v4ForcarAtualizacao = true;

      botaoAtualizar.textContent = "↻ Sincronizando...";
      const painelAnterior = document.querySelector("#refreshStatusPanel");
      if (painelAnterior) painelAnterior.hidden = true;

      // Primeiro solicitar ao Pierre a atualização real do Open Finance.
      // Antes o botão só ignorava o cache local por 60 segundos.
      let resultadoPierre = null;
      let erroPierre = null;
      try {
        resultadoPierre = await buscarDados("/api/pierre/sincronizar", { method: "POST" });
      } catch (erro) {
        if (erro.message === "Sua sessão expirou. Faça login novamente.") throw erro;
        erroPierre = erro.message;
        console.warn("Atualização Pierre não concluída:", erro);
      }

      // A origem pode concluir a atualização depois da resposta ao POST.
      // Uma espera única antes da leitura reduz a chance de importar dados antigos.
      // Não dispara outro manual-update e não repete a gravação das caixinhas.
      if (resultadoPierre?.emAndamento > 0) {
        botaoAtualizar.textContent = "↻ Bancos processando...";
        await new Promise(resolve => setTimeout(resolve, 20000));
        botaoAtualizar.textContent = "↻ Consultando dados...";
      }

      let resultadoCaixinhas = null;
      let erroCaixinhas = null;
      try {
        resultadoCaixinhas = await sincronizarCaixinhas();
      } catch (erro) {
        if (erro.message === "Sua sessão expirou. Faça login novamente.") throw erro;
        erroCaixinhas = erro.message;
        console.warn("Caixinhas não sincronizadas:", erro);
      }
      const leitura = await carregarDados(true);
      if (leitura?.erro === "Sua sessão expirou. Faça login novamente.") return;

      const detalhes = [];
      if (resultadoPierre?.sucesso) {
        if (resultadoPierre.recente) detalhes.push("Pierre: usando o retorno da última solicitação, sem repetir o pedido aos bancos.");
        detalhes.push("Pierre: " + (resultadoPierre.atualizadas || 0) +
          " conexão(ões) atualizada(s), " + (resultadoPierre.emAndamento || 0) +
          " em processamento.");
        if (resultadoPierre.precisamAcao) {
          detalhes.push(resultadoPierre.precisamAcao +
            " conexão(ões) exigem ação no Pierre/Open Finance.");
        }
        if (resultadoPierre.falhas) {
          detalhes.push(resultadoPierre.falhas +
            " conexão(ões) apresentaram falha ou atualização parcial.");
        }
        const nomesStatus = {completed:"Atualizada",inProgress:"Em processamento",needsUserInput:"Exige ação",loginErrors:"Falha de autenticação",failed:"Falha",outdated:"Desatualizada",partialSuccess:"Atualização parcial"};
        for (const item of (resultadoPierre.conexoes || [])) {
          detalhes.push(item.banco + ": " + (nomesStatus[item.status] || item.status));
        }
        if (resultadoPierre.emAndamento || resultadoPierre.falhas || resultadoPierre.precisamAcao) {
          detalhes.push("Os números acima são do retorno da solicitação, não uma confirmação de conclusão. Consulte Conexões no Pierre para verificar pendências.");
        }
      } else {
        detalhes.push("Pierre: " + (erroPierre || "não foi possível confirmar a atualização."));
      }
      if (erroCaixinhas) {
        detalhes.push("Caixinhas: " + erroCaixinhas);
      } else if (resultadoCaixinhas) {
        const quantidade = resultadoCaixinhas.sincronizadas?.length || 0;
        detalhes.push("Caixinhas: " + quantidade + " nova(s) movimentação(ões) sincronizada(s).");
      }
      if (!leitura?.ok) detalhes.push("Consulta dos dados: " + (leitura?.erro || "não concluída."));
      else if (leitura.parcial) detalhes.push("Consulta parcial. " + (leitura.consultasComFalha.length ? "Falha em: " + leitura.consultasComFalha.join(", ") + "." : "Há informações de fatura ainda parciais."));
      const pendente = !resultadoPierre?.sucesso || resultadoPierre.recente || resultadoPierre.emAndamento > 0 || resultadoPierre.precisamAcao > 0 || resultadoPierre.falhas > 0 || !leitura?.ok || leitura.parcial || !!erroCaixinhas || !resultadoPierre.atualizadas;
      exibirStatusAtualizacao(!leitura?.ok ? "Não foi possível concluir a consulta" : pendente ? "Dados consultados — atualização bancária não totalmente confirmada" : "Atualização concluída", detalhes, !leitura?.ok ? "erro" : pendente ? "aviso" : "ok");
    } catch (erro) {
      console.error("Erro ao atualizar:", erro);

      if (erro.message !== "Sua sessão expirou. Faça login novamente.") {
        exibirStatusAtualizacao("Erro ao sincronizar", [erro.message], "erro");
      }
    } finally {
      window.v4ForcarAtualizacao = false;

      botaoAtualizar.disabled = false;

      botaoAtualizar.textContent = "↻ Atualizar";
    }
  });
}

// ==========================================
// FILTRO DE TRANSAÇÕES
// ==========================================

function configurarFiltro() {
  const botaoFiltro = document.querySelector("#filterBtn");

  if (!botaoFiltro) {
    return;
  }

  botaoFiltro.addEventListener("click", () => {
    carregarDados();
  });
}

// ==========================================
// CONTAS FIXAS - CARREGAR DO BANCO
// ==========================================

async function carregarContasFixas() {
  try {
    const dados = await buscarDados("/api/contas-fixas");

    state.contasFixas = dados.contas || [];

    mostrarContasFixas();

    mostrarParcelasForaCartao();

    atualizarDashboard();
  } catch (erro) {
    console.error("Erro ao carregar contas fixas:", erro);
  }
}

// ==========================================
// MIGRAR CONTAS FIXAS DO LOCALSTORAGE
// ==========================================

async function migrarContasFixas() {
  const contasLocais = JSON.parse(
    localStorage.getItem("fixedAccounts") || "[]",
  );

  if (!contasLocais.length) {
    return;
  }

  try {
    const dadosBanco = await buscarDados("/api/contas-fixas");

    const contasBanco = dadosBanco.contas || [];

    const idsBanco = new Set(contasBanco.map((conta) => String(conta.id)));

    const contasParaMigrar = contasLocais.filter(
      (conta) => !idsBanco.has(String(conta.id)),
    );

    if (!contasParaMigrar.length) {
      return;
    }

    for (const conta of contasParaMigrar) {
      await buscarDados("/api/contas-fixas", {
        method: "POST",

        headers: {
          "Content-Type": "application/json",
        },

        body: JSON.stringify({
          id: conta.id,

          name: conta.name,

          amount: Number(conta.amount || 0),

          day: Number(conta.day || 1),

          category: conta.category || "Outros",

          tipo: conta.tipo || "fixa",

          totalParcelas: conta.totalParcelas ?? null,

          parcelaAtual: conta.parcelaAtual ?? null,

          anoInicioParcela: conta.anoInicioParcela ?? null,

          mesInicioParcela: conta.mesInicioParcela ?? null,

          pagamentos: Array.isArray(conta.pagamentos) ? conta.pagamentos : [],

          finalizada: conta.finalizada === true,
        }),
      });
    }

    await carregarContasFixas();
  } catch (erro) {
    console.error("Erro ao migrar contas fixas:", erro);

    alert("Não foi possível migrar as contas fixas: " + erro.message);
  }
}

function pegarContasFixas() {
  return Array.isArray(state.contasFixas) ? state.contasFixas : [];
}

// ==========================================
// CONTAS FIXAS
// ==========================================

function configurarFormularioContaFixa() {
  const formulario = document.querySelector("#fixedForm");

  if (!formulario) {
    return;
  }

  const tipoConta = document.querySelector("#fixedType");

  const camposParcelas = document.querySelector("#installmentFields");

  const totalParcelas = document.querySelector("#fixedTotalInstallments");

  const parcelaAtual = document.querySelector("#fixedCurrentInstallment");

  // ==========================================
  // MOSTRAR / ESCONDER CAMPOS DE PARCELAS
  // ==========================================

  function atualizarCamposParcelas() {
    if (!tipoConta) {
      return;
    }

    const ehParcelada = tipoConta.value === "parcelada";

    if (camposParcelas) {
      camposParcelas.style.display = ehParcelada ? "block" : "none";
    }

    if (totalParcelas) {
      totalParcelas.required = ehParcelada;
    }

    if (parcelaAtual) {
      parcelaAtual.required = ehParcelada;
    }
  }

  if (tipoConta) {
    tipoConta.addEventListener("change", atualizarCamposParcelas);

    atualizarCamposParcelas();
  }

  // ==========================================
  // CADASTRAR CONTA
  // ==========================================

  formulario.addEventListener("submit", async (evento) => {
    evento.preventDefault();

    const nome = document.querySelector("#fixedName").value.trim();

    const valor = Number(document.querySelector("#fixedAmount").value);

    const dia = Number(document.querySelector("#fixedDay").value);

    const categoria = document.querySelector("#fixedCategory").value;

    const tipo = tipoConta ? tipoConta.value : "fixa";

    const quantidadeParcelas = Number(totalParcelas ? totalParcelas.value : 0);

    const numeroParcelaAtual = Number(parcelaAtual ? parcelaAtual.value : 1);

    // ==========================================
    // VALIDAÇÕES
    // ==========================================

    if (!nome) {
      alert("Digite o nome da conta.");

      return;
    }

    if (!Number.isFinite(valor) || valor <= 0) {
      alert("Digite um valor válido.");

      return;
    }

    if (!Number.isInteger(dia) || dia < 1 || dia > 31) {
      alert("Digite um dia de vencimento entre 1 e 31.");

      return;
    }

    if (tipo === "parcelada") {
      if (!Number.isInteger(quantidadeParcelas) || quantidadeParcelas < 1) {
        alert("Informe o total de parcelas.");

        return;
      }

      if (
        !Number.isInteger(numeroParcelaAtual) ||
        numeroParcelaAtual < 1 ||
        numeroParcelaAtual > quantidadeParcelas
      ) {
        alert("A parcela atual deve estar entre 1 e o total de parcelas.");

        return;
      }
    }

    // ==========================================
    // DEFINIR MÊS DE INÍCIO DA PARCELA
    // ==========================================

    // A conta começa no mês que está aberto
    // na tela de Contas fixas.
    const anoInicioParcela =
      mesContasFixas.getFullYear();

    const mesInicioParcela =
      mesContasFixas.getMonth();

    // ==========================================
    // CRIAR CONTA
    // ==========================================

    const conta = {
      id: crypto.randomUUID(),

      name: nome,

      amount: valor,

      day: dia,

      category: categoria,

      tipo: tipo,

      totalParcelas: tipo === "parcelada" ? quantidadeParcelas : null,

      parcelaAtual: tipo === "parcelada" ? numeroParcelaAtual : null,

      // ========================================
      // INÍCIO DA PARCELA
      // ========================================

      // Usamos os mesmos campos para registrar
      // o mês em que a conta começou.
      anoInicioParcela: anoInicioParcela,

      mesInicioParcela: mesInicioParcela,

      pagamentos: [],

      finalizada: false,
    };

    // ==========================================
    // SALVAR NO BANCO
    // ==========================================

    try {
      const resposta = await buscarDados("/api/contas-fixas", {
        method: "POST",

        headers: {
          "Content-Type": "application/json",
        },

        body: JSON.stringify(conta),
      });

      // Recarregar as contas do banco
      // para receber os dados já normalizados
      await carregarContasFixas();
    } catch (erro) {
      console.error("Erro ao salvar conta fixa:", erro);

      alert("Não foi possível adicionar a conta:\n\n" + erro.message);

      return;
    }

    // ==========================================
    // LIMPAR FORMULÁRIO
    // ==========================================

    formulario.reset();

    if (tipoConta) {
      tipoConta.value = "fixa";
    }

    if (camposParcelas) {
      camposParcelas.style.display = "none";
    }

    if (totalParcelas) {
      totalParcelas.required = false;

      totalParcelas.value = "";
    }

    if (parcelaAtual) {
      parcelaAtual.required = false;

      parcelaAtual.value = "1";
    }

    // ==========================================
    // ATUALIZAR LISTA
    // ==========================================

    mostrarContasFixas();

    alert(
      tipo === "parcelada"
        ? "Conta parcelada adicionada com sucesso!"
        : "Conta fixa adicionada com sucesso!",
    );
  });
}


// ==========================================
// PLANEJAMENTO FUTURO
// ==========================================

const CHAVE_PLANEJAMENTO =
  "meuFinanceiroPlanejamentoFuturo";

const CHAVE_RESERVA_INICIAL =
  "meuFinanceiroReservaInicialPlanejamento";

function carregarPlanejamentoFuturo() {
  try {
    const dados = JSON.parse(
      localStorage.getItem(
        CHAVE_PLANEJAMENTO,
      ) || "[]",
    );

    return Array.isArray(dados)
      ? dados
      : [];
  } catch {
    return [];
  }
}

function salvarPlanejamentoFuturo(itens) {
  localStorage.setItem(
    CHAVE_PLANEJAMENTO,
    JSON.stringify(itens),
  );
}

function obterReservaInicialPlanejamento() {
  return Number(
    localStorage.getItem(
      CHAVE_RESERVA_INICIAL,
    ) || 0,
  );
}

function salvarReservaInicialPlanejamento(valor) {
  localStorage.setItem(
    CHAVE_RESERVA_INICIAL,
    String(Number(valor || 0)),
  );
}

function mesParaData(valor) {
  if (!valor) {
    return null;
  }

  const [ano, mes] =
    valor.split("-").map(Number);

  if (!ano || !mes) {
    return null;
  }

  return new Date(
    ano,
    mes - 1,
    1,
  );
}

function chaveMes(data) {
  return (
    data.getFullYear() +
    "-" +
    String(
      data.getMonth() + 1,
    ).padStart(2, "0")
  );
}

function itemAtivoNoMes(
  item,
  dataMes,
) {
  const inicio =
    mesParaData(item.inicio);

  const fim =
    mesParaData(item.fim);

  if (!inicio) {
    return false;
  }

  const atual =
    new Date(
      dataMes.getFullYear(),
      dataMes.getMonth(),
      1,
    );

  if (atual < inicio) {
    return false;
  }

  if (
    fim &&
    atual > fim
  ) {
    return false;
  }

  if (
    item.recorrencia ===
    "unica"
  ) {
    return (
      chaveMes(atual) ===
      chaveMes(inicio)
    );
  }

  return true;
}

function obterMesInicialPlanejamento() {
  const campo =
    document.querySelector(
      "#planningReferenceMonth",
    );

  if (
    campo &&
    campo.value
  ) {
    const data =
      mesParaData(
        campo.value,
      );

    if (data) {
      return data;
    }
  }

  const hoje =
    new Date();

  return new Date(
    hoje.getFullYear(),
    hoje.getMonth(),
    1,
  );
}


// ==========================================
// CONFERÊNCIA DAS PARCELAS
// ==========================================

function verificarIntegridadeParcelasPlanejamento() {
  const avisos = [];

  (state.parcelamentos || []).forEach((compra) => {
    const parcelas = Array.isArray(compra.parcelas)
      ? compra.parcelas
      : [];

    let totalParcelas =
      Number(compra.totalParcelas || 0);

    parcelas.forEach((parcela) => {
      totalParcelas = Math.max(
        totalParcelas,
        Number(parcela.totalParcelas || 0),
      );
    });

    if (totalParcelas <= 1) {
      return;
    }

    const numeros = new Set(
      parcelas
        .map((parcela) =>
          Number(parcela.parcelaAtual || 0)
        )
        .filter((numero) => numero > 0)
    );

    const faltantes = [];

    for (
      let numero = 1;
      numero <= totalParcelas;
      numero++
    ) {
      if (!numeros.has(numero)) {
        faltantes.push(numero);
      }
    }

    if (faltantes.length) {
      avisos.push({
        tipo: "CARTAO",

        nome:
          compra.nome ||
          compra.descricao ||
          "Compra parcelada",

        mensagem:
          `Possível parcela faltando: ${faltantes.join(", ")} ` +
          `de ${totalParcelas}.`,
      });
    }
  });


  (state.contasFixas || [])
    .filter(
      (conta) =>
        String(conta.tipo || "").toLowerCase() ===
        "parcelada"
    )
    .forEach((conta) => {
      const atual =
        Number(conta.parcelaAtual || 0);

      const total =
        Number(conta.totalParcelas || 0);

      if (!total) {
        avisos.push({
          tipo: "MANUAL",
          nome: conta.name || "Parcela manual",
          mensagem: "Total de parcelas não informado.",
        });

        return;
      }

      if (
        !atual ||
        atual < 1 ||
        atual > total
      ) {
        avisos.push({
          tipo: "MANUAL",

          nome:
            conta.name ||
            "Parcela manual",

          mensagem:
            `Parcela atual inválida (${atual || 0}/${total}).`,
        });
      }

      if (
        conta.anoInicioParcela === null ||
        conta.anoInicioParcela === undefined ||
        conta.mesInicioParcela === null ||
        conta.mesInicioParcela === undefined
      ) {
        avisos.push({
          tipo: "MANUAL",

          nome:
            conta.name ||
            "Parcela manual",

          mensagem:
            "Data inicial da parcela não encontrada.",
        });
      }
    });

  return avisos;
}


function renderizarPlanejamentoFuturo() {
  const itens =
    carregarPlanejamentoFuturo();

  const lista =
    document.querySelector(
      "#planningList",
    );

  const tabela =
    document.querySelector(
      "#planningProjection",
    );

  const receitaElemento =
    document.querySelector(
      "#planningIncome",
    );

  const despesaElemento =
    document.querySelector(
      "#planningExpense",
    );

  const sobraElemento =
    document.querySelector(
      "#planningBalance",
    );

  const acumuladoElemento =
    document.querySelector(
      "#planningAccumulated",
    );

  const reservaElemento =
    document.querySelector(
      "#planningReserve",
    );

  const disponivelElemento =
    document.querySelector(
      "#planningAvailable",
    );

  const reservaProjetadaElemento =
    document.querySelector(
      "#planningReserveProjected",
    );

  const parcelasCartaoElemento =
    document.querySelector(
      "#planningCardInstallments",
    );

  const parcelasManuaisElemento =
    document.querySelector(
      "#planningManualInstallments",
    );

  const compromissosElemento =
    document.querySelector(
      "#planningCommittedTotal",
    );

  const compromissosLista =
    document.querySelector(
      "#planningCommitmentsList",
    );

  const avisosParcelasElemento =
    document.querySelector(
      "#planningInstallmentWarnings",
    );

  const inicio =
    obterMesInicialPlanejamento();

  let primeiraReceita = 0;
  let primeiraDespesa = 0;
  let primeiraReserva = 0;

  let primeiraParcelaCartao = 0;
  let primeiraParcelaManual = 0;
  let primeiroTotalCompromissos = 0;

  let primeirosCompromissos = [];

  let acumulado = 0;

  const reservaInicial =
    obterReservaInicialPlanejamento();

  let reservaProjetada =
    reservaInicial;

  const meses = [];

  for (
    let indice = 0;
    indice < 12;
    indice++
  ) {
    const data =
      new Date(
        inicio.getFullYear(),
        inicio.getMonth() + indice,
        1,
      );

    let receitas = 0;
    let despesas = 0;
    let reservas = 0;

    itens.forEach((item) => {
      if (
        !itemAtivoNoMes(
          item,
          data,
        )
      ) {
        return;
      }

      const valor =
        Number(item.valor || 0);

      if (
        item.tipo === "receita"
      ) {
        receitas += valor;
      } else if (
        item.tipo === "reserva"
      ) {
        reservas += valor;
      } else {
        despesas += valor;
      }
    });

    const mesAtualChave =
      chaveMes(data);

    const contasFixasMes =
      obterContasFixasRecorrentesDoMes(
        mesAtualChave,
      );

    const totalContasFixas =
      contasFixasMes.reduce(
        (total, item) =>
          total +
          Number(item.valor || 0),
        0,
      );

    const compromissos = [
      ...obterCompromissosReaisDoMes(
        mesAtualChave,
      ),
      ...contasFixasMes,
    ];

    const parcelasCartao =
      compromissos.filter(
        (item) =>
          item.origem === "CARTAO",
      );

    const parcelasManuais =
      compromissos.filter(
        (item) =>
          item.origem === "MANUAL",
      );

    const totalParcelasCartao =
      parcelasCartao.reduce(
        (total, item) =>
          total +
          Number(item.valor || 0),
        0,
      );

    const totalParcelasManuais =
      parcelasManuais.reduce(
        (total, item) =>
          total +
          Number(item.valor || 0),
        0,
      );

    const totalCompromissos =
      totalParcelasCartao +
      totalParcelasManuais +
      totalContasFixas;

    // As parcelas reais passam a fazer parte
    // das despesas do planejamento.
    despesas +=
      totalCompromissos;

    const saldo =
      receitas -
      despesas -
      reservas;

    acumulado += saldo;

    reservaProjetada +=
      reservas;

    if (indice === 0) {
      // Quadros do primeiro mês (antes ficavam sempre em R$ 0,00)
      primeiraParcelaCartao =
        totalParcelasCartao;

      primeiraParcelaManual =
        totalParcelasManuais;

      primeiroTotalCompromissos =
        totalCompromissos;

      primeirosCompromissos =
        [...compromissos];

      primeiraReceita =
        receitas;

      primeiraDespesa =
        despesas;

      primeiraReserva =
        reservas;
    }

    meses.push({
      data,
      receitas,
      despesas,
      reservas,
      saldo,
      acumulado,
      reservaProjetada,

      totalParcelasCartao,
      totalParcelasManuais,
      totalContasFixas,
      totalCompromissos,
      compromissos,
    });
  }

  if (receitaElemento) {
    receitaElemento.textContent =
      dinheiro(
        primeiraReceita,
      );
  }

  if (despesaElemento) {
    despesaElemento.textContent =
      dinheiro(
        primeiraDespesa,
      );
  }

  if (sobraElemento) {
    const sobra =
      primeiraReceita -
      primeiraDespesa;

    sobraElemento.textContent =
      dinheiro(sobra);

    sobraElemento.classList.toggle(
      "income",
      sobra >= 0,
    );

    sobraElemento.classList.toggle(
      "expense",
      sobra < 0,
    );
  }

  if (reservaElemento) {
    reservaElemento.textContent =
      dinheiro(primeiraReserva);
  }

  if (disponivelElemento) {
    const livre =
      primeiraReceita -
      primeiraDespesa -
      primeiraReserva;

    disponivelElemento.textContent =
      dinheiro(livre);

    disponivelElemento.classList.toggle(
      "income",
      livre >= 0,
    );

    disponivelElemento.classList.toggle(
      "expense",
      livre < 0,
    );
  }

  if (reservaProjetadaElemento) {
    reservaProjetadaElemento.textContent =
      dinheiro(reservaProjetada);
  }

  if (acumuladoElemento) {
    acumuladoElemento.textContent =
      dinheiro(acumulado);

    acumuladoElemento.classList.toggle(
      "income",
      acumulado >= 0,
    );

    acumuladoElemento.classList.toggle(
      "expense",
      acumulado < 0,
    );
  }

  if (parcelasCartaoElemento) {
    parcelasCartaoElemento.textContent =
      dinheiro(
        primeiraParcelaCartao,
      );
  }

  const contasFixasPlanejamentoElemento =
    document.querySelector(
      "#planningFixedBills",
    );

  if (contasFixasPlanejamentoElemento) {
    contasFixasPlanejamentoElemento.textContent =
      dinheiro(
        meses[0]?.totalContasFixas || 0,
      );
  }

  if (parcelasManuaisElemento) {
    parcelasManuaisElemento.textContent =
      dinheiro(
        primeiraParcelaManual,
      );
  }

  if (compromissosElemento) {
    compromissosElemento.textContent =
      dinheiro(
        primeiroTotalCompromissos,
      );
  }

  if (compromissosLista) {
    if (!primeirosCompromissos.length) {
      compromissosLista.innerHTML = `
        <div class="empty">
          Nenhuma parcela ou conta fixa encontrada para este mês.
        </div>
      `;
    } else {
      compromissosLista.innerHTML =
        primeirosCompromissos
          .sort(
            (a, b) =>
              new Date(a.vencimento) -
              new Date(b.vencimento),
          )
          .map((item) => {
            const origem =
              item.origem === "CARTAO"
                ? "💳 Cartão"
                : item.origem === "FIXA"
                  ? "🔁 Conta fixa"
                  : "📝 Manual";

            const parcela =
              item.origem === "FIXA"
                ? "todo mês"
                : item.totalParcelas
                  ? `Parcela ${item.parcelaAtual}/${item.totalParcelas}`
                  : "Parcela —";

            return `
              <div class="planning-commitment-item">

                <div>

                  <strong>
                    ${escapar(item.nome)}
                  </strong>

                  <small>
                    ${origem}
                    ·
                    ${escapar(item.conta || "")}
                    ·
                    ${parcela}
                  </small>

                </div>

                <div>

                  <strong class="expense">
                    ${dinheiro(item.valor)}
                  </strong>

                  <small>
                    ${dataBR(item.vencimento)}
                  </small>

                </div>

              </div>
            `;
          })
          .join("");
    }
  }

  if (avisosParcelasElemento) {
    const avisos =
      verificarIntegridadeParcelasPlanejamento();

    if (!avisos.length) {
      avisosParcelasElemento.innerHTML = `
        <div class="planning-check-ok">
          ✅ Conferência das parcelas:
          nenhuma inconsistência encontrada.
        </div>
      `;
    } else {
      avisosParcelasElemento.innerHTML = `
        <div class="planning-check-warning">

          <strong>
            ⚠️ Conferência de parcelas
          </strong>

          ${avisos
            .map(
              (aviso) => `
                <div>
                  ${escapar(aviso.nome)}:
                  ${escapar(aviso.mensagem)}
                </div>
              `,
            )
            .join("")}

        </div>
      `;
    }
  }

  if (lista) {
    if (!itens.length) {
      lista.innerHTML = `
        <div class="empty">
          Nenhum item de planejamento cadastrado.
        </div>
      `;
    } else {
      lista.innerHTML =
        itens
          .map((item) => {
            const recorrencia =
              item.recorrencia === "unica"
                ? "Uma vez"
                : "Mensal";

            return `
              <div class="planning-item">

                <div>
                  <strong>
                    ${escapar(item.nome)}
                  </strong>

                  <small>
                    ${escapar(item.categoria || "Outros")}
                    ·
                    ${recorrencia}
                    ·
                    início ${item.inicio}
                    ${
                      item.fim
                        ? ` · até ${item.fim}`
                        : ""
                    }
                  </small>
                </div>

                <div class="planning-item-value">

                  <strong
                    class="${
                      item.tipo === "receita"
                        ? "income"
                        : item.tipo === "reserva"
                          ? "internal"
                          : "expense"
                    }"
                  >
                    ${
                      item.tipo === "receita"
                        ? "+"
                        : item.tipo === "reserva"
                          ? "↗"
                          : "-"
                    }
                    ${dinheiro(item.valor)}
                  </strong>

                  <button
                    type="button"
                    class="delete-btn"
                    data-delete-planning="${item.id}"
                  >
                    Excluir
                  </button>

                </div>

              </div>
            `;
          })
          .join("");

      lista
        .querySelectorAll(
          "[data-delete-planning]",
        )
        .forEach((botao) => {
          botao.addEventListener(
            "click",
            () => {
              const id =
                botao.dataset
                  .deletePlanning;

              const atuais =
                carregarPlanejamentoFuturo();

              const novos =
                atuais.filter(
                  (item) =>
                    String(item.id) !==
                    String(id),
                );

              salvarPlanejamentoFuturo(
                novos,
              );

              renderizarPlanejamentoFuturo();
            },
          );
        });
    }
  }

  if (tabela) {
    tabela.innerHTML = `
      <table>

        <thead>
          <tr>
            <th>Mês</th>
            <th>Receitas</th>
            <th>Despesas</th>
            <th>Parcelas reais</th>
            <th>Detalhamento</th>
            <th>Reservas</th>
            <th>Livre</th>
            <th>Reserva acumulada</th>
            <th>Acumulado livre</th>
          </tr>
        </thead>

        <tbody>

          ${meses
            .map((mes) => {
              const titulo =
                mes.data
                  .toLocaleDateString(
                    "pt-BR",
                    {
                      month: "long",
                      year: "numeric",
                    },
                  );

              return `
                <tr>

                  <td>
                    ${
                      titulo
                        .charAt(0)
                        .toUpperCase() +
                      titulo.slice(1)
                    }
                  </td>

                  <td class="income">
                    ${dinheiro(mes.receitas)}
                  </td>

                  <td class="expense">
                    ${dinheiro(mes.despesas)}
                  </td>

                  <td class="expense">
                    ${dinheiro(mes.totalCompromissos)}
                  </td>

                  <td>
                    ${mes.compromissos.length ? `
                      <details class="planning-month-details">
                        <summary>Ver parcelas (${mes.compromissos.length})</summary>
                        <div class="planning-month-items">
                          ${mes.compromissos.map((item) => {
                            const atual = Number(item.parcelaAtual || 0);
                            const total = Number(item.totalParcelas || 0);
                            const progresso = atual > 0 && total > 0 ? `Parcela ${atual} de ${total} · ${Math.max(0,total-atual)} restantes` : "Parcela não identificada";
                            return `
                              <div class="planning-month-item">
                                <strong>${escapar(item.nome || "Compra sem descrição")}</strong>
                                <small>${escapar(item.origem === "CARTAO" ? "Cartão" : "Manual")} · ${escapar(item.conta || "Cartão não identificado")}</small>
                                <small>${escapar(progresso)}</small>
                                <small>Vencimento: ${escapar(dataBR(item.vencimento))}</small>
                                <strong class="expense">${dinheiro(item.valor)}</strong>
                              </div>`;
                          }).join("")}
                        </div>
                      </details>` : "Sem parcelas"}
                  </td>

                  <td class="internal">
                    ${dinheiro(mes.reservas)}
                  </td>

                  <td
                    class="${
                      mes.saldo >= 0
                        ? "income"
                        : "expense"
                    }"
                  >
                    ${dinheiro(mes.saldo)}
                  </td>

                  <td class="internal">
                    ${dinheiro(mes.reservaProjetada)}
                  </td>

                  <td
                    class="${
                      mes.acumulado >= 0
                        ? "income"
                        : "expense"
                    }"
                  >
                    ${dinheiro(mes.acumulado)}
                  </td>

                </tr>
              `;
            })
            .join("")}

        </tbody>

      </table>
    `;
  }
}


// ==========================================
// COMPROMISSOS REAIS DO PLANEJAMENTO
// ==========================================

function obterMesChave(data) {
  const d = new Date(data);

  if (Number.isNaN(d.getTime())) {
    return null;
  }

  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function obterParcelasCartaoDoMes(mesChave) {
  const itens = [];

  (state.parcelamentos || []).forEach((compra) => {
    const parcelas = Array.isArray(compra.parcelas)
      ? compra.parcelas
      : [];

    parcelas.forEach((parcela) => {
      const vencimento =
        parcela.vencimento ||
        parcela.dueDate;

      if (!vencimento) {
        return;
      }

      const mes = String(vencimento).substring(0, 7);

      if (mes !== mesChave) {
        return;
      }

      const status = String(
        parcela.status || ""
      ).toUpperCase();

      if (
        ["POSTED", "PAID", "SETTLED"].includes(status)
      ) {
        return;
      }

      itens.push({
        id:
          parcela.id ||
          `${compra.id}-${mes}-${parcela.parcelaAtual || ""}`,

        origem: "CARTAO",

        nome:
          compra.nome ||
          compra.descricao ||
          "Compra parcelada",

        valor: Math.abs(
          Number(parcela.valor || 0)
        ),

        parcelaAtual:
          Number(parcela.parcelaAtual || 0),

        totalParcelas:
          Number(
            parcela.totalParcelas ||
            compra.totalParcelas ||
            0
          ),

        conta:
          compra.cartaoNome ||
          compra.banco ||
          "Cartão",

        vencimento,
      });
    });
  });

  return itens;
}

function obterParcelasManuaisDoMes(mesChave) {
  const itens = [];

  (state.contasFixas || []).forEach((conta) => {
    const tipo = String(
      conta.tipo || ""
    ).toLowerCase();

    if (tipo !== "parcelada") {
      return;
    }

    const totalParcelas =
      Number(conta.totalParcelas || 0);

    const parcelaInicial =
      Number(conta.parcelaAtual || 1);

    const anoInicio =
      Number(conta.anoInicioParcela);

    const mesInicio =
      Number(conta.mesInicioParcela);

    if (
      !totalParcelas ||
      !anoInicio ||
      !Number.isFinite(mesInicio)
    ) {
      return;
    }

    const [anoAlvo, mesAlvoNumero] =
      mesChave.split("-").map(Number);

    const mesAlvo = mesAlvoNumero - 1;

    const diferencaMeses =
      (anoAlvo - anoInicio) * 12 +
      (mesAlvo - mesInicio);

    const parcelaDoMes =
      parcelaInicial + diferencaMeses;

    if (
      parcelaDoMes < parcelaInicial ||
      parcelaDoMes > totalParcelas
    ) {
      return;
    }

    itens.push({
      id:
        conta.id ||
        `${conta.name}-${mesChave}`,

      origem: "MANUAL",

      nome:
        conta.name ||
        "Conta parcelada",

      valor:
        Math.abs(
          Number(conta.amount || 0)
        ),

      parcelaAtual:
        parcelaDoMes,

      totalParcelas,

      conta:
        conta.category ||
        "Manual",

      vencimento: `${mesChave}-${String(
        Number(conta.day || 1)
      ).padStart(2, "0")}`,
    });
  });

  return itens;
}

// Contas fixas que se repetem todo mês (aluguel, luz, faculdade, MEI...).
// As parceladas ficam em obterParcelasManuaisDoMes.
function obterContasFixasRecorrentesDoMes(mesChave) {
  return (state.contasFixas || [])
    .filter((conta) => {
      const tipo = String(conta.tipo || "fixa").toLowerCase();
      const parcelada = tipo === "parcelada" || Number(conta.totalParcelas || 0) > 0;
      return !parcelada && conta.ativo !== false && conta.finalizada !== true;
    })
    .map((conta) => ({
      id: conta.id || `${conta.name}-${mesChave}`,
      origem: "FIXA",
      nome: conta.name || "Conta fixa",
      valor: Math.abs(Number(conta.amount || 0)),
      conta: conta.category || "Conta fixa",
      vencimento: `${mesChave}-${String(Math.min(Number(conta.day || 1), 28)).padStart(2, "0")}`,
    }));
}

function obterCompromissosReaisDoMes(mesChave) {
  const cartao =
    obterParcelasCartaoDoMes(mesChave);

  const manuais =
    obterParcelasManuaisDoMes(mesChave);

  return [
    ...cartao,
    ...manuais,
  ];
}

function obterTotalCompromissosReaisDoMes(mesChave) {
  return obterCompromissosReaisDoMes(
    mesChave
  ).reduce(
    (total, item) =>
      total + Number(item.valor || 0),
    0,
  );
}


function configurarPlanejamentoFuturo() {
  const formulario =
    document.querySelector(
      "#planningForm",
    );

  const referencia =
    document.querySelector(
      "#planningReferenceMonth",
    );

  const inicio =
    document.querySelector(
      "#planningStartMonth",
    );

  const reservaInicialCampo =
    document.querySelector(
      "#planningInitialReserve",
    );

  if (reservaInicialCampo) {
    reservaInicialCampo.value =
      obterReservaInicialPlanejamento() || "";

    if (
      !reservaInicialCampo.dataset
        .reserveReady
    ) {
      reservaInicialCampo.dataset
        .reserveReady = "1";

      reservaInicialCampo.addEventListener(
        "input",
        () => {
          const valor =
            Number(
              reservaInicialCampo.value || 0,
            );

          salvarReservaInicialPlanejamento(
            valor,
          );

          renderizarPlanejamentoFuturo();
        },
      );
    }
  }

  if (
    referencia &&
    !referencia.value
  ) {
    const hoje =
      new Date();

    referencia.value =
      chaveMes(hoje);
  }

  if (
    inicio &&
    !inicio.value
  ) {
    const hoje =
      new Date();

    inicio.value =
      chaveMes(hoje);
  }

  if (
    referencia &&
    !referencia.dataset
      .planningReady
  ) {
    referencia.dataset.planningReady =
      "1";

    referencia.addEventListener(
      "change",
      renderizarPlanejamentoFuturo,
    );
  }

  if (
    formulario &&
    !formulario.dataset
      .planningReady
  ) {
    formulario.dataset.planningReady =
      "1";

    formulario.addEventListener(
      "submit",
      (evento) => {
        evento.preventDefault();

        const nome =
          document.querySelector(
            "#planningName",
          )?.value.trim();

        const tipo =
          document.querySelector(
            "#planningType",
          )?.value;

        const valor =
          Number(
            document.querySelector(
              "#planningAmount",
            )?.value,
          );

        const categoria =
          document.querySelector(
            "#planningCategory",
          )?.value.trim();

        const recorrencia =
          document.querySelector(
            "#planningRecurrence",
          )?.value;

        const mesInicio =
          document.querySelector(
            "#planningStartMonth",
          )?.value;

        const mesFim =
          document.querySelector(
            "#planningEndMonth",
          )?.value;

        if (!nome) {
          alert(
            "Digite o nome da receita ou despesa.",
          );

          return;
        }

        if (
          !Number.isFinite(valor) ||
          valor <= 0
        ) {
          alert(
            "Digite um valor válido.",
          );

          return;
        }

        if (!mesInicio) {
          alert(
            "Informe o mês de início.",
          );

          return;
        }

        const itens =
          carregarPlanejamentoFuturo();

        itens.push({
          id:
            crypto.randomUUID(),

          nome,
          tipo,
          valor,

          categoria:
            categoria ||
            "Outros",

          recorrencia:
            recorrencia ||
            "mensal",

          inicio:
            mesInicio,

          fim:
            mesFim || "",
        });

        salvarPlanejamentoFuturo(
          itens,
        );

        formulario.reset();

        const hoje =
          new Date();

        document.querySelector(
          "#planningStartMonth",
        ).value =
          chaveMes(hoje);

        renderizarPlanejamentoFuturo();
      },
    );
  }

  renderizarPlanejamentoFuturo();
}


// ==========================================
// DATAS PADRÃO
// ==========================================

function configurarDatas() {
  const fim = new Date();

  const inicio = new Date(fim);

  inicio.setMonth(inicio.getMonth() - 8);

  const formatar = (data) => data.toISOString().slice(0, 10);

  const campoInicio = document.querySelector("#startDate");

  const campoFim = document.querySelector("#endDate");

  if (campoInicio) {
    campoInicio.value = formatar(inicio);
  }

  if (campoFim) {
    campoFim.value = formatar(fim);
  }
}

// ==========================================
// INICIAR APLICAÇÃO
// ==========================================

// iniciarAplicacao roda a cada login (sem recarregar a página). Os eventos
// só podem ser registrados uma vez, senão cada envio de formulário dispara
// várias vezes e duplica lançamentos.
let eventosDaAplicacaoConfigurados = false;

async function iniciarAplicacao() {
  configurarDatas();

  mostrarContasFixas();

  if (!eventosDaAplicacaoConfigurados) {
    eventosDaAplicacaoConfigurados = true;

    configurarNavegacao();

    configurarBotaoAtualizar();

    configurarFiltro();

    configurarFormularioContaFixa();
    configurarNavegacaoContasFixas();

    configurarPlanejamentoFuturo();

    configurarFormularioCaixinha();

    configurarCardTotalCaixinhas();
  }

  // Estas buscas não dependem uma da outra: vão juntas (mais rápido)
  await Promise.all([
    carregarAgrupamentoCartoes(),
    sincronizarClassificacoesFinanceiras(),
    carregarCompetenciasTransacoes(),
    carregarOrigensEntradas(),
  ]);

  await carregarDados();

  //await migrarContasFixas();

  await carregarContasFixas();

  // Agora que parcelas do Pierre e contas
  // manuais já foram carregadas, recalcular
  // o planejamento.
  renderizarPlanejamentoFuturo();
}

// ==========================================
// INICIALIZAÇÃO PRINCIPAL
// ==========================================

async function iniciarSistema() {
  // Primeiro escondemos o sistema.
  mostrarLogin();

  // Recupera o token salvo.
  carregarTokenSalvo();

  // Verifica se existe uma sessão válida.
  const autenticado = await verificarSessao();

  if (!autenticado) {
    mostrarLogin();

    const email = document.querySelector("#loginEmail");

    if (email) {
      email.focus();
    }

    return;
  }

  // Sessão válida.
  mostrarAplicacao();

  await iniciarAplicacao();
}

// ==========================================
// INICIALIZAÇÃO
// ==========================================

document.addEventListener("DOMContentLoaded", async () => {
  configurarLogin();

  configurarLogout();

  await iniciarSistema();
});

// ==========================================
// COMPRAS PARCELADAS
// ==========================================

function mostrarParcelas() {
  const lista = document.querySelector("#parcelasLista");
  const filtroConta = document.querySelector("#parcelasFiltroConta");
  const filtroMes = document.querySelector("#parcelasFiltroMes");

  const elementoAndamento = document.querySelector("#parcelasEmAndamento");
  const elementoValorTotal = document.querySelector("#parcelasValorTotal");
  const elementoJaPago = document.querySelector("#parcelasJaPago");
  const elementoRestante = document.querySelector("#parcelasRestante");
  const elementoProgresso = document.querySelector("#parcelasProgresso");
  const elementoProgressoTexto = document.querySelector(
    "#parcelasProgressoTexto",
  );
  const elementoUltimaData = document.querySelector("#parcelasUltimaData");

  if (!lista) {
    return;
  }

  function parcelaEstaPaga(parcela) {
    if (parcela.projetada) return false;
    if (typeof parcela.paga === "boolean") return parcela.paga;
    return ["POSTED", "PAID", "SETTLED"].includes(String(parcela.status || "").toUpperCase());
  }

  const compras = Array.isArray(state.parcelamentos) ? state.parcelamentos : [];

  const cartoes = Array.isArray(state.cartoes) ? state.cartoes : [];

  const transacoes = Array.isArray(state.transacoes) ? state.transacoes : [];

  // ==========================================
  // NORMALIZAR TEXTO
  // ==========================================

  function normalizarTexto(valor) {
    return String(valor || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/\d+\s*\/\s*\d+/g, "")
      .replace(/[^a-zA-Z0-9]+/g, " ")
      .toLowerCase()
      .trim();
  }

  // ==========================================
  // ENCONTRAR TRANSAÇÃO REAL
  // PARA PARCELAMENTOS MAL FORMADOS
  // ==========================================

  function encontrarTransacaoParcelada(compra, parcela) {
    const nome = normalizarTexto(
      compra.nome || compra.descricao || parcela?.descricao || "",
    );

    if (!nome) {
      return null;
    }

    const candidatos = transacoes
      .filter((transacao) => {
        const descricao = normalizarTexto(transacao.descricao);

        if (!descricao) {
          return false;
        }

        const corresponde =
          descricao.includes(nome) || nome.includes(descricao);

        if (!corresponde) {
          return false;
        }

        if (compra.dataCompra && transacao.data) {
          const dataCompra = new Date(compra.dataCompra);

          const dataTransacao = new Date(transacao.data);

          const diferenca =
            Math.abs(dataCompra - dataTransacao) / (1000 * 60 * 60 * 24);

          if (diferenca > 10) {
            return false;
          }
        }

        return true;
      })
      .sort((a, b) => {
        const aDescricao = String(a.descricao || "");

        const bDescricao = String(b.descricao || "");

        const aTemParcela = /\b\d+\s*\/\s*\d+\b/.test(aDescricao);

        const bTemParcela = /\b\d+\s*\/\s*\d+\b/.test(bDescricao);

        if (aTemParcela !== bTemParcela) {
          return aTemParcela ? -1 : 1;
        }

        if (compra.dataCompra && a.data && b.data) {
          const dataCompra = new Date(compra.dataCompra);

          const distanciaA = Math.abs(dataCompra - new Date(a.data));

          const distanciaB = Math.abs(dataCompra - new Date(b.data));

          return distanciaA - distanciaB;
        }

        return 0;
      });

    return candidatos[0] || null;
  }

  // ==========================================
  // NORMALIZAR COMPRAS
  // ==========================================

  const comprasNormalizadas = compras.map((compra, index) => {
    let parcelas = Array.isArray(compra.parcelas) ? [...compra.parcelas] : [];

    parcelas = parcelas
      .map((parcela) => ({
        ...parcela,

        valor: Number(parcela.valor || 0),

        parcelaAtual: Number(
          parcela.parcelaAtual || parcela.installmentNumber || 0,
        ),

        totalParcelas: Number(
          parcela.totalParcelas || parcela.totalInstallments || 0,
        ),

        status: String(parcela.status || "PENDING").toUpperCase(),

        vencimento: parcela.vencimento || parcela.dueDate || null,
      }))
      .sort((a, b) => a.parcelaAtual - b.parcelaAtual);

    // ========================================
    // CORREÇÃO DE PARCELAMENTO MAL FORMADO
    // ========================================

    const primeiraParcela = parcelas[0];

    const parcelamentoInvalido =
      parcelas.length === 0 ||
      (parcelas.length === 1 &&
        (primeiraParcela?.totalParcelas <= 1 ||
          primeiraParcela?.parcelaAtual <= 0 ||
          primeiraParcela?.valor === 0));

    if (parcelamentoInvalido) {
      const transacao = encontrarTransacaoParcelada(compra, primeiraParcela);

      if (transacao) {
        const descricao = String(transacao.descricao || "");

        const match = descricao.match(/(\d+)\s*\/\s*(\d+)/);

        if (match) {
          const numeroAtual = Number(match[1]);

          const total = Number(match[2]);

          parcelas = [
            {
              descricao,

              valor: Math.abs(Number(transacao.valor || 0)),

              parcelaAtual: numeroAtual,

              totalParcelas: total,

              vencimento: transacao.data || null,

              status: String(transacao.status || "PENDING").toUpperCase(),

              categoria: transacao.categoria || null,
            },
          ];
        }
      }
    }

    // ========================================
    // TOTAL DE PARCELAS
    // ========================================

    const totalParcelas = Math.max(
      Number(compra.totalParcelas || 0),

      ...parcelas.map((parcela) => Number(parcela.totalParcelas || 0)),
    );

    // ========================================
    // VALOR TOTAL
    // ========================================

    const somaParcelas = parcelas.reduce(
      (total, parcela) => total + Math.abs(Number(parcela.valor || 0)),
      0,
    );

    const valorInformado = Number(compra.valorTotal || 0);

    /*
     * Se temos valores reais das parcelas,
     * damos prioridade a eles.
     *
     * Isso preserva:
     * 1ª parcela = R$ 803,03
     * próximas = R$ 300 e pouco
     */
    const valorTotal = somaParcelas > 0 ? somaParcelas : valorInformado;

    // ========================================
    // PARCELAS PAGAS
    // ========================================

    const valorJaPago = parcelas.reduce((total, parcela) => {
      if (parcelaEstaPaga(parcela)) {
        return total + Math.abs(Number(parcela.valor || 0));
      }

      return total;
    }, 0);

    // ========================================
    // PARCELA ATUAL
    // ========================================

    const parcelaAtual = Number(
      parcelas.find(parcela => !parcelaEstaPaga(parcela))?.parcelaAtual ||
      parcelas.at(-1)?.parcelaAtual || 0,
    );

    const finalizada = totalParcelas > 0 &&
      parcelas.length === totalParcelas && parcelas.every(parcelaEstaPaga);

    // ========================================
    // CARTÃO
    // ========================================

    let cartaoId =
      compra.cartaoId || compra.accountId || compra.account_id || "";

    let cartaoNome = compra.cartaoNome || compra.cartao || "";

    let banco = compra.banco || "";

    // Se o backend encontrou o cartão,
    // usamos ele.
    const cartaoEncontrado = cartoes.find(
      (cartao) => String(cartao.id) === String(cartaoId),
    );

    if (cartaoEncontrado) {
      cartaoNome =
        cartaoEncontrado.nome || cartaoEncontrado.banco || cartaoNome;

      banco = cartaoEncontrado.banco || banco;
    }

    // ========================================
    // TENTAR DESCOBRIR CARTÃO PELA TRANSAÇÃO
    // ========================================

    if (!cartaoId || !cartaoNome) {
      const transacao = encontrarTransacaoParcelada(compra, parcelas[0]);

      if (transacao) {
        const nomeConta = normalizarTexto(transacao.conta);

        const cartaoDaTransacao = cartoes.find((cartao) => {
          const nomeCartao = normalizarTexto(cartao.nome);

          const bancoCartao = normalizarTexto(cartao.banco);

          return nomeConta === nomeCartao || nomeConta === bancoCartao;
        });

        if (cartaoDaTransacao) {
          cartaoId = cartaoDaTransacao.id;

          cartaoNome = cartaoDaTransacao.nome || cartaoDaTransacao.banco;

          banco = cartaoDaTransacao.banco;
        }
      }
    }

    const valorRestante = Math.max(valorTotal - valorJaPago, 0);

    return {
      ...compra,

      _id: compra.id || `${index}`,

      nome: compra.nome || compra.descricao || "Compra parcelada",

      cartaoId,

      cartaoNome: cartaoNome || "Cartão",

      banco,

      parcelas,

      totalParcelas,

      valorTotal,

      valorJaPago,

      valorRestante,

      parcelaAtual,

      finalizada,
    };
  });

  // ==========================================
  // FILTRO DE CARTÕES
  // ==========================================

  if (filtroConta) {
    const valorAtual = filtroConta.value || "TODAS";

    filtroConta.innerHTML = `
      <option value="TODAS">
        Todos os cartões
      </option>

      ${cartoes
        .map(
          (cartao) => `
            <option value="${escapar(cartao.id)}">
              ${escapar(cartao.nome || cartao.banco || "Cartão")}
            </option>
          `,
        )
        .join("")}
    `;

    if (
      [...filtroConta.options].some((option) => option.value === valorAtual)
    ) {
      filtroConta.value = valorAtual;
    }
  }

  // ==========================================
  // FILTRO DE MESES
  // ==========================================

  if (filtroMes) {
    const valorAtual = filtroMes.value || "TODOS";

    const meses = new Set();

    comprasNormalizadas.forEach((compra) => {
      compra.parcelas.forEach((parcela) => {
        const vencimento = parcela.vencimento || parcela.dueDate;

        if (vencimento) {
          const mes = String(vencimento).substring(0, 7);

          if (/^\d{4}-\d{2}$/.test(mes)) {
            meses.add(mes);
          }
        }
      });
    });

    const hoje = new Date();

    const inicio = new Date(hoje.getFullYear(), hoje.getMonth() - 12, 1);

    for (let i = 0; i < 37; i++) {
      const ano = inicio.getFullYear();

      const mes = String(inicio.getMonth() + 1).padStart(2, "0");

      meses.add(`${ano}-${mes}`);

      inicio.setMonth(inicio.getMonth() + 1);
    }

    const mesesOrdenados = [...meses].sort();

    filtroMes.innerHTML = `
      <option value="TODOS">
        Todos os meses
      </option>

      ${mesesOrdenados
        .map((mes) => {
          const [ano, numeroMes] = mes.split("-");

          const nomeMes = new Date(
            Number(ano),
            Number(numeroMes) - 1,
            1,
          ).toLocaleDateString("pt-BR", {
            month: "long",
            year: "numeric",
          });

          return `
            <option value="${mes}">
              ${nomeMes.charAt(0).toUpperCase() + nomeMes.slice(1)}
            </option>
          `;
        })
        .join("")}
    `;

    if ([...filtroMes.options].some((option) => option.value === valorAtual)) {
      filtroMes.value = valorAtual;
    } else {
      filtroMes.value = "TODOS";
    }
  }

  // ==========================================
  // FILTROS SELECIONADOS
  // ==========================================

  const contaSelecionada = filtroConta?.value || "TODAS";

  const mesSelecionado = filtroMes?.value || "TODOS";

  // ==========================================
  // APLICAÇÃO DOS FILTROS
  // ==========================================

  let comprasFiltradas = comprasNormalizadas.filter((compra) => {
    // --------------------------------------
    // CARTÃO
    // --------------------------------------

    if (
      contaSelecionada !== "TODAS" &&
      String(compra.cartaoId) !== String(contaSelecionada)
    ) {
      return false;
    }

    // --------------------------------------
    // MÊS
    // --------------------------------------

    if (mesSelecionado !== "TODOS") {
      const possuiParcela = compra.parcelas.some((parcela) => {
        const vencimento = parcela.vencimento || parcela.dueDate;

        return (
          vencimento && String(vencimento).substring(0, 7) === mesSelecionado
        );
      });

      if (!possuiParcela) {
        return false;
      }
    }

    return true;
  });

  // Ordenação apenas visual: não altera parcelas nem cálculos.
  const ordenacao = document.querySelector("#parcelasOrdenacao")?.value || "VALOR_DESC";
  const obterRestantes = (compra) => {
    const parcelas = compra.parcelas || [];
    const noMes = mesSelecionado === "TODOS" ? null : parcelas.find((p) =>
      String(p.vencimento || p.dueDate || "").substring(0, 7) === mesSelecionado
    );
    if (noMes) {
      const total = Number(noMes.totalParcelas || compra.totalParcelas || 0);
      const atual = Number(noMes.parcelaAtual || 0);
      return total > 0 && atual > 0 ? Math.max(total - atual, 0) : Infinity;
    }
    const pendentes = parcelas.filter((p) => !parcelaEstaPaga(p));
    return pendentes.length || (compra.finalizada ? 0 : Infinity);
  };
  comprasFiltradas.sort((a, b) => {
    const valorA = Number(a.valorRestante || 0);
    const valorB = Number(b.valorRestante || 0);
    const faltamA = obterRestantes(a);
    const faltamB = obterRestantes(b);
    if (ordenacao === "MENOS_RESTANTES") return (faltamA - faltamB) || (valorB - valorA);
    if (ordenacao === "VALOR_ASC") return (valorA - valorB) || (faltamA - faltamB);
    return (valorB - valorA) || (faltamA - faltamB);
  });

  // ==========================================
  // STATUS
  // ==========================================

  const status = window.parcelasStatus || "ANDAMENTO";

  if (status === "FINALIZADAS") {
    comprasFiltradas = comprasFiltradas.filter(
      (compra) => compra.finalizada === true,
    );
  } else {
    comprasFiltradas = comprasFiltradas.filter(
      (compra) => compra.finalizada !== true,
    );
  }

  // ==========================================
  // PROJEÇÃO DA COMPRA ATÉ O MÊS SELECIONADO
  // ==========================================

  function obterResumoCompraAteMes(
    compra,
    mesReferencia,
  ) {
    const valorTotal =
      Number(
        compra.valorTotal || 0
      );

    // Sem mês selecionado, mantém a situação real atual.
    if (
      !mesReferencia ||
      mesReferencia === "TODOS"
    ) {
      const valorPago =
        Number(
          compra.valorJaPago || 0
        );

      return {
        valorTotal,
        valorPago,

        valorRestante:
          Math.max(
            valorTotal - valorPago,
            0,
          ),

        percentual:
          valorTotal > 0
            ? Math.min(
                (valorPago / valorTotal) * 100,
                100,
              )
            : 0,
      };
    }

    // Procura qual parcela pertence ao mês escolhido.
    const parcelaReferencia =
      (compra.parcelas || []).find(
        (parcela) => {
          const vencimento =
            parcela.vencimento ||
            parcela.dueDate;

          return (
            vencimento &&
            String(vencimento).substring(0, 7) ===
              mesReferencia
          );
        },
      );

    // Se não encontrar uma parcela nesse mês,
    // mantém os valores reais atuais.
    if (!parcelaReferencia) {
      const valorPago =
        Number(
          compra.valorJaPago || 0
        );

      return {
        valorTotal,
        valorPago,

        valorRestante:
          Math.max(
            valorTotal - valorPago,
            0,
          ),

        percentual:
          valorTotal > 0
            ? Math.min(
                (valorPago / valorTotal) * 100,
                100,
              )
            : 0,
      };
    }

    const numeroParcela =
      Number(
        parcelaReferencia.parcelaAtual ||
        parcelaReferencia.installmentNumber ||
        0
      );

    const totalParcelas =
      Number(
        parcelaReferencia.totalParcelas ||
        parcelaReferencia.totalInstallments ||
        compra.totalParcelas ||
        0
      );

    // Soma todas as parcelas até a parcela
    // correspondente ao mês selecionado.
    const valorPago =
      (compra.parcelas || []).reduce(
        (total, parcela) => {
          const numero =
            Number(
              parcela.parcelaAtual ||
              parcela.installmentNumber ||
              0
            );

          if (
            numero > 0 &&
            numero <= numeroParcela
          ) {
            return (
              total +
              Math.abs(
                Number(
                  parcela.valor || 0
                )
              )
            );
          }

          return total;
        },
        0,
      );

    const valorPagoLimitado =
      Math.min(
        valorPago,
        valorTotal,
      );

    const valorRestante =
      Math.max(
        valorTotal -
        valorPagoLimitado,
        0,
      );

    // Percentual baseado na posição da parcela.
    const percentual =
      totalParcelas > 0
        ? Math.min(
            (numeroParcela / totalParcelas) * 100,
            100,
          )
        : (
            valorTotal > 0
              ? Math.min(
                  (valorPagoLimitado / valorTotal) * 100,
                  100,
                )
              : 0
          );

    return {
      valorTotal,
      valorPago:
        valorPagoLimitado,
      valorRestante,
      percentual,
    };
  }

  // ==========================================
  // RESUMO
  // ==========================================

  const quantidade =
    comprasFiltradas.length;

  const resumosCompras =
    comprasFiltradas.map(
      (compra) =>
        obterResumoCompraAteMes(
          compra,
          mesSelecionado,
        ),
    );

  const valorTotal =
    resumosCompras.reduce(
      (total, resumo) =>
        total +
        resumo.valorTotal,
      0,
    );

  const valorPago =
    resumosCompras.reduce(
      (total, resumo) =>
        total +
        resumo.valorPago,
      0,
    );

  const valorRestante =
    resumosCompras.reduce(
      (total, resumo) =>
        total +
        resumo.valorRestante,
      0,
    );

  const percentual =
    valorTotal > 0
      ? Math.min(
          (
            valorPago /
            valorTotal
          ) * 100,
          100,
        )
      : 0;

  if (elementoAndamento) {
    elementoAndamento.textContent = quantidade;
  }

  if (elementoValorTotal) {
    elementoValorTotal.textContent = dinheiro(valorTotal);
  }

  if (elementoJaPago) {
    elementoJaPago.textContent = dinheiro(valorPago);
  }

  if (elementoRestante) {
    elementoRestante.textContent = dinheiro(valorRestante);
  }

  if (elementoProgresso) {
    elementoProgresso.style.width = `${percentual}%`;
  }

  if (elementoProgressoTexto) {
    elementoProgressoTexto.textContent = `${Math.round(percentual)}% ${mesSelecionado === "TODOS" ? "pago" : "projetado"}`;
  }

  // ==========================================
  // ÚLTIMA DATA
  // ==========================================

  const datas = comprasFiltradas
    .flatMap((compra) =>
      compra.parcelas.map((parcela) => parcela.vencimento || parcela.dueDate),
    )
    .filter(Boolean)
    .sort((a, b) => new Date(b) - new Date(a));

  if (elementoUltimaData) {
    elementoUltimaData.textContent = datas.length ? dataBR(datas[0]) : "—";
  }

  // ==========================================
  // PARCELAS A PAGAR ATÉ O MÊS SELECIONADO
  // (conta o acumulado de hoje até o mês escolhido, mês a mês)
  // ==========================================

  const elementoAteMes = document.querySelector("#parcelasAteMes");

  if (elementoAteMes) {
    if (mesSelecionado === "TODOS") {
      elementoAteMes.style.display = "none";
      elementoAteMes.innerHTML = "";
    } else {
      const nomeDoMes = (chave) => {
        const [ano, numeroMes] = chave.split("-");
        const nome = new Date(Number(ano), Number(numeroMes) - 1, 1)
          .toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
        return nome.charAt(0).toUpperCase() + nome.slice(1);
      };

      const agora = new Date();
      const mesAtualChave =
        `${agora.getFullYear()}-${String(agora.getMonth() + 1).padStart(2, "0")}`;

      const porMes = new Map();
      const comprasComParcela = new Set();
      let atrasadasQuantidade = 0;
      let atrasadasCentavos = 0;

      comprasNormalizadas.forEach((compra) => {
        if (
          contaSelecionada !== "TODAS" &&
          String(compra.cartaoId) !== String(contaSelecionada)
        ) {
          return;
        }

        compra.parcelas.forEach((parcela) => {
          if (parcelaEstaPaga(parcela)) return;

          const chave = String(parcela.vencimento || parcela.dueDate || "").substring(0, 7);

          if (!/^\d{4}-\d{2}$/.test(chave) || chave > mesSelecionado) return;

          const centavos = Math.round(Math.abs(Number(parcela.valor || 0)) * 100);

          if (chave < mesAtualChave) {
            atrasadasQuantidade += 1;
            atrasadasCentavos += centavos;
            return;
          }

          const atual = porMes.get(chave) || { quantidade: 0, centavos: 0 };
          atual.quantidade += 1;
          atual.centavos += centavos;
          porMes.set(chave, atual);
          comprasComParcela.add(compra._id);
        });
      });

      const mesesOrdenados = [...porMes.keys()].sort();
      const totalQuantidade = mesesOrdenados.reduce((s, m) => s + porMes.get(m).quantidade, 0);
      const totalCentavos = mesesOrdenados.reduce((s, m) => s + porMes.get(m).centavos, 0);

      if (mesSelecionado < mesAtualChave) {
        elementoAteMes.innerHTML = `
          <div class="meta">${escapar(nomeDoMes(mesSelecionado))} já passou: não há parcelas futuras até lá.</div>
        `;
      } else {
        elementoAteMes.innerHTML = `
          <div class="desc">
            Até ${escapar(nomeDoMes(mesSelecionado))}:
            ${totalQuantidade} ${totalQuantidade === 1 ? "parcela" : "parcelas"} a pagar
            · ${dinheiro(totalCentavos / 100)}
            em ${comprasComParcela.size} ${comprasComParcela.size === 1 ? "compra" : "compras"}
          </div>
          ${mesesOrdenados
            .map((chave) => `
              <div class="meta">
                ${escapar(nomeDoMes(chave))}:
                ${porMes.get(chave).quantidade}
                ${porMes.get(chave).quantidade === 1 ? "parcela" : "parcelas"}
                · ${dinheiro(porMes.get(chave).centavos / 100)}
              </div>
            `)
            .join("")}
          ${atrasadasQuantidade
            ? `<div class="meta">Fora da conta acima: ${atrasadasQuantidade} ${atrasadasQuantidade === 1 ? "parcela de mês anterior" : "parcelas de meses anteriores"} ainda sem baixa (${dinheiro(atrasadasCentavos / 100)}).</div>`
            : ""}
        `;
      }

      elementoAteMes.style.display = "flex";
    }
  }

  // ==========================================
  // LISTA VAZIA
  // ==========================================

  if (!comprasFiltradas.length) {
    lista.innerHTML = `
      <div class="empty">
        ${
          status === "FINALIZADAS"
            ? "Nenhuma compra finalizada encontrada."
            : "Nenhuma compra em andamento encontrada."
        }
      </div>
    `;

    return;
  }

  // ==========================================
  // LISTA
  // ==========================================

  lista.innerHTML = comprasFiltradas
    .map((compra) => {
      let parcelaExibida = null;

      // ------------------------------------
      // MÊS ESPECÍFICO
      // ------------------------------------

      if (mesSelecionado !== "TODOS") {
        parcelaExibida = compra.parcelas.find((parcela) => {
          const vencimento = parcela.vencimento || parcela.dueDate;

          return (
            vencimento && String(vencimento).substring(0, 7) === mesSelecionado
          );
        });
      }

      // ------------------------------------
      // PRÓXIMA PARCELA
      // ------------------------------------

      if (!parcelaExibida) {
        parcelaExibida = compra.parcelas.find((parcela) => {
          return !parcelaEstaPaga(parcela);
        });
      }

      // ------------------------------------
      // ÚLTIMA PARCELA
      // ------------------------------------

      if (!parcelaExibida) {
        parcelaExibida = compra.parcelas[compra.parcelas.length - 1];
      }

      const numeroParcela = Number(parcelaExibida?.parcelaAtual || 0);

      const totalParcelas = Number(
        parcelaExibida?.totalParcelas || compra.totalParcelas || 0,
      );

      const valorParcela = Math.abs(Number(parcelaExibida?.valor || 0));

      const vencimento = parcelaExibida?.vencimento || parcelaExibida?.dueDate;

      const resumoProjetado =
        obterResumoCompraAteMes(
          compra,
          mesSelecionado,
        );

      const progresso =
        Number(
          resumoProjetado.percentual || 0
        );

      const textoStatus = parcelaEstaPaga(parcelaExibida)
        ? "🟢 Paga"
        : parcelaExibida?.projetada ? "🔵 Projetada" : "🟡 Pendente";

      return `
            <div class="transaction">

              <div style="flex:1;">

                <div class="desc">
                  ${escapar(compra.nome)}
                </div>

                <div class="meta">
                  💳
                  ${escapar(compra.cartaoNome)}
                </div>

                <div class="meta">
                  Parcela
                  ${numeroParcela}/${totalParcelas}
                  ·
                  ${textoStatus}
                </div>

                <div class="meta">
                  Valor desta parcela:
                  ${dinheiro(valorParcela)}
                </div>

                <div class="meta">
                  Vencimento:
                  ${dataBR(vencimento)}
                </div>

                <div class="meta">
                  Total da compra${compra.valorEstimado ? " (estimado)" : ""}:
                  ${dinheiro(compra.valorTotal)}
                </div>

                <div class="meta">
                  ${mesSelecionado === "TODOS" ? "Já pago" : "Acumulado projetado até o mês"}:
                  ${dinheiro(resumoProjetado.valorPago)}
                </div>

                <div class="meta">
                  Restante:
                  ${dinheiro(resumoProjetado.valorRestante)}
                </div>

                <div class="meta">
                  Última parcela: ${dataBR(compra.parcelas.at(-1)?.vencimento)}
                </div>

                <div
                  style="
                    margin-top:10px;
                    width:100%;
                    height:7px;
                    background:#e5e7eb;
                    border-radius:999px;
                    overflow:hidden;
                  "
                >
                  <div
                    style="
                      width:${progresso}%;
                      height:100%;
                      background:#16a34a;
                      border-radius:999px;
                    "
                  ></div>
                </div>

                <div
                  class="meta"
                  style="margin-top:5px;"
                >
                  ${Math.round(progresso)}% ${mesSelecionado === "TODOS" ? "pago" : "projetado"}
                </div>

              </div>

              <div
                class="amount ${compra.finalizada ? "income" : "expense"}"
              >
                ${compra.finalizada ? "✓ Finalizada" : dinheiro(valorParcela)}
              </div>

            </div>
          `;
    })
    .join("");
}


// ==========================================
// PARCELAS FORA DO CARTÃO
// ==========================================

function mostrarParcelasForaCartao() {
  const lista =
    document.querySelector(
      "#parcelasManuaisLista",
    );

  if (!lista) {
    return;
  }

  const filtroMes =
    document.querySelector(
      "#parcelasManuaisFiltroMes",
    );

  const contas =
    (state.contasFixas || []).filter(
      (conta) =>
        String(
          conta.tipo || "",
        ).toLowerCase() === "parcelada" ||
        Number(
          conta.totalParcelas || 0,
        ) > 0,
    );

  const parcelamentos =
    contas
      .map((conta) => {
        const valorParcela =
          Math.abs(
            Number(
              conta.amount || 0,
            ),
          );

        const totalParcelas =
          Number(
            conta.totalParcelas || 0,
          );

        const parcelaInicial =
          Number(
            conta.parcelaAtual || 1,
          );

        const anoInicio =
          Number(
            conta.anoInicioParcela,
          );

        const mesInicio =
          Number(
            conta.mesInicioParcela,
          );

        if (
          !totalParcelas ||
          !anoInicio ||
          !Number.isFinite(mesInicio)
        ) {
          return null;
        }

        const mesesRestantes =
          totalParcelas -
          parcelaInicial;

        const dataFinal =
          new Date(
            anoInicio,
            mesInicio +
              mesesRestantes,
            Number(
              conta.day || 1,
            ),
          );

        const chaveUltimoMes =
          `${dataFinal.getFullYear()}-${String(
            dataFinal.getMonth() + 1,
          ).padStart(2, "0")}`;

        const pagamentos =
          Array.isArray(
            conta.pagamentos,
          )
            ? conta.pagamentos
            : [];

        const finalizada =
          conta.finalizada === true ||
          pagamentos.includes(
            chaveUltimoMes,
          );

        return {
          ...conta,

          valorParcela,
          totalParcelas,
          parcelaInicial,
          anoInicio,
          mesInicio,

          valorTotal:
            valorParcela *
            totalParcelas,

          dataFinal,

          finalizada,
        };
      })
      .filter(Boolean);

  // ========================================
  // FILTRO DE MESES
  // ========================================

  if (filtroMes) {
    const valorAtual =
      filtroMes.value ||
      "TODOS";

    const meses =
      new Set();

    parcelamentos.forEach(
      (item) => {
        for (
          let numero =
            item.parcelaInicial;
          numero <=
          item.totalParcelas;
          numero++
        ) {
          const deslocamento =
            numero -
            item.parcelaInicial;

          const data =
            new Date(
              item.anoInicio,
              item.mesInicio +
                deslocamento,
              1,
            );

          meses.add(
            `${data.getFullYear()}-${String(
              data.getMonth() + 1,
            ).padStart(2, "0")}`,
          );
        }
      },
    );

    const mesesOrdenados =
      [...meses].sort();

    filtroMes.innerHTML = `
      <option value="TODOS">
        Situação atual
      </option>

      ${mesesOrdenados
        .map((mes) => {
          const [
            ano,
            numeroMes,
          ] =
            mes
              .split("-")
              .map(Number);

          const texto =
            new Date(
              ano,
              numeroMes - 1,
              1,
            ).toLocaleDateString(
              "pt-BR",
              {
                month: "long",
                year: "numeric",
              },
            );

          return `
            <option value="${mes}">
              ${
                texto
                  .charAt(0)
                  .toUpperCase() +
                texto.slice(1)
              }
            </option>
          `;
        })
        .join("")}
    `;

    if (
      [...filtroMes.options]
        .some(
          (option) =>
            option.value ===
            valorAtual,
        )
    ) {
      filtroMes.value =
        valorAtual;
    }
  }

  const mesSelecionado =
    filtroMes?.value ||
    "TODOS";

  const status =
    window.parcelasManuaisStatus ||
    "ANDAMENTO";

  const hoje =
    new Date();

  const mesAtual =
    `${hoje.getFullYear()}-${String(
      hoje.getMonth() + 1,
    ).padStart(2, "0")}`;

  const referencia =
    mesSelecionado === "TODOS"
      ? mesAtual
      : mesSelecionado;

  // ========================================
  // CALCULAR SITUAÇÃO
  // ========================================

  const calcular =
    (item) => {
      const [
        anoReferencia,
        mesReferenciaNumero,
      ] =
        referencia
          .split("-")
          .map(Number);

      const mesReferencia =
        mesReferenciaNumero - 1;

      const diferencaMeses =
        (
          anoReferencia -
          item.anoInicio
        ) * 12 +
        (
          mesReferencia -
          item.mesInicio
        );

      const parcelaDoMes =
        item.parcelaInicial +
        diferencaMeses;

      const antesDoInicio =
        parcelaDoMes <
        item.parcelaInicial;

      const depoisDoFim =
        parcelaDoMes >
        item.totalParcelas;

      let parcelaConsiderada =
        parcelaDoMes;

      if (antesDoInicio) {
        parcelaConsiderada =
          item.parcelaInicial - 1;
      }

      if (depoisDoFim) {
        parcelaConsiderada =
          item.totalParcelas;
      }

      const quantidadePaga =
        Math.max(
          Math.min(
            parcelaConsiderada,
            item.totalParcelas,
          ),
          0,
        );

      const valorPago =
        Math.min(
          quantidadePaga *
            item.valorParcela,
          item.valorTotal,
        );

      const valorRestante =
        Math.max(
          item.valorTotal -
            valorPago,
          0,
        );

      const percentual =
        item.totalParcelas > 0
          ? Math.min(
              (
                quantidadePaga /
                item.totalParcelas
              ) * 100,
              100,
            )
          : 0;

      return {
        parcelaDoMes,
        quantidadePaga,
        valorPago,
        valorRestante,
        percentual,
      };
    };

  let itens =
    parcelamentos.map(
      (item) => ({
        item,
        resumo:
          calcular(item),
      }),
    );

  if (
    mesSelecionado !==
    "TODOS"
  ) {
    itens =
      itens.filter(
        ({ item, resumo }) =>
          resumo.parcelaDoMes >=
            item.parcelaInicial &&
          resumo.parcelaDoMes <=
            item.totalParcelas,
      );
  }

  if (
    status === "FINALIZADAS"
  ) {
    itens =
      itens.filter(
        ({ item }) =>
          item.finalizada,
      );
  } else {
    itens =
      itens.filter(
        ({ item }) =>
          !item.finalizada,
      );
  }

  // ========================================
  // RESUMO GERAL
  // ========================================

  const quantidade =
    itens.length;

  const valorTotal =
    itens.reduce(
      (total, { item }) =>
        total +
        item.valorTotal,
      0,
    );

  const valorPago =
    itens.reduce(
      (total, { resumo }) =>
        total +
        resumo.valorPago,
      0,
    );

  const valorRestante =
    itens.reduce(
      (total, { resumo }) =>
        total +
        resumo.valorRestante,
      0,
    );

  const percentual =
    valorTotal > 0
      ? Math.min(
          (
            valorPago /
            valorTotal
          ) * 100,
          100,
        )
      : 0;

  const quantidadeElemento =
    document.querySelector(
      "#parcelasManuaisQuantidade",
    );

  const totalElemento =
    document.querySelector(
      "#parcelasManuaisValorTotal",
    );

  const pagoElemento =
    document.querySelector(
      "#parcelasManuaisPago",
    );

  const restanteElemento =
    document.querySelector(
      "#parcelasManuaisRestante",
    );

  const progressoElemento =
    document.querySelector(
      "#parcelasManuaisProgresso",
    );

  const progressoTexto =
    document.querySelector(
      "#parcelasManuaisProgressoTexto",
    );

  if (quantidadeElemento) {
    quantidadeElemento.textContent =
      quantidade;
  }

  if (totalElemento) {
    totalElemento.textContent =
      dinheiro(
        valorTotal,
      );
  }

  if (pagoElemento) {
    pagoElemento.textContent =
      dinheiro(
        valorPago,
      );
  }

  if (restanteElemento) {
    restanteElemento.textContent =
      dinheiro(
        valorRestante,
      );
  }

  if (progressoElemento) {
    progressoElemento.style.width =
      `${percentual}%`;
  }

  if (progressoTexto) {
    progressoTexto.textContent =
      `${Math.round(
        percentual,
      )}% pago`;
  }

  // ========================================
  // LISTA
  // ========================================

  if (!itens.length) {
    lista.innerHTML = `
      <div class="empty">
        ${
          status ===
          "FINALIZADAS"
            ? "Nenhum parcelamento finalizado."
            : "Nenhum parcelamento encontrado para este período."
        }
      </div>
    `;

    return;
  }

  lista.innerHTML =
    itens
      .map(
        ({
          item,
          resumo,
        }) => {
          const numero =
            Math.max(
              Math.min(
                resumo.parcelaDoMes,
                item.totalParcelas,
              ),
              item.parcelaInicial,
            );

          const dataParcela =
            new Date(
              item.anoInicio,
              item.mesInicio +
                (
                  numero -
                  item.parcelaInicial
                ),
              Number(
                item.day || 1,
              ),
            );

          const chaveMes =
            `${dataParcela.getFullYear()}-${String(
              dataParcela.getMonth() + 1,
            ).padStart(2, "0")}`;

          const pagaRealmente =
            Array.isArray(
              item.pagamentos,
            ) &&
            item.pagamentos.includes(
              chaveMes,
            );

          return `
            <div class="transaction">

              <div style="flex:1;">

                <div class="desc">
                  ${escapar(
                    item.name ||
                    "Parcela",
                  )}
                </div>

                <div class="meta">
                  📦 Fora do cartão
                  ·
                  ${escapar(
                    item.category ||
                    "Outros",
                  )}
                </div>

                <div class="meta">
                  Parcela
                  ${numero}/${item.totalParcelas}
                  ·
                  ${
                    pagaRealmente
                      ? "🟢 Paga"
                      : mesSelecionado !==
                          "TODOS"
                        ? "🔵 Projeção"
                        : "🟡 Pendente"
                  }
                </div>

                <div class="meta">
                  Valor da parcela:
                  ${dinheiro(
                    item.valorParcela,
                  )}
                </div>

                <div class="meta">
                  Vencimento:
                  ${dataBR(
                    dataParcela,
                  )}
                </div>

                <div class="meta">
                  Total do parcelamento:
                  ${dinheiro(
                    item.valorTotal,
                  )}
                </div>

                <div class="meta">
                  Já pago / projetado:
                  ${dinheiro(
                    resumo.valorPago,
                  )}
                </div>

                <div class="meta">
                  Restante:
                  ${dinheiro(
                    resumo.valorRestante,
                  )}
                </div>

                <div class="meta">
                  Última parcela:
                  ${dataBR(
                    item.dataFinal,
                  )}
                </div>

                <div
                  style="
                    margin-top:10px;
                    width:100%;
                    height:7px;
                    background:#e5e7eb;
                    border-radius:999px;
                    overflow:hidden;
                  "
                >
                  <div
                    style="
                      width:${resumo.percentual}%;
                      height:100%;
                      background:#16a34a;
                      border-radius:999px;
                    "
                  ></div>
                </div>

                <div
                  class="meta"
                  style="margin-top:5px;"
                >
                  ${Math.round(
                    resumo.percentual,
                  )}% pago
                </div>

              </div>

              <div class="amount expense">
                ${dinheiro(
                  item.valorParcela,
                )}
              </div>

            </div>
          `;
        },
      )
      .join("");
}


// ==========================================
// EVENTOS DAS PARCELAS FORA DO CARTÃO
// ==========================================

document.addEventListener(
  "change",
  (evento) => {
    if (
      evento.target?.id ===
      "parcelasManuaisFiltroMes"
    ) {
      mostrarParcelasForaCartao();
    }
  },
);

document.addEventListener(
  "click",
  (evento) => {
    if (
      evento.target?.id ===
      "parcelasManuaisTabAndamento"
    ) {
      window.parcelasManuaisStatus =
        "ANDAMENTO";

      mostrarParcelasForaCartao();
    }

    if (
      evento.target?.id ===
      "parcelasManuaisTabFinalizadas"
    ) {
      window.parcelasManuaisStatus =
        "FINALIZADAS";

      mostrarParcelasForaCartao();
    }
  },
);


// ==========================================
// FILTROS DE PARCELAS
// ==========================================



document.addEventListener("change", (evento) => {
  if (
    evento.target?.id === "parcelasFiltroConta" ||
    evento.target?.id === "parcelasFiltroMes" ||
    evento.target?.id === "parcelasOrdenacao"
  ) {
    mostrarParcelas();
  }
});

// ==========================================
// ABAS DE PARCELAMENTOS
// ==========================================

document.addEventListener("click", (evento) => {
  if (evento.target?.id === "parcelasTabAndamento") {
    window.parcelasStatus = "ANDAMENTO";

    mostrarParcelas();
  }

  if (evento.target?.id === "parcelasTabFinalizadas") {
    window.parcelasStatus = "FINALIZADAS";

    mostrarParcelas();
  }
});

// ==========================================
// MENU RESPONSIVO PARA CELULAR
// ==========================================

function configurarMenuResponsivo() {
  const sidebar = document.querySelector(".sidebar");
  const main = document.querySelector(".main");

  if (!sidebar || !main) {
    return;
  }

  // Evita criar o menu duas vezes
  if (document.querySelector("#mobileMenuButton")) {
    return;
  }

  // ==========================================
  // CRIAR BOTÃO HAMBÚRGUER
  // ==========================================

  const botaoMenu = document.createElement("button");

  botaoMenu.id = "mobileMenuButton";
  botaoMenu.type = "button";
  botaoMenu.setAttribute("aria-label", "Abrir menu");
  botaoMenu.innerHTML = "☰";

  // ==========================================
  // CRIAR FUNDO ESCURO
  // ==========================================

  const overlay = document.createElement("div");

  overlay.id = "mobileMenuOverlay";

  // ==========================================
  // ADICIONAR NA PÁGINA
  // ==========================================

  document.body.appendChild(botaoMenu);
  document.body.appendChild(overlay);
  const loginVisivel =
  document.querySelector("#loginScreen")?.style.display !== "none";

if (loginVisivel) {
  botaoMenu.style.display = "none";
}

  // ==========================================
  // CSS DO MENU
  // ==========================================

  const estilo = document.createElement("style");

  estilo.id = "mobileMenuStyle";

  estilo.textContent = `
    
    /* ========================================
       BOTÃO HAMBÚRGUER
    ======================================== */

    #mobileMenuButton {
      display: none;
      position: fixed;
      top: 15px;
      right: 15px;
      left: auto;
      z-index: 10001;

      width: 48px;
      height: 48px;

      border: none;
      border-radius: 12px;

      background: #4054c6;
      color: white;

      font-size: 25px;
      line-height: 1;

      cursor: pointer;

      box-shadow: 0 8px 25px rgba(0,0,0,.20);
    }

    /* ========================================
       FUNDO ESCURO
    ======================================== */

    #mobileMenuOverlay {
      display: none;

      position: fixed;
      inset: 0;

      background: rgba(0, 0, 0, .55);

      z-index: 9998;
    }

    /* ========================================
       CELULAR
    ======================================== */

    @media (max-width: 768px) {

      #mobileMenuButton {
        display: flex;
        align-items: center;
        justify-content: center;
      }

      .sidebar {
        position: fixed !important;

        top: 0;
        left: 0;
        bottom: 0;

        width: 280px !important;
        max-width: 85vw;

        z-index: 10000;

        transform: translateX(-100%);

        transition: transform .3s ease;

        overflow-y: auto;

        box-shadow: 10px 0 30px rgba(0,0,0,.20);
      }

      .sidebar.mobile-open {
        transform: translateX(0);
      }

      #mobileMenuOverlay.mobile-open {
        display: block;
      }

      .main {
        width: 100% !important;
        min-width: 0 !important;

        margin-left: 0 !important;

        padding-top: calc(env(safe-area-inset-top) + 75px) !important;
      }

      .topbar {
        padding-top: 10px;
      }

      /* ======================================
         AJUSTE DO CONTEÚDO
      ====================================== */

      .cards {
        grid-template-columns: 1fr !important;
      }

      .grid-2 {
        grid-template-columns: 1fr !important;
      }

      .fixed-layout {
        grid-template-columns: 1fr !important;
      }

      /* ======================================
         TABELAS
      ====================================== */

      .table-wrap {
        overflow-x: auto;
        width: 100%;
      }

      table {
        min-width: 700px;
      }

      /* ======================================
         FORMULÁRIOS
      ====================================== */

      input,
      select,
      textarea,
      button {
        max-width: 100%;
      }

      /* ======================================
         BOTÕES DAS CAIXINHAS
      ====================================== */

      .fixed-item {
        flex-direction: column;
        align-items: stretch !important;
      }

      .fixed-item > div:last-child {
        width: 100%;
      }

      .fixed-item button {
        width: 100%;
        margin-top: 6px;
      }

      /* ======================================
         TÍTULOS
      ====================================== */

      .section-title {
        flex-direction: column;
        align-items: stretch !important;
      }

      .filters {
        width: 100%;
        flex-direction: column;
      }

      .filters label,
      .filters input,
      .filters select,
      .filters button {
        width: 100%;
      }

      /* ======================================
         MODAIS
      ====================================== */

      #modalDashboardCaixinha {
        padding: 10px !important;
      }

      #modalDashboardCaixinha > div {
        padding: 18px !important;
        border-radius: 18px !important;
      }

    }

  `;

  document.head.appendChild(estilo);

  // ==========================================
  // ABRIR MENU
  // ==========================================

  function abrirMenu() {
    sidebar.classList.add("mobile-open");
    overlay.classList.add("mobile-open");

    botaoMenu.innerHTML = "✕";
    botaoMenu.setAttribute("aria-label", "Fechar menu");

    botaoMenu.classList.add("menu-aberto");

    document.body.style.overflow = "hidden";
  }

  // ==========================================
  // FECHAR MENU
  // ==========================================

  function fecharMenu() {
    sidebar.classList.remove("mobile-open");
    overlay.classList.remove("mobile-open");

    botaoMenu.innerHTML = "☰";
    botaoMenu.setAttribute("aria-label", "Abrir menu");

    botaoMenu.classList.remove("menu-aberto");

    document.body.style.overflow = "";
  }

  // ==========================================
  // ABRIR / FECHAR
  // ==========================================

  botaoMenu.addEventListener("click", () => {
    const aberto = sidebar.classList.contains("mobile-open");

    if (aberto) {
      fecharMenu();
    } else {
      abrirMenu();
    }
  });

  // ==========================================
  // CLICAR NO FUNDO
  // ==========================================

  overlay.addEventListener("click", () => {
    fecharMenu();
  });

  // ==========================================
  // CLICAR EM UMA OPÇÃO DO MENU
  // ==========================================

  sidebar.querySelectorAll(".nav-item").forEach((botao) => {
    botao.addEventListener("click", () => {
      fecharMenu();
    });
  });

  // ==========================================
  // ESC FECHA O MENU
  // ==========================================

  document.addEventListener("keydown", (evento) => {
    if (evento.key === "Escape") {
      fecharMenu();
    }
  });

  // ==========================================
  // SE VOLTAR PARA DESKTOP
  // ==========================================

  window.addEventListener("resize", () => {
    if (window.innerWidth > 768) {
      fecharMenu();
    }
  });
}

// ==========================================
// INICIAR MENU RESPONSIVO
// ==========================================

document.addEventListener("DOMContentLoaded", () => {
  configurarMenuResponsivo();
});
