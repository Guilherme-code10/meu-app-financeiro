require("dotenv").config();

const express = require("express");
const path = require("path");
const crypto = require("crypto");
const fs = require("fs");
const zlib = require("zlib");
const { AsyncLocalStorage } = require("async_hooks");
const { reconstruirParcelas, lerParcela, adicionarMeses } = require("./lib/parcelamentos");
const { criarRouterV3 } = require("./routes/v3");
const { criarRouterReembolsos } = require("./routes/reembolsos");

const { createClient } = require("@supabase/supabase-js");

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_PUBLISHABLE_KEY,
);

const supabaseAdmin = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY,
);

const app = express();
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || "0.0.0.0";

const PIERRE_API_URL = "https://www.pierre.finance/tools/api";

app.use(express.json());

// Guarda, por requisição, se o usuário pediu para atualizar (ignora o cache do Pierre)
app.use((req, _res, next) => {
  contextoRequisicao.run({ forcarAtualizacao: req.get("x-atualizar") === "1" }, next);
});

// ==========================================
// ARQUIVOS DO SITE (velocidade)
// JS e CSS vão comprimidos (gzip) e, como o index.html usa ?v=, o navegador
// pode guardá-los por 30 dias. O index.html é sempre conferido.
// ==========================================

const PASTA_PUBLICA = path.join(__dirname, "public");
const TIPOS_TEXTO = {
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".svg": "image/svg+xml",
  ".json": "application/json; charset=utf-8",
};
const cacheGzip = new Map();

app.use((req, res, next) => {
  if (req.method !== "GET" && req.method !== "HEAD") return next();
  if (!/\bgzip\b/.test(req.get("accept-encoding") || "")) return next();

  const caminhoUrl = req.path === "/" ? "/index.html" : req.path;
  const ext = path.extname(caminhoUrl).toLowerCase();
  if (!TIPOS_TEXTO[ext]) return next();

  const arquivo = path.join(PASTA_PUBLICA, path.normalize(caminhoUrl));
  if (!arquivo.startsWith(PASTA_PUBLICA + path.sep)) return next();

  let info;
  try {
    info = fs.statSync(arquivo);
  } catch {
    return next();
  }
  if (!info.isFile()) return next();

  const chave = arquivo + ":" + info.mtimeMs;
  let item = cacheGzip.get(arquivo);
  if (!item || item.chave !== chave) {
    const corpo = zlib.gzipSync(fs.readFileSync(arquivo), { level: 9 });
    item = { chave, corpo, etag: '"' + crypto.createHash("sha1").update(corpo).digest("hex").slice(0, 20) + '"' };
    cacheGzip.set(arquivo, item);
  }

  res.set("Content-Type", TIPOS_TEXTO[ext]);
  res.set("Content-Encoding", "gzip");
  res.set("Vary", "Accept-Encoding");
  res.set("ETag", item.etag);
  // Sempre conferir com o servidor (responde 304 quando nada mudou).
  // Antes JS/CSS ficavam 30 dias guardados como "imutáveis" e, quando um
  // arquivo mudava sem trocar o ?v= no index.html, o navegador continuava
  // usando a versão velha (ex.: tela de cartões antiga mostrando
  // "Fatura projetada" com valores errados).
  res.set("Cache-Control", "no-cache");

  if (req.get("if-none-match") === item.etag) return res.status(304).end();
  res.set("Content-Length", String(item.corpo.length));
  if (req.method === "HEAD") return res.end();
  return res.end(item.corpo);
});

app.use(express.static(PASTA_PUBLICA));

// ==========================================
// AUTENTICAÇÃO
// ==========================================

const sessoes = new Map();

const TEMPO_SESSAO = 1000 * 60 * 60 * 24 * 7;

function gerarTokenSessao() {
  return crypto.randomBytes(32).toString("hex");
}

function obterTokenDaRequisicao(req) {
  const autorizacao = req.headers.authorization || "";

  if (autorizacao.startsWith("Bearer ")) {
    return autorizacao.slice(7).trim();
  }

  return null;
}

// ==========================================
// VERIFICAR USUÁRIO ADMIN
// ==========================================

async function verificarUsuarioAdminSemCache(token) {
  if (!token) {
    return {
      autorizado: false,
      erro: "Usuário não autenticado.",
    };
  }

  const sessao = sessoes.get(token);

  if (!sessao) {
    return {
      autorizado: false,
      erro: "Sessão inválida ou expirada.",
    };
  }

  if (Date.now() > sessao.expiraEm) {
    sessoes.delete(token);

    return {
      autorizado: false,
      erro: "Sessão expirada.",
    };
  }

  try {
    const {
      data: { user },
      error: erroUsuario,
    } = await supabase.auth.getUser(sessao.accessToken);

    if (erroUsuario || !user) {
      sessoes.delete(token);

      return {
        autorizado: false,
        erro: "Usuário não autenticado.",
      };
    }

    const { data: perfil, error: erroPerfil } = await supabase
      .from("perfis")
      .select("id, nome, tipo, ativo")
      .eq("id", user.id)
      .maybeSingle();

    if (erroPerfil) {
      console.error("Erro ao consultar perfil:", erroPerfil.message);

      return {
        autorizado: false,
        erro: "Não foi possível verificar o perfil.",
      };
    }

    if (!perfil) {
      return {
        autorizado: false,
        erro: "Usuário sem perfil autorizado.",
      };
    }

    if (perfil.ativo !== true) {
      return {
        autorizado: false,
        erro: "Este usuário está inativo.",
      };
    }

    const tipoPerfil = String(perfil.tipo || "")
      .trim()
      .toUpperCase();

    if (tipoPerfil !== "ADMIN" && tipoPerfil !== "ADMINISTRADOR") {
      return {
        autorizado: false,
        erro: "Acesso permitido somente para administradores.",
      };
    }

    return {
      autorizado: true,
      user,
      perfil,
    };
  } catch (erro) {
    console.error("Erro ao verificar usuário:", erro.message);

    return {
      autorizado: false,
      erro: "Erro ao validar autenticação.",
    };
  }
}

// ==========================================
// CACHE DA VERIFICAÇÃO (velocidade)
// Ao abrir o app, o navegador faz ~15 chamadas ao mesmo tempo e cada uma
// verificava usuário + perfil no Supabase. Agora a sessão guarda a última
// verificação por 60s e chamadas simultâneas esperam a mesma verificação.
// ==========================================

const TEMPO_CACHE_VERIFICACAO = 60 * 1000;

async function verificarUsuarioAdmin(token) {
  const sessao = token ? sessoes.get(token) : null;

  if (!sessao || Date.now() > sessao.expiraEm) {
    return verificarUsuarioAdminSemCache(token);
  }

  if (sessao.verificacao && sessao.verificacao.ate > Date.now()) {
    return sessao.verificacao.resultado;
  }

  if (!sessao.verificando) {
    sessao.verificando = verificarUsuarioAdminSemCache(token)
      .then((resultado) => {
        if (resultado.autorizado) {
          sessao.verificacao = { resultado, ate: Date.now() + TEMPO_CACHE_VERIFICACAO };
        }
        return resultado;
      })
      .finally(() => {
        sessao.verificando = null;
      });
  }

  return sessao.verificando;
}

// ==========================================
// MIDDLEWARE
// ==========================================

async function exigirAdmin(req, res, next) {
  const token = obterTokenDaRequisicao(req);

  const resultado = await verificarUsuarioAdmin(token);

  if (!resultado.autorizado) {
    return res.status(401).json({
      sucesso: false,
      erro: resultado.erro || "Não autorizado.",
    });
  }

  req.usuario = resultado.user;

  req.perfil = resultado.perfil;

  req.tokenSessao = token;

  next();
}


// ==========================================
// MEU FINANCEIRO V3
// ==========================================

app.use("/api/v3", exigirAdmin, criarRouterV3({ supabaseAdmin }));
app.use("/api/reembolsos", exigirAdmin, criarRouterReembolsos({ supabaseAdmin }));

// ==========================================
// CLASSIFICAÇÕES FINANCEIRAS SINCRONIZADAS
// ==========================================

app.get(
  "/api/classificacoes-financeiras",
  exigirAdmin,
  async (req, res) => {
    try {
      const { data, error } = await supabaseAdmin
        .from("classificacoes_financeiras")
        .select("chave_transacao, classificacao");

      if (error) throw error;

      const internas = [];
      const externas = [];

      (data || []).forEach((item) => {
        if (item.classificacao === "INTERNA") {
          internas.push(item.chave_transacao);
        }

        if (item.classificacao === "EXTERNA") {
          externas.push(item.chave_transacao);
        }
      });

      res.json({
        sucesso: true,
        internas,
        externas,
      });
    } catch (erro) {
      console.error(
        "Erro ao carregar classificações financeiras:",
        erro.message,
      );

      res.status(500).json({
        sucesso: false,
        erro: erro.message,
      });
    }
  },
);

app.post(
  "/api/classificacoes-financeiras",
  exigirAdmin,
  async (req, res) => {
    try {
      const { chave, classificacao } = req.body;

      if (
        !chave ||
        !["INTERNA", "EXTERNA"].includes(classificacao)
      ) {
        return res.status(400).json({
          sucesso: false,
          erro: "Classificação financeira inválida.",
        });
      }

      const { data, error } = await supabaseAdmin
        .from("classificacoes_financeiras")
        .upsert(
          {
            chave_transacao: String(chave),
            classificacao,
            updated_at: new Date().toISOString(),
          },
          {
            onConflict: "chave_transacao",
          },
        )
        .select()
        .single();

      if (error) throw error;

      res.json({
        sucesso: true,
        classificacao: data,
      });
    } catch (erro) {
      console.error(
        "Erro ao salvar classificação financeira:",
        erro.message,
      );

      res.status(500).json({
        sucesso: false,
        erro: erro.message,
      });
    }
  },
);

app.delete(
  "/api/classificacoes-financeiras",
  exigirAdmin,
  async (req, res) => {
    try {
      const { chave } = req.body;

      if (!chave) {
        return res.status(400).json({
          sucesso: false,
          erro: "Chave não informada.",
        });
      }

      const { error } = await supabaseAdmin
        .from("classificacoes_financeiras")
        .delete()
        .eq("chave_transacao", String(chave));

      if (error) throw error;

      res.json({
        sucesso: true,
      });
    } catch (erro) {
      console.error(
        "Erro ao remover classificação financeira:",
        erro.message,
      );

      res.status(500).json({
        sucesso: false,
        erro: erro.message,
      });
    }
  },
);

app.post(
  "/api/classificacoes-financeiras/importar",
  exigirAdmin,
  async (req, res) => {
    try {
      const internas =
        Array.isArray(req.body.internas)
          ? req.body.internas
          : [];

      const externas =
        Array.isArray(req.body.externas)
          ? req.body.externas
          : [];

      const registros = new Map();

      internas.forEach((chave) => {
        if (chave) {
          registros.set(String(chave), "INTERNA");
        }
      });

      externas.forEach((chave) => {
        if (chave) {
          registros.set(String(chave), "EXTERNA");
        }
      });

      const linhas =
        [...registros.entries()].map(
          ([chave_transacao, classificacao]) => ({
            chave_transacao,
            classificacao,
            updated_at: new Date().toISOString(),
          }),
        );

      if (linhas.length) {
        const { error } = await supabaseAdmin
          .from("classificacoes_financeiras")
          .upsert(linhas, {
            onConflict: "chave_transacao",
          });

        if (error) throw error;
      }

      res.json({
        sucesso: true,
        quantidade: linhas.length,
      });
    } catch (erro) {
      console.error(
        "Erro ao importar classificações financeiras:",
        erro.message,
      );

      res.status(500).json({
        sucesso: false,
        erro: erro.message,
      });
    }
  },
);


// ==========================================
// COMPETÊNCIA MANUAL DAS TRANSAÇÕES
// ==========================================

app.get(
  "/api/competencias-transacoes",
  exigirAdmin,
  async (req, res) => {
    try {
      const { data, error } = await supabaseAdmin
        .from("competencias_transacoes")
        .select("chave_transacao, competencia");

      if (error) throw error;

      const competencias = {};

      (data || []).forEach((item) => {
        competencias[item.chave_transacao] =
          item.competencia;
      });

      res.json({
        sucesso: true,
        competencias,
      });
    } catch (erro) {
      console.error(
        "Erro ao carregar competências:",
        erro.message,
      );

      res.status(500).json({
        sucesso: false,
        erro: erro.message,
      });
    }
  },
);

app.post(
  "/api/competencias-transacoes",
  exigirAdmin,
  async (req, res) => {
    try {
      const { chave, competencia } = req.body;

      if (
        !chave ||
        !/^\d{4}-\d{2}$/.test(
          String(competencia || ""),
        )
      ) {
        return res.status(400).json({
          sucesso: false,
          erro: "Competência inválida.",
        });
      }

      const { data, error } = await supabaseAdmin
        .from("competencias_transacoes")
        .upsert(
          {
            chave_transacao: String(chave),
            competencia: String(competencia),
            updated_at: new Date().toISOString(),
          },
          {
            onConflict: "chave_transacao",
          },
        )
        .select()
        .single();

      if (error) throw error;

      res.json({
        sucesso: true,
        competencia: data,
      });
    } catch (erro) {
      console.error(
        "Erro ao salvar competência:",
        erro.message,
      );

      res.status(500).json({
        sucesso: false,
        erro: erro.message,
      });
    }
  },
);

app.delete(
  "/api/competencias-transacoes",
  exigirAdmin,
  async (req, res) => {
    try {
      const { chave } = req.body;

      if (!chave) {
        return res.status(400).json({
          sucesso: false,
          erro: "Chave não informada.",
        });
      }

      const { error } = await supabaseAdmin
        .from("competencias_transacoes")
        .delete()
        .eq("chave_transacao", String(chave));

      if (error) throw error;

      res.json({
        sucesso: true,
      });
    } catch (erro) {
      console.error(
        "Erro ao remover competência:",
        erro.message,
      );

      res.status(500).json({
        sucesso: false,
        erro: erro.message,
      });
    }
  },
);


// ==========================================
// ORIGEM DAS ENTRADAS
// ==========================================

app.get(
  "/api/origens-entradas",
  exigirAdmin,
  async (req, res) => {
    try {
      const { data, error } = await supabaseAdmin
        .from("origens_entradas")
        .select("chave_transacao, origem");

      if (error) throw error;

      const origens = {};

      (data || []).forEach((item) => {
        origens[item.chave_transacao] =
          item.origem;
      });

      res.json({
        sucesso: true,
        origens,
      });
    } catch (erro) {
      console.error(
        "Erro ao carregar origens das entradas:",
        erro.message,
      );

      res.status(500).json({
        sucesso: false,
        erro: erro.message,
      });
    }
  },
);


app.post(
  "/api/origens-entradas",
  exigirAdmin,
  async (req, res) => {
    try {
      const { chave, origem } = req.body;

      const permitidas = [
        "SALARIO_CALVO",
        "RAFA",
        "OUTRAS",
        "REEMBOLSO",
        "RENDIMENTO",
        "RENDA_EXTRA",
      ];

      if (
        !chave ||
        !permitidas.includes(
          String(origem || ""),
        )
      ) {
        return res.status(400).json({
          sucesso: false,
          erro: "Origem inválida.",
        });
      }

      const { data, error } = await supabaseAdmin
        .from("origens_entradas")
        .upsert(
          {
            chave_transacao: String(chave),
            origem: String(origem),
            updated_at: new Date().toISOString(),
          },
          {
            onConflict: "chave_transacao",
          },
        )
        .select()
        .single();

      if (error) throw error;

      res.json({
        sucesso: true,
        origem: data,
      });
    } catch (erro) {
      console.error(
        "Erro ao salvar origem da entrada:",
        erro.message,
      );

      res.status(500).json({
        sucesso: false,
        erro: erro.message,
      });
    }
  },
);


app.delete(
  "/api/origens-entradas",
  exigirAdmin,
  async (req, res) => {
    try {
      const { chave } = req.body;

      if (!chave) {
        return res.status(400).json({
          sucesso: false,
          erro: "Chave não informada.",
        });
      }

      const { error } = await supabaseAdmin
        .from("origens_entradas")
        .delete()
        .eq(
          "chave_transacao",
          String(chave),
        );

      if (error) throw error;

      res.json({
        sucesso: true,
      });
    } catch (erro) {
      console.error(
        "Erro ao remover origem da entrada:",
        erro.message,
      );

      res.status(500).json({
        sucesso: false,
        erro: erro.message,
      });
    }
  },
);

// ==========================================
// LOGIN
// ==========================================

app.post("/api/auth/login", async (req, res) => {
  try {
    const { email, senha } = req.body;

    if (!email || !senha) {
      return res.status(400).json({
        sucesso: false,
        erro: "E-mail e senha são obrigatórios.",
      });
    }

    const emailNormalizado = String(email).trim().toLowerCase();

    const { data, error } = await supabase.auth.signInWithPassword({
      email: emailNormalizado,

      password: senha,
    });

    if (error || !data?.user || !data?.session) {
      console.error("ERRO REAL DO SUPABASE:", error?.message || "Sem detalhes");

      console.error("CÓDIGO DO SUPABASE:", error?.code || "Sem código");

      return res.status(401).json({
        sucesso: false,
        erro: "E-mail ou senha inválidos.",
      });
    }

    const { data: perfil, error: erroPerfil } = await supabase
      .from("perfis")
      .select("id, nome, tipo, ativo")
      .eq("id", data.user.id)
      .maybeSingle();

    if (erroPerfil) {
      console.error("Erro ao consultar perfil:", erroPerfil.message);

      await supabase.auth.signOut();

      return res.status(500).json({
        sucesso: false,
        erro: "Erro ao verificar o perfil do usuário.",
      });
    }

    if (!perfil) {
      await supabase.auth.signOut();

      return res.status(403).json({
        sucesso: false,
        erro: "Usuário autenticado, mas sem perfil autorizado.",
      });
    }

    if (perfil.ativo !== true) {
      await supabase.auth.signOut();

      return res.status(403).json({
        sucesso: false,
        erro: "Este usuário está inativo.",
      });
    }

    const tipoPerfil = String(perfil.tipo || "")
      .trim()
      .toUpperCase();

    if (tipoPerfil !== "ADMIN" && tipoPerfil !== "ADMINISTRADOR") {
      await supabase.auth.signOut();

      return res.status(403).json({
        sucesso: false,
        erro: "Acesso permitido somente para administradores.",
      });
    }

    const tokenSessao = gerarTokenSessao();

    sessoes.set(tokenSessao, {
      accessToken: data.session.access_token,

      userId: data.user.id,

      expiraEm: Date.now() + TEMPO_SESSAO,
    });

    res.json({
      sucesso: true,

      mensagem: "Login realizado com sucesso.",

      token: tokenSessao,

      usuario: {
        id: data.user.id,

        email: data.user.email,

        nome: perfil.nome || data.user.email,

        role: perfil.tipo,

        ativo: perfil.ativo,
      },
    });
  } catch (erro) {
    console.error("Erro no login:", erro.message);

    res.status(500).json({
      sucesso: false,
      erro: "Erro interno ao realizar login.",
    });
  }
});

// ==========================================
// VERIFICAR LOGIN
// ==========================================

app.get("/api/auth/me", exigirAdmin, async (req, res) => {
  res.json({
    sucesso: true,

    autenticado: true,

    usuario: {
      id: req.usuario.id,

      email: req.usuario.email,

      nome: req.perfil.nome || req.usuario.email,

      role: req.perfil.tipo,

      ativo: req.perfil.ativo,
    },
  });
});

// ==========================================
// LOGOUT
// ==========================================

app.post("/api/auth/logout", async (req, res) => {
  try {
    const token = obterTokenDaRequisicao(req);

    const sessao = token ? sessoes.get(token) : null;

    if (sessao) {
      sessoes.delete(token);

      try {
        await supabase.auth.signOut({
          scope: "local",
        });
      } catch (erro) {
        console.warn("Aviso ao encerrar sessão do Supabase:", erro.message);
      }
    }

    res.json({
      sucesso: true,

      mensagem: "Sessão encerrada.",
    });
  } catch (erro) {
    console.error("Erro ao fazer logout:", erro.message);

    res.status(500).json({
      sucesso: false,
      erro: "Erro ao encerrar sessão.",
    });
  }
});

// ==========================================
// CONEXÃO COM PIERRE
// ==========================================

// ==========================================
// CACHE CURTO DO PIERRE (velocidade)
// Várias telas pedem get-accounts/get-transactions quase ao mesmo tempo.
// Respostas iguais ficam guardadas por 60s e pedidos simultâneos
// compartilham a mesma chamada. O botão Atualizar envia X-Atualizar: 1
// e ignora o cache.
// ==========================================

const TEMPO_CACHE_PIERRE = 60 * 1000;
const cachePierre = new Map();
const contextoRequisicao = new AsyncLocalStorage();

function pierreForcarAtualizacao() {
  return contextoRequisicao.getStore()?.forcarAtualizacao === true;
}

// Cada chamada recebe a SUA cópia: várias rotas alteram a resposta
// (ex.: /api/bills acrescenta a próxima fatura na lista). Sem a cópia,
// a lista guardada no cache crescia a cada pedido e as faturas duplicavam.
async function pierreRequest(endpoint, params = {}) {
  return structuredClone(await pierreRequestCompartilhado(endpoint, params));
}

async function pierreRequestCompartilhado(endpoint, params = {}) {
  const chave = endpoint + "?" + new URLSearchParams(
    Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== ""),
  ).toString();

  const guardado = cachePierre.get(chave);
  if (!pierreForcarAtualizacao() && guardado && guardado.ate > Date.now()) {
    return guardado.promessa;
  }

  const promessa = pierreRequestSemCache(endpoint, params);
  cachePierre.set(chave, { promessa, ate: Date.now() + TEMPO_CACHE_PIERRE });
  promessa.catch(() => {
    if (cachePierre.get(chave)?.promessa === promessa) cachePierre.delete(chave);
  });

  if (cachePierre.size > 200) {
    const agora = Date.now();
    for (const [k, v] of cachePierre) if (v.ate <= agora) cachePierre.delete(k);
  }

  return promessa;
}

async function pierreRequestSemCache(endpoint, params = {}) {
  if (!process.env.PIERRE_API_KEY) {
    throw new Error("PIERRE_API_KEY não encontrada no arquivo .env");
  }

  const url = new URL(`${PIERRE_API_URL}/${endpoint}`);

  Object.entries(params).forEach(([chave, valor]) => {
    if (valor !== undefined && valor !== null && valor !== "") {
      url.searchParams.set(chave, valor);
    }
  });

  // Uma consulta externa lenta não deve manter as telas aguardando indefinidamente.
  // O limite vale também para o recebimento do corpo; não afeta manual-update.
  const signal = AbortSignal.timeout(15000);
  let resposta;
  let textoResposta;
  try {
    resposta = await fetch(url, {
      method: "GET",
      signal,
      headers: {
        Authorization: `Bearer ${process.env.PIERRE_API_KEY}`,
      },
    });
    textoResposta = await resposta.text();
  } catch (erro) {
    if (signal.aborted) throw new Error("Pierre: tempo limite de consulta atingido. Dados anteriores preservados quando disponíveis.");
    throw erro;
  }

  let dados;

  try {
    dados = JSON.parse(textoResposta);
  } catch {
    throw new Error(
      `Pierre retornou resposta inválida. HTTP ${resposta.status}. ` +
      `Content-Type: ${resposta.headers.get("content-type") || "não informado"}.`
    );
  }

  if (!resposta.ok) {
    throw new Error(
      dados?.message ||
        dados?.error ||
        `Erro ${resposta.status} na API do Pierre`,
    );
  }

  return dados;
}

// ==========================================
// ATUALIZAR DADOS NA ORIGEM (PIERRE)
// A solicitação manual só ocorre quando o usuário clica em Atualizar.
// ==========================================

const INTERVALO_SINCRONIZACAO_PIERRE_MS = 90 * 1000;
let ultimaSincronizacaoPierreEm = 0;
let sincronizacaoPierreEmAndamento = null;
let ultimoResultadoSincronizacaoPierre = null;

app.post("/api/pierre/sincronizar", exigirAdmin, async (_req, res) => {
  if (!process.env.PIERRE_API_KEY) {
    return res.status(503).json({
      sucesso: false,
      erro: "Integração Pierre sem credencial no servidor.",
    });
  }
  try {
    const agora = Date.now();
    if (!sincronizacaoPierreEmAndamento &&
        ultimaSincronizacaoPierreEm &&
        agora - ultimaSincronizacaoPierreEm < INTERVALO_SINCRONIZACAO_PIERRE_MS) {
      return res.json({
        sucesso: true,
        ...ultimoResultadoSincronizacaoPierre,
        recente: true,
        mensagem: "Atualização dos bancos já solicitada recentemente; este é o último retorno, não uma nova confirmação.",
      });
    }
    if (!sincronizacaoPierreEmAndamento) {
      sincronizacaoPierreEmAndamento = (async () => {
        const resposta = await fetch(PIERRE_API_URL + "/manual-update", {
          method: "POST",
          headers: {
            Authorization: "Bearer " + process.env.PIERRE_API_KEY,
            Accept: "application/json",
          },
          signal: AbortSignal.timeout(45000),
        });
        const texto = await resposta.text();
        let dados = null;
        try { dados = texto ? JSON.parse(texto) : null; } catch {}
        if (!resposta.ok || !dados || dados.success !== true) {
          throw new Error("Pierre retornou falha HTTP " + resposta.status + " na atualização.");
        }
        ultimaSincronizacaoPierreEm = Date.now();
        cachePierre.clear();
        const detalhes = dados?.details || {};
        const contar = nome => Number(detalhes[nome]?.count || 0);
        const grupos = ["completed", "inProgress", "needsUserInput", "loginErrors", "failed", "outdated", "partialSuccess"];
        const conexoes = grupos.flatMap(status => {
          const grupo = detalhes[status];
          const itens = Array.isArray(grupo?.items) ? grupo.items :
            Array.isArray(grupo?.connections) ? grupo.connections : [];
          return itens.map(item => {
            const nome = item?.connectorName || item?.institutionName || item?.bankName || item?.connector?.name;
            return { status, banco: typeof nome === "string" ? nome.slice(0, 100) : null };
          }).filter(item => item.banco);
        });
        const resultado = {
          sucesso: true,
          mensagem: "Solicitação de atualização enviada ao Pierre.",
          recebidoEm: new Date().toISOString(),
          conexoes,
          totalContas: Number(detalhes.totalItems || 0),
          atualizadas: contar("completed"),
          emAndamento: contar("inProgress"),
          precisamAcao: contar("needsUserInput") + contar("loginErrors"),
          falhas: contar("failed") + contar("outdated") + contar("partialSuccess"),
        };
        ultimoResultadoSincronizacaoPierre = resultado;
        console.info("[PIERRE_SYNC]", JSON.stringify({
          atualizadas: resultado.atualizadas, emAndamento: resultado.emAndamento,
          precisamAcao: resultado.precisamAcao, falhas: resultado.falhas,
          conexoes: resultado.conexoes,
          grupos: grupos.map(status => ({ status, count: contar(status), campos: Object.keys(detalhes[status] || {}) }))
        }));
        return resultado;
      })().finally(() => {
        sincronizacaoPierreEmAndamento = null;
      });
    }
    const resultado = await sincronizacaoPierreEmAndamento;
    return res.json(resultado);
  } catch (erro) {
    console.error("Falha ao pedir atualização dos bancos ao Pierre:", erro.message);
    return res.status(502).json({
      sucesso: false,
      erro: "Não foi possível atualizar os bancos pelo Pierre. Confira a conexão Open Finance.",
    });
  }
});

// ==========================================
// NORMALIZAR TEXTO
// ==========================================

function normalizarTexto(texto) {
  return String(texto || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

// Pré-diagnóstico Pierre — leitura estrita; não altera a carteira.
app.get("/api/investments/pierre-capabilities", exigirAdmin, async (_req, res) => {
  try {
    const retorno = await pierreRequest("get-accounts");
    const contas = Array.isArray(retorno?.data) ? retorno.data : [];
    const investimentos = contas.filter(c => c?.type === "INVESTMENT" && c.itemIsActive !== false);
    // Um saldo não comprova as compras individuais; só identificar dados
    // de posições se a própria fonte fornecer explicitamente os campos.
    const posicoes = investimentos.flatMap(c => {
      const colecoes = [c.holdings, c.positions, c.investments, c.investmentData?.holdings]
        .filter(Array.isArray);
      return colecoes.flatMap(lista => lista).map(p => {
        const ticker = String(p.ticker || p.symbol || "").toUpperCase().trim();
        const quantidade = Number(p.quantity ?? p.quantidade);
        const precoMedio = Number(p.averagePurchasePrice ?? p.average_price ?? p.purchaseUnitPrice);
        return { ticker, quantidade, precoMedio };
      }).filter(p => /^[A-Z]{4}\d{1,2}$/.test(p.ticker) && Number.isFinite(p.quantidade) && p.quantidade > 0 && Number.isFinite(p.precoMedio) && p.precoMedio > 0);
    });
    res.json({
      sucesso: true,
      fonte: "Pierre get-accounts",
      contasInvestimento: investimentos.length,
      posicoesDetalhadas: posicoes.length,
      contasComSaldo: investimentos.filter(c => Number.isFinite(Number(c.balance))).length,
      diagnostico: investimentos.length === 0
        ? "A API não retornou contas INVESTMENT ativas nesta consulta."
        : posicoes.length
          ? "Há dados detalhados candidatos à comparação; nenhuma posição foi alterada."
          : "O Pierre trouxe contas de investimento, mas não forneceu posições com ticker, quantidade e custo verificáveis. Não é seguro importar compras.",
      // Evita vazamento de saldos e dados bancários neste diagnóstico.
      verificadoEm: new Date().toISOString(),
    });
  } catch (erro) {
    res.status(502).json({ sucesso: false, codigo: "PIERRE_CAPABILITIES_ERROR",
      erro: "Não foi possível conferir os dados de investimento retornados pelo Pierre." });
  }
});

// ==========================================
// CONTAS
// ==========================================

app.get("/api/accounts", exigirAdmin, async (req, res) => {
  try {
    const dados = await pierreRequest("get-accounts");

    const registros = Array.isArray(dados.data) ? dados.data : [];

    const contasBancarias = registros.filter(
      (conta) => (conta.type || conta.accountType) === "BANK" &&
        conta.itemIsActive !== false && conta.isActive !== false,
    );

    const cartoes = registros.filter(
      (conta) => (conta.type || conta.accountType) === "CREDIT" &&
        conta.itemIsActive !== false && conta.isActive !== false,
    );

    const investimentos = registros.filter(
      (conta) => (conta.type || conta.accountType) === "INVESTMENT" &&
        conta.itemIsActive !== false && conta.isActive !== false,
    );

    const contas = contasBancarias.map((conta) => ({
      id: conta.id || conta.accountId,

      nome: conta.customName || conta.accountName || conta.name || "Conta bancária",

      banco:
        conta.connectorName || conta.accountMarketingName || conta.marketingName || conta.providerCode || "Banco não informado",

      tipo: conta.type || conta.accountType,

      subtipo: conta.subtype || conta.accountSubtype || "Não informado",

      saldo: Number(conta.balance ?? conta.accountBalance ?? 0),

      moeda: conta.currencyCode || conta.accountCurrencyCode || "BRL",

      ativa: conta.itemIsActive !== false,
    }));

    const cartoesFormatados = cartoes.map((cartao) => {
      const credito = cartao.creditData || {};

      return {
        id: cartao.id || cartao.accountId,

        nome: cartao.customName || cartao.accountName || cartao.name || "Cartão",

        banco:
          cartao.connectorName || cartao.accountMarketingName || cartao.marketingName || cartao.providerCode || "Banco não informado",

        tipo: cartao.type || cartao.accountType,

        subtipo: cartao.subtype || cartao.accountSubtype || "CREDIT_CARD",

        saldo: Number(cartao.balance ?? cartao.accountBalance ?? 0),

        moeda: cartao.currencyCode || cartao.accountCurrencyCode || "BRL",

        // Ausência de limite no Open Finance não equivale a limite zero.
        limite: credito.creditLimit == null && credito.limit == null
          ? null : Number(credito.creditLimit ?? credito.limit),

        limiteDisponivel: credito.availableCreditLimit == null && credito.availableLimit == null
          ? null : Number(credito.availableCreditLimit ?? credito.availableLimit),

        vencimento: credito.balanceDueDate || null,

        fechamento: credito.balanceCloseDate || null,

        ativa: cartao.itemIsActive !== false && cartao.isActive !== false,

        // V3: expõe somente metadados não sensíveis.
        // Mesmo que a origem forneça um número, nunca devolvemos mais que os 4 finais.
        ultimos4: (() => {
          const bruto =
            credito.lastFourDigits ||
            credito.last4 ||
            credito.number ||
            credito.cardNumber ||
            cartao.number ||
            "";

          const digitos = String(bruto).replace(/\D/g, "");

          return digitos.length >= 4
            ? digitos.slice(-4)
            : null;
        })(),

        bandeira:
          credito.brand ||
          credito.network ||
          credito.cardBrand ||
          null,

        modalidade:
          credito.level ||
          credito.productType ||
          credito.cardType ||
          null,
      };
    });

    const investimentosFormatados = investimentos.map((investimento) => ({
      id: investimento.id || investimento.accountId,

      nome: investimento.customName || investimento.accountName || investimento.name || "Investimento",

      banco:
        investimento.connectorName ||
        investimento.accountMarketingName || investimento.marketingName || investimento.providerCode ||
        "Instituição não informada",

      tipo: investimento.type || investimento.accountType,

      subtipo: investimento.subtype || investimento.accountSubtype || "Não informado",

      saldo: Number(investimento.balance ?? investimento.accountBalance ?? 0),

      moeda: investimento.currencyCode || investimento.accountCurrencyCode || "BRL",
    }));

    const saldoTotalContas = contas.reduce(
      (total, conta) => total + conta.saldo,
      0,
    );

    const limiteTotal = cartoesFormatados.reduce(
      (total, cartao) => total + cartao.limite,
      0,
    );

    const limiteDisponivelTotal = cartoesFormatados.reduce(
      (total, cartao) => total + cartao.limiteDisponivel,
      0,
    );

    const saldoCartoes = cartoesFormatados.reduce(
      (total, cartao) => total + cartao.saldo,
      0,
    );

    const saldoInvestimentos = investimentosFormatados.reduce(
      (total, investimento) => total + investimento.saldo,
      0,
    );

    res.json({
      sucesso: true,

      quantidadeTotal: registros.length,

      contas,

      cartoes: cartoesFormatados,

      investimentos: investimentosFormatados,

      totais: {
        saldoContas: saldoTotalContas,

        saldoCartoes: saldoCartoes,

        limiteCartoes: limiteTotal,

        limiteDisponivel: limiteDisponivelTotal,

        investimentos: saldoInvestimentos,
      },
    });
  } catch (erro) {
    console.error("Erro ao buscar contas:", erro.message);

    res.status(500).json({
      sucesso: false,
      erro: erro.message,
    });
  }
});

// ==========================================
// SINCRONIZAR FATURAS DO PIERRE
// ==========================================

app.post("/api/bills/sync-pierre", exigirAdmin, async (req, res) => {
  try {
    const { cards, periodKey } = req.body;

    if (!periodKey || !/^\d{4}-\d{2}$/.test(String(periodKey))) {
      return res.status(400).json({
        sucesso: false,
        erro: "Competência inválida.",
      });
    }

    if (!Array.isArray(cards) || cards.length === 0) {
      return res.status(400).json({
        sucesso: false,
        erro: "Nenhum cartão recebido.",
      });
    }

    const registros = cards
      .filter((cartao) => cartao && cartao.id)
      .map((cartao) => ({
        account_id: String(cartao.id),
        competencia: String(periodKey),
        nome_cartao: cartao.name || null,
        final_cartao: cartao.number ? String(cartao.number) : null,
        valor_fatura: Number(cartao.currentBillAmount) || 0,
        pagamento_minimo: Number(cartao.minimumPayment) || 0,
        data_vencimento: cartao.balanceDueDate
          ? String(cartao.balanceDueDate).substring(0, 10)
          : null,
        dia_fechamento: Number.isFinite(Number(cartao.closingDay))
          ? Number(cartao.closingDay)
          : null,
        oficial: cartao.isOfficialBillAmount === true,
        estimada: cartao.isEstimatedFromTransactions === true,
        origem: "pierre-dashboard",
        atualizado_em: new Date().toISOString(),
      }));

    if (!registros.length) {
      return res.status(400).json({
        sucesso: false,
        erro: "Nenhum cartão válido recebido.",
      });
    }

    const { data, error } = await supabaseAdmin
      .from("faturas_sincronizadas")
      .upsert(registros, {
        onConflict: "account_id,competencia",
      })
      .select();

    if (error) {
      throw error;
    }

    res.json({
      sucesso: true,
      competencia: periodKey,
      quantidade: data.length,
      faturas: data,
    });
  } catch (erro) {
    console.error(
      "Erro ao sincronizar faturas do Pierre:",
      erro.message,
    );

    res.status(500).json({
      sucesso: false,
      erro: erro.message,
    });
  }
});

// ==========================================
// FATURAS DOS CARTÕES
// ==========================================

// ==========================================
// CARTÕES: COMO MOSTRAR CADA CONTA DE CARTÃO
// Um banco pode ter mais de um cartão (titular, adicional, virtual) e o
// Pierre traz cada um como uma conta. Aqui você escolhe, por cartão:
// SEPARADO (aparece sozinho), SOMAR (soma na fatura de outro cartão)
// ou ESCONDER. Tabela: supabase/cartoes_agrupamento.sql
// ==========================================

// ==========================================
// DIAGNÓSTICO DAS FATURAS
// Quando a tela Cartões abre, o app manda o valor que mostrou para cada
// cartão; o servidor junta com o que o Pierre devolve (contas de crédito,
// faturas, resumo e soma das compras por cartão) e guarda uma foto em
// diagnostico_faturas para conferir por que um valor não bate com o banco.
// Não guarda número de cartão (só os 4 finais que o app já mostra).
// ==========================================

app.post("/api/cartoes/diagnostico", exigirAdmin, async (req, res) => {
  try {
    const mostrados = Array.isArray(req.body?.cartoes) ? req.body.cartoes.slice(0, 30) : [];
    const hoje = new Date();
    const inicio = new Date(hoje);
    inicio.setDate(inicio.getDate() - 75);
    const fim = new Date(hoje);
    fim.setDate(fim.getDate() + 1);

    const [contas, faturas, resumo, transacoes] = await Promise.all([
      pierreRequest("get-accounts"),
      pierreRequest("get-bills", {}),
      pierreRequest("get-bill-summary", {}).catch((e) => ({ erro: e.message })),
      pierreRequest("get-transactions", {
        startDate: inicio.toISOString().slice(0, 10),
        endDate: fim.toISOString().slice(0, 10),
        format: "raw",
      }).catch((e) => ({ erro: e.message })),
    ]);

    const credito = (Array.isArray(contas?.data) ? contas.data : []).filter((c) => c.type === "CREDIT");
    const listaFaturas = Array.isArray(faturas?.data) ? faturas.data : [];
    const listaResumo = Array.isArray(resumo?.data) ? resumo.data : [];
    const listaTx = Array.isArray(transacoes?.data) ? transacoes.data : [];

    const porConta = credito.map((c) => {
      const cd = c.creditData || {};
      const faturasConta = listaFaturas
        .filter((f) => String(f.accountId) === String(c.id))
        .sort((a, b) => String(b.dueDate).localeCompare(String(a.dueDate)))
        .slice(0, 4)
        .map((f) => ({
          fechamento: String(f.billClosingDate || "").slice(0, 10),
          vencimento: String(f.dueDate || "").slice(0, 10),
          total: f.totalAmount,
          minimo: f.minimumPaymentAmount,
          status: f.status,
        }));
      const ultimoFechamento = faturasConta[0]?.fechamento || null;
      const txConta = listaTx.filter((t) => String(t.account_id || t.accountId) === String(c.id));
      const desdeFechamento = ultimoFechamento
        ? txConta.filter((t) => String(t.date || "").slice(0, 10) > ultimoFechamento)
        : [];
      const soma = (l) => Math.round(l.reduce((s, t) => s + Number(t.amount || 0), 0) * 100) / 100;
      const r = listaResumo.find((x) => String(x.account_id || x.accountId) === String(c.id));
      return {
        id: c.id,
        nome: c.customName || c.name,
        banco: c.connectorName || c.marketingName,
        subtipo: c.subtype,
        ativa: c.itemIsActive !== false,
        saldoPierre: c.balance,
        limite: cd.creditLimit ?? cd.limit ?? null,
        limiteDisponivel: cd.availableCreditLimit ?? cd.availableLimit ?? null,
        fechamentoCartao: cd.balanceCloseDate || null,
        vencimentoCartao: cd.balanceDueDate || null,
        final: String(cd.lastFourDigits || cd.last4 || c.number || "").replace(/\D/g, "").slice(-4) || null,
        resumo: r ? { aproxFaturaAtual: r.approx_current_bill_amount ?? r.approxCurrentBillAmount, limite: r.credit_limit ?? r.creditLimit } : null,
        faturas: faturasConta,
        compras75dias: { quantidade: txConta.length, soma: soma(txConta) },
        comprasDesdeUltimoFechamento: { quantidade: desdeFechamento.length, soma: soma(desdeFechamento) },
        desdeFechamento: (() => {
          const neg = desdeFechamento.filter((t) => Number(t.amount) < 0);
          const pos = desdeFechamento.filter((t) => Number(t.amount) > 0);
          const ultimoVenc = faturasConta[0]?.vencimento || "";
          const parcelas = txConta.filter((t) => {
            const v = String(t.installment_due_date || t.installmentDueDate || "").slice(0, 10);
            return v && v > ultimoVenc;
          });
          const porVenc = {};
          parcelas.forEach((t) => {
            const v = String(t.installment_due_date || t.installmentDueDate).slice(0, 7);
            porVenc[v] = Math.round(((porVenc[v] || 0) + Number(t.amount || 0)) * 100) / 100;
          });
          return {
            negativos: { quantidade: neg.length, soma: soma(neg) },
            positivos: { quantidade: pos.length, soma: soma(pos) },
            parcelasPorMesDeVencimento: porVenc,
          };
        })(),
        // Agrupamentos para descobrir como o Pierre monta a fatura atual
        porFatura: (() => {
          const grupos = {};
          for (const t of txConta) {
            const cc = t.credit_card_data || t.creditCardData || {};
            const chaves = {
              previsao: cc.billForecastDate || null,
              billId: cc.billId || t.bill_id || null,
              venc: String(t.bill_due_date || "").slice(0, 10) || null,
              parcela: String(t.installment_due_date || "").slice(0, 7) || null,
            };
            for (const [tipo, valor] of Object.entries(chaves)) {
              const k = tipo + ":" + (valor || "-");
              const g = (grupos[k] ||= { n: 0, pos: 0, neg: 0, pend: 0 });
              const a = Number(t.amount || 0);
              g.n += 1;
              if (a >= 0) g.pos = Math.round((g.pos + a) * 100) / 100;
              else g.neg = Math.round((g.neg + a) * 100) / 100;
              if (String(t.status || "").toUpperCase() === "PENDING") g.pend += 1;
            }
          }
          return grupos;
        })(),
        porJanelaFechamento: (() => {
          const dia = Number((faturasConta[0]?.fechamento || "").slice(8, 10));
          if (!dia) return null;
          const ini = faturasConta[0].fechamento;
          const fimD = new Date(ini + "T12:00:00Z");
          fimD.setUTCMonth(fimD.getUTCMonth() + 1);
          const fimS = fimD.toISOString().slice(0, 10);
          const dentro = txConta.filter((t) => { const d = String(t.date || "").slice(0, 10); return d > ini && d <= fimS; });
          const pos = dentro.filter((t) => Number(t.amount) > 0), neg = dentro.filter((t) => Number(t.amount) < 0);
          return { de: ini, ate: fimS, pos: soma(pos), neg: soma(neg), n: dentro.length };
        })(),
        exemploCampos: txConta[0] ? Object.keys(txConta[0]).slice(0, 40) : [],
        exemploCartao: txConta[0] ? (txConta[0].credit_card_data || txConta[0].creditCardData || null) : null,
        mostradoNoApp: mostrados.find((m) => String(m.id) === String(c.id)) || null,
      };
    });

    const dados = {
      geradoEm: hoje.toISOString(),
      erros: { resumo: resumo?.erro || null, transacoes: transacoes?.erro || null },
      cartoes: porConta,
    };

    const { error } = await supabaseAdmin.from("diagnostico_faturas").insert([{ dados }]);
    if (error) throw error;

    res.json({ sucesso: true });
  } catch (erro) {
    console.error("Erro no diagnóstico de faturas:", erro.message);
    res.status(500).json({ sucesso: false, erro: "Não foi possível gerar o diagnóstico." });
  }
});

app.get("/api/cartoes/agrupamento", exigirAdmin, async (_req, res) => {
  try {
    const { data, error } = await supabaseAdmin.from("cartoes_agrupamento").select("account_id, modo, somar_em");
    if (error) throw error;
    const agrupamento = {};
    (data || []).forEach((r) => {
      agrupamento[r.account_id] = { modo: r.modo, somarEm: r.somar_em || null };
    });
    res.json({ sucesso: true, agrupamento });
  } catch (erro) {
    console.error("Erro ao buscar agrupamento de cartões:", erro.message);
    res.status(500).json({ sucesso: false, erro: "Não foi possível carregar os cartões." });
  }
});

app.put("/api/cartoes/agrupamento", exigirAdmin, async (req, res) => {
  try {
    const accountId = String(req.body?.accountId || "").slice(0, 80);
    const modo = String(req.body?.modo || "SEPARADO").toUpperCase();
    const somarEm = modo === "SOMAR" ? String(req.body?.somarEm || "").slice(0, 80) : null;
    if (!accountId || !["SEPARADO", "SOMAR", "ESCONDER"].includes(modo)) {
      return res.status(400).json({ sucesso: false, erro: "Dados inválidos." });
    }
    if (modo === "SOMAR" && (!somarEm || somarEm === accountId)) {
      return res.status(400).json({ sucesso: false, erro: "Escolha em qual cartão somar." });
    }
    const { error } = await supabaseAdmin
      .from("cartoes_agrupamento")
      .upsert({ account_id: accountId, modo, somar_em: somarEm, updated_at: new Date().toISOString() }, { onConflict: "account_id" });
    if (error) throw error;
    res.json({ sucesso: true });
  } catch (erro) {
    console.error("Erro ao salvar agrupamento de cartões:", erro.message);
    res.status(500).json({ sucesso: false, erro: "Não foi possível salvar." });
  }
});

// Somente leitura: cache de 1 minuto para não repetir POST LIST_ACCOUNTS
// a cada abertura da página, sem alterar dados do usuário no Pierre.
let cacheListaFechamentosPierre = { expira: 0, promessa: null };
async function listarFechamentosPierre() {
  const agora = Date.now();
  if (cacheListaFechamentosPierre.promessa && agora < cacheListaFechamentosPierre.expira) {
    return cacheListaFechamentosPierre.promessa;
  }
  const promessa = (async () => {
    const response = await fetch(PIERRE_API_URL + "/manage-closing-date", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + process.env.PIERRE_API_KEY,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({operation: "LIST_ACCOUNTS"}),
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw new Error("HTTP " + response.status);
    const body = await response.json();
    if (body?.success !== true) throw new Error("Resposta não confirmada.");
    return Array.isArray(body?.data?.accounts) ? body.data.accounts : [];
  })();
  cacheListaFechamentosPierre = { expira: agora + 60000, promessa };
  promessa.catch(() => {
    if (cacheListaFechamentosPierre.promessa === promessa) {
      cacheListaFechamentosPierre = { expira: 0, promessa: null };
    }
  });
  return promessa;
}

// O ciclo financeiro do dashboard não determina o vencimento bancário.
// Quando o banco ainda não informou o vencimento, projetar apenas a DATA
// usando a última fatura real; nunca projetar o valor.
function janelaFaturaPierre(cartao, faturas, diaFechamento, hoje) {
  const iso = v => /^\d{4}-\d{2}-\d{2}$/.test(String(v || "").slice(0,10)) ? String(v).slice(0,10) : "";
  const mes = hoje.slice(0,7);
  const id = String(cartao.id || cartao.accountId || "");
  const reais = faturas.filter(f => String(f.accountId) === id && f.virtual !== true && iso(f.dueDate)).sort((a,b)=>iso(b.dueDate).localeCompare(iso(a.dueDate)));
  const ultimo = reais.find(f => iso(f.dueDate) < mes+"-01");
  const noMes = reais.find(f => iso(f.dueDate).slice(0,7) === mes);
  const explicito = iso(cartao.creditData?.balanceDueDate || cartao.balanceDueDate || cartao.creditData?.dueDate);
  const dataMes = (base, delta, dia) => {
    const [y,m] = base.split("-").map(Number);
    const d = new Date(Date.UTC(y,m-1+delta,1));
    const max = new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)).getUTCDate();
    d.setUTCDate(Math.min(dia,max));
    return d.toISOString().slice(0,10);
  };
  const vencimento = explicito && explicito.slice(0,7) >= mes ? explicito :
    noMes ? iso(noMes.dueDate) :
    ultimo ? dataMes(mes,0,Number(iso(ultimo.dueDate).slice(8,10))) : "";
  if (!vencimento || !Number.isInteger(diaFechamento) || diaFechamento<1 || diaFechamento>31) return {vencimento};
  const mesVenc = vencimento.slice(0,7);
  let fim = dataMes(mesVenc,0,diaFechamento);
  if (fim >= vencimento) fim = dataMes(mesVenc,-1,diaFechamento);
  const inicio = dataMes(fim.slice(0,7),-1,diaFechamento);
  return {vencimento,inicio,fim,vencimentoEstimado: vencimento !== explicito && !noMes};
}

// A API retorna um envelope agregado e os dados individuais em accounts.
function extrairResumoPierre(dados, idEsperado, cartao) {
  const entradas = [];
  const valor = v => v == null || String(v).trim() === "" || !Number.isFinite(Number(v)) ? null : Math.abs(Number(v));
  function coletar(no, profundidade = 0, idPai = "") {
    if (!no || typeof no !== "object" || profundidade > 4 || no.success === false) return;
    if (Array.isArray(no)) { no.forEach(x=>coletar(x,profundidade+1,idPai)); return; }
    if (Array.isArray(no.accounts) && no.accounts.length) {
      no.accounts.forEach(x=>coletar(x,profundidade+1,""));
      return;
    }
    const id = String(no.account_id || no.accountId || idPai || "");
    const conta = id || (idEsperado && profundidade === 0 ? idEsperado : "");
    if (conta && (!idEsperado || conta === idEsperado)) {
      const calculado = valor(no.calculated_bill_amount ?? no.calculatedBillAmount);
      const aproximado = valor(no.approx_current_bill_amount ?? no.approxCurrentBillAmount);
      const informado = valor(no.current_bill_amount ?? no.currentBillAmount);
      const total = valor(no.totalAmount);
      const saldo = valor(cartao?.balance ?? cartao?.accountBalance);
      const usado = valor(no.used_credit_limit ?? no.usedCreditLimit);
      const pareceSaldo = v => v !== null && v > 0 && [saldo,usado].some(s=>s !== null && Math.abs(s-v)<0.005);
      const oficial = no.isOfficialBillAmount === true;
      // O campo current_bill_amount/totalAmount já coincidiu com toda a dívida
      // do cartão em produção. Não tratá-lo como fatura se houver esse conflito.
      const oficialCandidato = informado ?? total;
      let escolhido = null, fonte = "", confirmado = false;
      if (oficial && oficialCandidato !== null && !pareceSaldo(oficialCandidato)) {
        escolhido=oficialCandidato; fonte="VALOR_OFICIAL"; confirmado=true;
      } else if (calculado !== null) {
        escolhido=calculado; fonte="CALCULATED_BILL_AMOUNT";
      } else if (aproximado !== null && !pareceSaldo(aproximado)) {
        escolhido=aproximado; fonte="APPROX_CURRENT_BILL_AMOUNT";
      } else if (!oficial && informado !== null && !pareceSaldo(informado)) {
        escolhido=informado; fonte="CURRENT_BILL_AMOUNT";
      } else if (total !== null && !pareceSaldo(total) && no.isOfficialBillAmount !== undefined) {
        escolhido=total; fonte="TOTAL_AMOUNT";
      }
      // Zero em uma consulta sem movimentos não confirma uma fatura zerada.
      // Se existe saldo devedor e a fonte não é oficial, sinalizar indisponível.
      const quantidade = Number(no.transactionCount ?? no.totalTransactions ?? (Array.isArray(no.transactions) ? no.transactions.length : 0));
      if (escolhido === 0 && !confirmado && (saldo > 0 || usado > 0) && quantidade === 0) escolhido = null;
      if (escolhido !== null) {
        entradas.push({...no,account_id:conta,approx_current_bill_amount:escolhido,
          isOfficialBillAmount:confirmado,fonte_valor:fonte,
          dueDate:no.balance_due_date || no.due_date || no.dueDate || no.balanceDueDate || null,
          period_start:no.period_start || no.periodStart || null,
          period_end:no.period_end || no.periodEnd || null});
        return;
      }
    }
    for (const [chave,filho] of Object.entries(no)) {
      if (["transactions","creditData"].includes(chave) || !filho || typeof filho !== "object") continue;
      coletar(filho,profundidade+1,id || (/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(chave)?chave:""));
    }
  }
  if (dados?.success !== false) coletar(dados?.data);
  return entradas;
}

// Fatura que ACABOU DE FECHAR e que o get-bills ainda não devolve.
// Reproduz a conta do painel do Pierre (conferida em 07/12/2026 com os
// cartões Inter, Nubank e Itaú): soma as transações da fatura nova e
// desconta créditos/estornos, sem contar o pagamento da fatura anterior.
function calcularFaturasRecemFechadas(faturas, transacoes, hojeISO) {
  const resultado = [];
  const porConta = new Map();
  for (const f of faturas) {
    if (f?.virtual === true || f?.sincronizada === true || !f?.accountId || !f?.billClosingDate || !f?.dueDate) continue;
    const id = String(f.accountId);
    if (!porConta.has(id)) porConta.set(id, []);
    porConta.get(id).push(f);
  }
  const somarMes = (iso, n) => {
    const [a, m, d] = iso.slice(0, 10).split("-").map(Number);
    const ultimo = new Date(Date.UTC(a, m - 1 + n + 1, 0)).getUTCDate();
    return new Date(Date.UTC(a, m - 1 + n, Math.min(d, ultimo))).toISOString().slice(0, 10);
  };
  for (const [id, lista] of porConta) {
    lista.sort((a, b) => String(b.billClosingDate).localeCompare(String(a.billClosingDate)));
    const ultima = lista[0];
    const fechAnterior = String(ultima.billClosingDate).slice(0, 10);
    const fechAtual = somarMes(fechAnterior, 1);
    const vencimento = somarMes(String(ultima.dueDate).slice(0, 10), 1);
    const mesVenc = vencimento.slice(0, 7);
    // Enquanto o get-bills não trouxer essa fatura. Antes do fechamento ela
    // ainda está aberta (pode ser R$ 0,00 se não houve compras).
    const aberta = fechAtual > hojeISO;
    if (lista.some(f => String(f.dueDate).slice(0, 7) === mesVenc)) continue;

    const totaisFechados = new Set(lista.map(f => Math.abs(Number(f.totalAmount) || 0).toFixed(2)));
    const doCartao = transacoes.filter(t => String(t.account_id || t.accountId) === id && !String(t.bill_due_date || "").trim());
    const cc = t => t.credit_card_data || t.creditCardData || {};
    const data = t => String(t.date || "").slice(0, 10);
    const naJanela = t => data(t) > fechAnterior && data(t) <= fechAtual;

    // billId da fatura nova = o que mais aparece dentro da janela de fechamento
    const contagem = new Map();
    for (const t of doCartao) {
      const b = cc(t).billId || t.bill_id;
      if (b && naJanela(t)) contagem.set(b, (contagem.get(b) || 0) + 1);
    }
    const billNovo = [...contagem.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || null;

    const incluidas = doCartao.filter(t => {
      const b = cc(t).billId || t.bill_id;
      if (b) return b === billNovo;
      const previsao = String(cc(t).billForecastDate || "").slice(0, 7);
      if (previsao === mesVenc) return true;
      return (!previsao || previsao < mesVenc) && naJanela(t);
    });

    const ehPagamento = t => {
      const v = Number(t.amount || 0);
      if (v >= 0) return false;
      const texto = [t.description, t.original_description, t.category, t.operation_type, t.operationType].join(" ");
      return /pagamento|pagto|pgto|payment|pag fat/i.test(texto) || totaisFechados.has(Math.abs(v).toFixed(2));
    };
    let total = incluidas.filter(t => !ehPagamento(t)).reduce((s, t) => s + Number(t.amount || 0), 0);

    // Parcelas que continuam: compra parcelada na fatura anterior (ex.: 3/10)
    // cuja próxima parcela (4/10) o banco ainda não mandou.
    const parcelaInfo = t => {
      const c = cc(t);
      let n = Number(c.installmentNumber), de = Number(c.totalInstallments);
      if (!(n >= 1 && de > 1)) {
        const m = String(t.description || "").match(/(\d{1,2})\s*(?:\/|de)\s*(\d{1,2})/i);
        if (m) { n = Number(m[1]); de = Number(m[2]); }
      }
      return n >= 1 && de > n - 1 && de > 1 ? { n, de } : null;
    };
    const baseDesc = t => String(t.description || t.original_description || "")
      .toLowerCase().replace(/(\d{1,2})\s*(?:\/|de)\s*(\d{1,2})/gi, "").replace(/parcela/gi, "").replace(/\s+/g, " ").trim();
    const jaTem = new Set(incluidas.map(t => { const p = parcelaInfo(t); return p ? baseDesc(t) + "#" + p.n : null; }).filter(Boolean));
    const vencAnterior = String(ultima.dueDate).slice(0, 10);
    const billAnterior = ultima.id ? String(ultima.id) : null;
    const daAnterior = transacoes.filter(t => {
      if (String(t.account_id || t.accountId) !== id || Number(t.amount || 0) <= 0) return false;
      const b = cc(t).billId || t.bill_id;
      return String(t.bill_due_date || "").slice(0, 10) === vencAnterior || (billAnterior && b === billAnterior);
    });
    let previstas = 0;
    // Só na fatura ainda aberta: depois do fechamento o banco já manda as parcelas.
    for (const t of (aberta ? daAnterior : [])) {
      const p = parcelaInfo(t);
      if (!p || p.n >= p.de) continue;
      const chave = baseDesc(t) + "#" + (p.n + 1);
      if (jaTem.has(chave)) continue;
      jaTem.add(chave);
      previstas += Number(t.amount || 0);
    }
    total += previstas;
    const valor = Math.round(Math.max(total, 0) * 100) / 100;

    resultado.push({
      id: "fechada-" + id + "-" + mesVenc,
      accountId: id,
      billClosingDate: fechAtual + "T00:00:00.000Z",
      dueDate: vencimento + "T00:00:00.000Z",
      totalAmount: String(valor),
      totalAmountCurrencyCode: "BRL",
      minimumPaymentAmount: null,
      status: null,
      virtual: false,
      calculadaPierre: true,
      aberta,
      oficial: false,
      origem: "transacoes-pierre",
      transacoesConsideradas: incluidas.length,
      parcelasPrevistas: Math.round(previstas * 100) / 100,
    });
  }
  return resultado;
}

async function consultarFaturas(req, res) {
  try {
    const accountId = req.query.accountId || null;

    // ==========================================
    // BUSCAR FATURAS DO PIERRE
    // ==========================================

    const avisosFaturas = [];
    let faturas = [];
    try {
      const dadosFaturas = await pierreRequest(
        "get-bills",
        accountId ? { accountId } : {},
      );
      faturas = Array.isArray(dadosFaturas?.data) ? dadosFaturas.data : [];
    } catch (erroPierre) {
      console.warn("Pierre get-bills indisponível:", erroPierre.message);
      avisosFaturas.push("Não foi possível consultar as faturas recentes no Pierre. Os dados disponíveis podem estar desatualizados.");
    }

    // Não criar faturas virtuais a partir do mês anterior.
    // O total de uma fatura futura depende de lançamentos, pagamentos, juros
    // e parcelas reais que nem sempre estão disponíveis via Open Finance.
    // Mantemos somente faturas vindas do Pierre ou salvas previamente.

    // ==========================================
    // RESUMO DE FATURA ABERTA: restaurar consulta geral como primeira opção.
    // Somente valores retornados pelo Pierre; nunca converter ausência em zero.
    // ==========================================

    const resumoPorConta = new Map();
    const mesFaturaAtualPorConta = new Map();
    const janelasPorConta = new Map();
    const hojeBancario = new Date().toLocaleDateString("sv-SE",{timeZone:"America/Sao_Paulo"});
    function incorporarResumos(dados, idEsperado = null, cartao = null) {
      const entradas = extrairResumoPierre(dados,idEsperado,cartao);
      console.info("[PIERRE_FATURAS] resposta", JSON.stringify({
        individual: Boolean(idEsperado), success: dados?.success ?? null,
        formato: Array.isArray(dados?.data) ? "array" : typeof dados?.data,
        quantidade: entradas.length,
        campos: entradas[0] && typeof entradas[0] === "object" ? Object.keys(entradas[0]).slice(0, 40) : [],
        camposObjeto: dados?.data && !Array.isArray(dados.data) && typeof dados.data === "object" ? Object.keys(dados.data).filter(k => /^[a-zA-Z_]{1,50}$/.test(k)).slice(0, 30) : [],
        camposConta: Array.isArray(dados?.data?.accounts) && dados.data.accounts[0] && typeof dados.data.accounts[0] === "object" ? Object.keys(dados.data.accounts[0]).slice(0, 30) : [],
        comValor: entradas.filter(x => (x?.approx_current_bill_amount ?? x?.approxCurrentBillAmount) != null).length
      }));
      if (dados?.success === false) return;
      for (const resumo of entradas) {
        const id = String(resumo?.account_id || resumo?.accountId || "");
        const bruto = resumo?.approx_current_bill_amount ?? resumo?.approxCurrentBillAmount;
        if (!id || (accountId && id !== String(accountId)) ||
            (idEsperado && id !== idEsperado) || resumoPorConta.has(id) ||
            bruto == null || String(bruto).trim() === "" ||
            !Number.isFinite(Number(bruto))) continue;
        const periodoValido = resumo.period_start && resumo.period_end &&
          String(resumo.period_start).slice(0, 10) < String(resumo.period_end).slice(0, 10);
        resumoPorConta.set(id, {
          ...resumo,
          account_id: id,
          approx_current_bill_amount: Number(bruto),
          credit_limit: resumo.credit_limit ?? resumo.creditLimit ?? cartao?.creditData?.creditLimit ?? cartao?.creditData?.limit ?? null,
          available_credit_limit: resumo.available_credit_limit ?? resumo.availableCreditLimit ?? cartao?.creditData?.availableCreditLimit ?? cartao?.creditData?.availableLimit ?? null,
          period_start: periodoValido ? resumo.period_start : null,
          period_end: periodoValido ? resumo.period_end : null,
          closing_day: Number(resumo.closing_day ?? resumo.closingDay) || null,
          notice: String(dados.notice || ""),
          transactionsInfo: String(dados.transactionsInfo || ""),
          recommendations: String(dados.recommendations || ""),
          consultado_em: String(dados.timestamp || new Date().toISOString()),
          tipo_valor: resumo.isOfficialBillAmount === true ? "FATURA_OFICIAL" : "ESTIMATIVA_FATURA_ABERTA",
        });
      }
    }

    // ==========================================
    // RESUMO POR CARTÃO, SEMPRE COM O DIA DE FECHAMENTO
    // Orientação do suporte do Pierre (26/11/2026):
    // - a consulta geral sem fechamento cadastrado volta só com recomendação;
    // - a consulta só com accountId usa "7 dias antes do vencimento" como
    //   fechamento e erra o valor em silêncio;
    // - o certo é get-bill-summary por cartão com accountId + closingDay
    //   (inteiro 1-31). O valor vem em approx_current_bill_amount e o id em
    //   account_id. Fatura zerada num cartão sem ciclo aberto é resposta válida.
    // Dia de fechamento, nesta ordem: o cadastrado no Pierre (LIST_ACCOUNTS),
    // o dia da última fatura fechada (get-bills) e o creditData.balanceCloseDate.
    // ==========================================
    try {
      const [respostaContas, fechamentosCadastrados] = await Promise.all([
        pierreRequest("get-accounts"),
        listarFechamentosPierre().catch((erro) => {
          console.warn("Pierre LIST_ACCOUNTS indisponível:", erro.message);
          return [];
        }),
      ]);

      const diaCadastrado = new Map();
      for (const conta of fechamentosCadastrados) {
        const dia = Number(conta?.closingDay);
        if (conta?.id && conta?.hasClosingDate !== false && Number.isInteger(dia) && dia >= 1 && dia <= 31) {
          diaCadastrado.set(String(conta.id), dia);
        }
      }

      const diaUltimaFatura = new Map();
      for (const fatura of [...faturas].sort((a, b) => String(b.billClosingDate || "").localeCompare(String(a.billClosingDate || "")))) {
        const id = String(fatura?.accountId || "");
        const dia = Number(String(fatura?.billClosingDate || "").slice(8, 10));
        if (id && !diaUltimaFatura.has(id) && dia >= 1 && dia <= 31) diaUltimaFatura.set(id, dia);
      }

      const contasBrutas = Array.isArray(respostaContas?.data) ? respostaContas.data : [];
      const ids = new Set();
      const cartoes = contasBrutas.filter((c) => {
        const id = String(c?.id || c?.accountId || "");
        const tipo = String(c?.type || c?.accountType || "").toUpperCase();
        if (!id || tipo !== "CREDIT" || c?.itemIsActive === false || c?.isActive === false ||
            (accountId && id !== String(accountId)) || ids.has(id)) return false;
        ids.add(id);
        return true;
      }).slice(0, 20);

      for (const c of cartoes) {
        const id = String(c.id || c.accountId || "");
        const vencimento =
          c.creditData?.balanceDueDate ||
          c.balanceDueDate ||
          c.creditData?.dueDate ||
          "";
        const mesVencimento = String(vencimento).substring(0, 7);
        if (id && /^\d{4}-\d{2}$/.test(mesVencimento)) {
          mesFaturaAtualPorConta.set(id, mesVencimento);
        }
      }

      const diaDoCartao = (c) => {
        const id = String(c.id || c.accountId);
        if (diaCadastrado.has(id)) return { dia: diaCadastrado.get(id), origem: "cadastrado no Pierre" };
        if (diaUltimaFatura.has(id)) return { dia: diaUltimaFatura.get(id), origem: "última fatura fechada" };
        const credito = c.creditData || {};
        const dia = Number(String(credito.balanceCloseDate || "").slice(8, 10));
        return dia >= 1 && dia <= 31 ? { dia, origem: "fechamento informado pelo banco" } : { dia: null, origem: null };
      };

      // Preferir a leitura geral do Pierre sem impor datas/fechamento.
      // Associar cada valor somente ao seu cartão, com o saldo original para
      // impedir que o limite utilizado seja confundido com a fatura.
      try {
        const geral = await pierreRequest("get-bill-summary",accountId ? {accountId} : {});
        for (const c of cartoes) incorporarResumos(geral,String(c.id || c.accountId),c);
      } catch (erro) {
        console.warn("Resumo geral Pierre indisponível:",erro.message);
      }

      const respostas = await Promise.allSettled(cartoes.map((c) => {
        const { dia } = diaDoCartao(c);
        const params = { accountId: String(c.id || c.accountId) };
        if (dia) params.closingDay = dia;
        const janela = janelaFaturaPierre(c, faturas, dia, hojeBancario);
        janelasPorConta.set(params.accountId, janela);
        if (janela.vencimento) mesFaturaAtualPorConta.set(params.accountId, janela.vencimento.slice(0,7));
        if (resumoPorConta.has(params.accountId)) return null;
        return pierreRequest("get-bill-summary", params);
      }));

      respostas.forEach((resposta, i) => {
        const c = cartoes[i];
        const id = String(c.id || c.accountId);
        if (resposta.status === "fulfilled") {
          if (resposta.value) incorporarResumos(resposta.value, id, c);
          const resumo = resumoPorConta.get(id);
          if (resumo) {
            const { dia, origem } = diaDoCartao(c);
            resumo.closing_day = resumo.closing_day || dia;
            resumo.origem_fechamento = origem;
            resumo.credit_limit ??= c.creditData?.creditLimit ?? null;
            resumo.available_credit_limit ??= c.creditData?.availableCreditLimit ?? null;
          }
        }
      });

      // Se o resumo automático já avançou para o ciclo seguinte, solicitar
      // explicitamente o período que termina no fechamento da fatura a vencer.
      // startDate/endDate são parâmetros da API get-bill-summary.
      await Promise.allSettled(cartoes.map(async c => {
        const id = String(c.id || c.accountId);
        const janela = janelasPorConta.get(id);
        const atual = resumoPorConta.get(id);
        if (!janela?.vencimento || !janela?.inicio || !janela?.fim) return;
        const fimAtual = String(atual?.period_end || atual?.periodEnd || "").slice(0,10);
        const vencAtual = String(atual?.dueDate || atual?.balanceDueDate || atual?.due_date || "").slice(0,10);
        // Divergência de alguns dias no vencimento previsto não significa
        // outro mês de fatura; use a data real devolvida pela fonte.
        if (!(fimAtual > (vencAtual.slice(0,7) === janela.vencimento.slice(0,7) ? vencAtual : janela.vencimento) || (vencAtual && vencAtual.slice(0,7) > janela.vencimento.slice(0,7)))) return;
        // Não publicar estimativa sabidamente de outro ciclo se a consulta falhar.
        resumoPorConta.delete(id);
        try {
          const dados = await pierreRequest("get-bill-summary", {
            accountId:id, startDate:janela.inicio+"T00:00:00-03:00", endDate:janela.fim+"T23:59:59-03:00",
          });
          incorporarResumos(dados,id,c);
          const corrigido = resumoPorConta.get(id);
          if (corrigido) {
            const fim = String(corrigido.period_end || corrigido.periodEnd || "").slice(0,10);
            if (fim && fim > janela.vencimento) resumoPorConta.delete(id);
            else {
              corrigido.period_start = corrigido.period_start || janela.inicio;
              corrigido.period_end = corrigido.period_end || janela.fim;
              corrigido.origem_fechamento = "período específico da fatura";
              corrigido.closing_day = diaDoCartao(c).dia;
            }
          }
        } catch (erro) {
          console.warn("Resumo do ciclo de vencimento indisponível:",erro.message);
        }
      }));

      // Último recurso: consulta geral para algum cartão que ficou sem valor
      const semResumo = cartoes.filter((c) => !resumoPorConta.has(String(c.id || c.accountId)));
      if (semResumo.length) {
        try {
          const geral = await pierreRequest("get-bill-summary", accountId ? { accountId } : {});
          for (const c of semResumo) incorporarResumos(geral,String(c.id || c.accountId),c);
        } catch (erroGeral) {
          console.warn("Pierre get-bill-summary geral indisponível:", erroGeral.message);
        }
      }

      const aindaSem = cartoes.filter((c) => !resumoPorConta.has(String(c.id || c.accountId)));
      console.info("[PIERRE_FATURAS] cobertura", JSON.stringify({
        cartoesAtivos: cartoes.length,
        resumosValidos: resumoPorConta.size,
        comFechamento: cartoes.filter((c) => diaDoCartao(c).dia).length,
        faltantes: aindaSem.length,
        consultasRejeitadas: respostas.filter((x) => x.status === "rejected").length,
      }));
      if (aindaSem.length) {
        avisosFaturas.push("Sem resumo atual para " + aindaSem.length + " cartão(ões). Confira no banco.");
      }
    } catch (erroContas) {
      console.warn("Consulta das faturas abertas indisponível:", erroContas.message);
      avisosFaturas.push("Não foi possível consultar as faturas abertas no Pierre agora.");
    }
    for (const [id,resumo] of resumoPorConta) {
      const janela = janelasPorConta.get(id);
      const venc = janela?.vencimento || "";
      const fim = String(resumo.period_end || resumo.periodEnd || "").slice(0,10);
      const informado = String(resumo.dueDate || resumo.balanceDueDate || resumo.due_date || "").slice(0,10);
      const informadoAtual = informado && informado.slice(0,7) >= hojeBancario.slice(0,7);
      const vencComparacao = informadoAtual && informado.slice(0,7) === venc.slice(0,7) ? informado : venc;
      if (venc && ((fim && fim > vencComparacao) || (informadoAtual && informado.slice(0,7) > venc.slice(0,7)))) {
        resumoPorConta.delete(id);
        avisosFaturas.push("Resumo de outro ciclo descartado; confirme o vencimento no banco.");
        continue;
      }
      resumo.vencimento_referencia = informadoAtual ? informado : venc || null;
      resumo.vencimento_estimado = !informadoAtual && janela?.vencimentoEstimado === true;
      // Valores retornados diretamente, sem registrar dados de transações nos logs.
      console.info("[PIERRE_FATURA_VALIDACAO]",JSON.stringify({
        account_id:id,valor:resumo.approx_current_bill_amount,fonte:resumo.fonte_valor,
        vencimento:resumo.vencimento_referencia,period_start:resumo.period_start,period_end:resumo.period_end,
        quantidade:resumo.transactionCount ?? resumo.totalTransactions ?? null
      }));
    }
    if ([...resumoPorConta.values()].some(r=>r.tipo_valor !== "FATURA_OFICIAL")) {
      avisosFaturas.push("Faturas estimadas pelo Pierre podem sofrer atraso do Open Finance.");
    }

    const resumos = [...resumoPorConta.values()];

    // ==========================================
    // FATURAS SINCRONIZADAS DO PAINEL DO PIERRE
    // ==========================================

    let consultaSincronizadas = supabaseAdmin
      .from("faturas_sincronizadas")
      .select("*");

    if (accountId) {
      consultaSincronizadas = consultaSincronizadas.eq(
        "account_id",
        String(accountId),
      );
    }

    const {
      data: faturasSincronizadas,
      error: erroFaturasSincronizadas,
    } = await consultaSincronizadas;

    if (erroFaturasSincronizadas) {
      console.warn("Falha ao consultar faturas salvas:", erroFaturasSincronizadas.message);
      avisosFaturas.push("Não foi possível consultar as faturas sincronizadas anteriormente.");
    }

    for (const sincronizada of faturasSincronizadas || []) {
      if (
        !sincronizada.account_id ||
        !sincronizada.competencia ||
        !sincronizada.data_vencimento
      ) {
        continue;
      }

      const competencia = String(sincronizada.competencia);

      const diaFechamento = Math.min(
        Math.max(Number(sincronizada.dia_fechamento) || 1, 1),
        28,
      );

      const dataFechamento =
        `${competencia}-${String(diaFechamento).padStart(2, "0")}` +
        "T00:00:00.000Z";

      const dataVencimento =
        String(sincronizada.data_vencimento).substring(0, 10) +
        "T00:00:00.000Z";

      const faturaSincronizada = {
        id:
          `sincronizada-${sincronizada.account_id}-` +
          competencia,

        accountId: String(sincronizada.account_id),

        billClosingDate: dataFechamento,

        dueDate: dataVencimento,

        totalAmount: String(
          Number(sincronizada.valor_fatura) || 0,
        ),

        totalAmountCurrencyCode: "BRL",

        minimumPaymentAmount: String(
          Number(sincronizada.pagamento_minimo) || 0,
        ),

        // get-bills não fornece status de pagamento.
        status: null,

        virtual: false,

        sincronizada: true,
        atualizadaEm: sincronizada.atualizado_em || null,

        oficial: sincronizada.oficial === true,

        estimada: sincronizada.estimada === true,

        origem:
          sincronizada.origem || "pierre-dashboard",
      };

      const indiceExistente = faturas.findIndex((fatura) => {
        return (
          String(fatura.accountId) ===
            String(sincronizada.account_id) &&
          String(fatura.dueDate || "").substring(0, 7) ===
            competencia
        );
      });

      if (indiceExistente < 0) {
        // Preserva o registro do banco se ambos existirem para o mesmo mês.
        // O snapshot salvo não deve substituir uma fatura recuperada do Pierre.
        faturas.push(faturaSincronizada);
      }
    }

    // Fatura recém-fechada (entre o fechamento e o get-bills atualizar)
    try {
      const hojeISO = new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
      const inicioTx = new Date(Date.now() - 100 * 86400000).toISOString().slice(0, 10);
      const fimTx = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
      const respTx = await pierreRequest("get-transactions", { startDate: inicioTx, endDate: fimTx, format: "raw" });
      const listaTx = Array.isArray(respTx?.data) ? respTx.data : [];
      for (const nova of calcularFaturasRecemFechadas(faturas, listaTx, hojeISO)) {
        if (accountId && String(nova.accountId) !== String(accountId)) continue;
        const i = faturas.findIndex(f => String(f.accountId) === nova.accountId && String(f.dueDate || "").slice(0, 7) === nova.dueDate.slice(0, 7));
        if (i >= 0) {
          if (faturas[i].sincronizada === true && faturas[i].oficial !== true) faturas[i] = nova;
        } else {
          faturas.push(nova);
        }
      }
    } catch (erroTx) {
      console.warn("Não foi possível calcular a fatura recém-fechada:", erroTx.message);
    }

    // Ajustes manuais por cartão e competência. O valor original do Pierre
    // permanece na resposta para comparação e auditoria.
    const { data: ajustesFaturasManuais, error: erroAjustesFaturasManuais } =
      await supabaseAdmin
        .from("fatura_ajustes")
        .select("cartao_id, mes_fatura, valor")
        .eq("user_id", req.usuario.id);

    if (erroAjustesFaturasManuais) {
      console.warn("Falha ao consultar ajustes manuais de fatura:", erroAjustesFaturasManuais.message);
    } else {
      const ajustesPorChave = new Map(
        (ajustesFaturasManuais || []).map((ajuste) => [
          String(ajuste.cartao_id) + ":" + String(ajuste.mes_fatura),
          ajuste,
        ]),
      );

      for (const resumo of resumos) {
        const id = String(resumo.account_id || resumo.accountId || "");
        const datasFatura = faturas
          .filter((f) => String(f.accountId || "") === id)
          .map((f) => String(f.dueDate || "").substring(0, 10))
          .filter((data) => /^\d{4}-\d{2}-\d{2}$/.test(data))
          .sort();
        const hoje = new Date().toISOString().substring(0, 10);
        const proximaFatura = datasFatura.find((data) => data >= hoje);
        const ultimaFatura = datasFatura[datasFatura.length - 1] || "";
        let mesSeguinte = "";
        if (ultimaFatura) {
          const [ano, mes] = ultimaFatura.split("-").map(Number);
          const anoSeguinte = mes === 12 ? ano + 1 : ano;
          const mesSeguinteNumero = mes === 12 ? 1 : mes + 1;
          mesSeguinte = String(anoSeguinte) + "-" + String(mesSeguinteNumero).padStart(2, "0");
        }
        const mesResumo =
          String(resumo.vencimento_referencia || resumo.dueDate || resumo.balanceDueDate || "").substring(0, 7) ||
          mesFaturaAtualPorConta.get(id) ||
          (proximaFatura ? proximaFatura.substring(0, 7) : "") ||
          mesSeguinte;
        const ajuste = ajustesPorChave.get(id + ":" + mesResumo);
        if (!ajuste) continue;

        resumo.valorOriginalPierre =
          resumo.approx_current_bill_amount ??
          resumo.approxCurrentBillAmount ??
          null;
        // Manter a anotação manual auditável; uma fonte oficial nova prevalece.
        resumo.valorAjusteManual = Number(ajuste.valor) || 0;
        // Conservar o ajuste histórico para auditoria, sem substituir a resposta do Pierre.
        resumo.ajusteManual = false;
      }

      for (const fatura of faturas) {
        const id = String(fatura.accountId || "");
        const mesFatura = String(fatura.dueDate || "").substring(0, 7);
        const ajuste = ajustesPorChave.get(id + ":" + mesFatura);
        if (!ajuste) continue;

        fatura.valorOriginalPierre = fatura.totalAmount ?? fatura.valor ?? null;
        fatura.valorAjusteManual = Number(ajuste.valor) || 0;
        fatura.ajusteManual = fatura.sincronizada === true && fatura.oficial !== true;
        if (fatura.ajusteManual) fatura.totalAmount = String(fatura.valorAjusteManual);
        fatura.totalAmountCurrencyCode = fatura.totalAmountCurrencyCode || "BRL";
      }
    }

    // ==========================================
    // ORDENAR FATURAS E SINALIZAR FALTA DE RESUMO ATUAL
    // ==========================================

    if (!resumos.length) {
      avisosFaturas.push("O Pierre não informou resumos de fatura aberta; somente histórico de faturas fechadas está disponível.");
    }
    if (!faturas.length) {
      avisosFaturas.push("Nenhuma fatura foi retornada ou estava salva; verifique a conexão do cartão.");
    }
    faturas.sort((a, b) => new Date(b.dueDate) - new Date(a.dueDate));

    // ==========================================
    // RETORNAR
    // ==========================================

    res.json({
      sucesso: true,

      faturas,

      resumos,

      quantidade: faturas.length,

      quantidadeResumos: resumos.length,
      parcial: avisosFaturas.length > 0,
      avisos: avisosFaturas,
    });
  } catch (erro) {
    console.error("Erro ao buscar faturas:", erro.message);

    res.status(500).json({
      sucesso: false,

      erro: erro.message,
    });
  }
}
app.get("/api/bills", exigirAdmin, consultarFaturas);

app.put("/api/bills/manual-adjustment", exigirAdmin, async (req, res) => {
  try {
    const accountId = String(req.body?.accountId || "").trim();
    const periodKey = String(req.body?.periodKey || "").trim();
    const value = Number(req.body?.value);
    const partes = periodKey.match(/^(\d{4})-(\d{2})$/);

    if (!accountId || accountId.length > 200 || !partes ||
        Number(partes[2]) < 1 || Number(partes[2]) > 12 ||
        !Number.isFinite(value) || value < 0 || value > 100000000) {
      return res.status(400).json({
        sucesso: false,
        erro: "Cartão, competência ou valor inválido.",
      });
    }

    const { data: existentes, error: erroBusca } = await supabaseAdmin
      .from("fatura_ajustes")
      .select("id")
      .eq("user_id", req.usuario.id)
      .eq("cartao_id", accountId)
      .eq("mes_fatura", periodKey)
      .order("updated_at", { ascending: false })
      .limit(1);

    if (erroBusca) throw erroBusca;

    const existente = existentes?.[0];
    const consulta = existente
      ? supabaseAdmin
          .from("fatura_ajustes")
          .update({ valor, updated_at: new Date().toISOString() })
          .eq("id", existente.id)
      : supabaseAdmin
          .from("fatura_ajustes")
          .insert({
            user_id: req.usuario.id,
            cartao_id: accountId,
            mes_fatura: periodKey,
            valor,
          });

    const { error: erroGravacao } = await consulta;
    if (erroGravacao) throw erroGravacao;

    res.json({ sucesso: true, accountId, periodKey, value });
  } catch (erro) {
    console.error("Erro ao salvar ajuste manual da fatura:", erro.message);
    res.status(500).json({
      sucesso: false,
      erro: "Não foi possível salvar o valor manual da fatura.",
    });
  }
});

app.delete("/api/bills/manual-adjustment", exigirAdmin, async (req, res) => {
  try {
    const accountId = String(req.body?.accountId || "").trim();
    const periodKey = String(req.body?.periodKey || "").trim();

    if (!accountId || accountId.length > 200 || !/^\d{4}-\d{2}$/.test(periodKey)) {
      return res.status(400).json({
        sucesso: false,
        erro: "Cartão ou competência inválida.",
      });
    }

    const { data, error } = await supabaseAdmin
      .from("fatura_ajustes")
      .delete()
      .eq("user_id", req.usuario.id)
      .eq("cartao_id", accountId)
      .eq("mes_fatura", periodKey)
      .select("id");

    if (error) throw error;
    res.json({ sucesso: true, removidos: data?.length || 0 });
  } catch (erro) {
    console.error("Erro ao remover ajuste manual da fatura:", erro.message);
    res.status(500).json({
      sucesso: false,
      erro: "Não foi possível remover o ajuste manual da fatura.",
    });
  }
});

// ==========================================
// TRANSAÇÕES
// ==========================================

app.get("/api/transactions", exigirAdmin, async (req, res) => {
  try {
    const hoje = new Date();

    const tresMesesAtras = new Date(hoje);

    tresMesesAtras.setMonth(tresMesesAtras.getMonth() - 3);

    const dataInicio =
      req.query.startDate || tresMesesAtras.toISOString().slice(0, 10);

    const fimBusca =
  new Date(hoje);

fimBusca.setDate(
  fimBusca.getDate() + 1
);

const dataFim =
  req.query.endDate ||
  fimBusca
    .toISOString()
    .slice(0, 10);

    const dados = await pierreRequest("get-transactions", {
      startDate: dataInicio,

      endDate: dataFim,

      format: "raw",
    });

    const transacoesBrutas =
      Array.isArray(dados.data) ? dados.data : [];

    // O Pierre eventualmente retorna transações fora
    // do período solicitado. Garantimos o filtro aqui
    // antes de enviar os dados para o frontend.
    const transacoes = transacoesBrutas.filter((transacao) => {
      const dataTransacao =
        String(transacao.date || "").substring(0, 10);

      if (!dataTransacao) {
        return false;
      }

      if (dataInicio && dataTransacao < dataInicio) {
        return false;
      }

      // endDate é tratado como limite exclusivo.
      if (dataFim && dataTransacao >= dataFim) {
        return false;
      }

      return true;
    });

    // ==========================================
    // FORMATAR TRANSAÇÕES
    // ==========================================

    const transacoesFormatadas = transacoes.map((transacao) => ({
      id: transacao.id,

      descricao: transacao.description || "Transação",

      categoria: transacao.category || "Sem categoria",

      valor: Number(transacao.amount || 0),

      data: transacao.date || "",

      tipo:
        transacao.type ||
        (Number(transacao.amount || 0) >= 0 ? "CREDITO" : "DEBITO"),

      status: transacao.status || "",

      conta: transacao.account_name || transacao.accountName || "Conta",

      tipoConta: transacao.account_type || transacao.accountType || "",

      // ==========================================
      // DADOS ORIGINAIS DO CARTÃO
      // ==========================================

      creditCardData:
        transacao.credit_card_data ||
        transacao.creditCardData ||
        null,

      installmentDueDate:
        transacao.installment_due_date ||
        transacao.installmentDueDate ||
        null,

      originalDescription:
        transacao.original_description ||
        transacao.originalDescription ||
        "",

      merchant: transacao.merchant || null,

      accountId:
        transacao.account_id ||
        transacao.accountId ||
        null,

      accountSubtype:
        transacao.account_subtype ||
        transacao.accountSubtype ||
        "",
    }));

    res.json({
      sucesso: true,

      quantidade: transacoesFormatadas.length,

      dataInicio,

      dataFim,

      transacoes: transacoesFormatadas,
    });
  } catch (erro) {
    console.error("Erro ao buscar transações:", erro.message);

    res.status(500).json({
      sucesso: false,

      erro: erro.message,
    });
  }
});

// ==========================================
// COMPRAS PARCELADAS - PIERRE
// ==========================================

app.get("/api/installments", exigirAdmin, async (req, res) => {
  try {
    const hoje = new Date();

    const inicio = new Date(hoje);
    inicio.setFullYear(inicio.getFullYear() - 5);

    const fim = new Date(hoje);
    fim.setMonth(fim.getMonth() + 24);

    const dataInicio =
      req.query.startDate ||
      inicio.toISOString().slice(0, 10);

    const dataFim =
      req.query.endDate ||
      fim.toISOString().slice(0, 10);

    // ==========================================
    // BUSCAR PARCELAMENTOS
    // ==========================================

    const dadosPierre = await pierreRequest(
      "get-installments",
      {
        startDate: dataInicio,
        endDate: dataFim,
      },
    );

    const compras = Array.isArray(
      dadosPierre?.data?.purchases,
    )
      ? dadosPierre.data.purchases
      : [];

    // ==========================================
// MESCLAR COMPRAS DUPLICADAS DO PIERRE
// ==========================================

const comprasMescladas = [];

for (const compra of compras) {
  const nomeCompra = String(
    compra.description || "",
  )
    .replace(/\d+\s*\/\s*\d+/g, "")
    .trim()
    .toLowerCase();

  const existente = comprasMescladas.find(
    (item) => {
      const nomeExistente = String(
        item.description || "",
      )
        .replace(/\d+\s*\/\s*\d+/g, "")
        .trim()
        .toLowerCase();

      return (
        String(item.accountId || "") ===
          String(compra.accountId || "") &&
        String(item.purchaseDate || "") ===
          String(compra.purchaseDate || "") &&
        Number(item.totalInstallments || 0) ===
          Number(compra.totalInstallments || 0) &&
        nomeExistente === nomeCompra
      );
    },
  );

  if (!existente) {
    comprasMescladas.push({
      ...compra,
      installments: Array.isArray(
        compra.installments,
      )
        ? [...compra.installments]
        : [],
    });

    continue;
  }

  // ========================================
  // MESCLAR AS PARCELAS
  // ========================================

  const mapaParcelas = new Map();

  const adicionarParcelas = (
    origem,
  ) => {
    if (
      !Array.isArray(
        origem.installments,
      )
    ) {
      return;
    }

    for (const parcela of origem.installments) {
      const numero = Number(
        parcela.installmentNumber || 0,
      );

      if (!numero) {
        continue;
      }

      const atual =
        mapaParcelas.get(numero);

      if (!atual) {
        mapaParcelas.set(
          numero,
          { ...parcela },
        );

        continue;
      }

      // Prefere parcela REAL do banco
      // em vez de parcela projetada.

      const atualProjetada =
        atual.isProjected === true;

      const novaProjetada =
        parcela.isProjected === true;

      if (
        atualProjetada &&
        !novaProjetada
      ) {
        mapaParcelas.set(
          numero,
          { ...parcela },
        );
      }
    }
  };

  adicionarParcelas(existente);
  adicionarParcelas(compra);

  existente.installments =
    Array.from(
      mapaParcelas.values(),
    ).sort(
      (a, b) =>
        Number(
          a.installmentNumber || 0,
        ) -
        Number(
          b.installmentNumber || 0,
        ),
    );

  // Usa o maior total informado
  existente.totalInstallments =
    Math.max(
      Number(
        existente.totalInstallments || 0,
      ),
      Number(
        compra.totalInstallments || 0,
      ),
    );

  // Mantém o maior valor pago
  existente.amountPaid =
    Math.max(
      Number(
        existente.amountPaid || 0,
      ),
      Number(
        compra.amountPaid || 0,
      ),
    );

  const restanteInformado =
    Math.max(
      Number(existente.amountRemaining || 0),
      Number(compra.amountRemaining || 0),
    );

  const restanteMapeado =
    existente.installments
      .filter(
        (parcela) =>
          parcela.isPaid !== true,
      )
      .reduce(
        (total, parcela) =>
          total +
          Math.abs(
            Number(
              parcela.amount || 0,
            ),
          ),
        0,
      );

  // Preserva o saldo restante informado pelo Pierre.
  // A lista de installments pode vir incompleta e, por isso,
  // não deve substituir um amountRemaining maior e confiável.
  existente.amountRemaining =
    Math.max(
      restanteInformado,
      restanteMapeado,
    );

  // Preserva o valor-base do parcelamento.
  // A primeira parcela pode ter valor diferente das demais.
  if (
    Number(existente.installmentValue || 0) <= 0 &&
    Number(compra.installmentValue || 0) > 0
  ) {
    existente.installmentValue =
      Number(compra.installmentValue);
  }
}  

    // ==========================================
    // BUSCAR TRANSAÇÕES
    // ==========================================

    let transacoes = [];

    try {
      const dadosTransacoes =
        await pierreRequest(
          "get-transactions",
          {
            startDate: dataInicio,
            endDate: dataFim,
            format: "raw",
          },
        );

      transacoes = Array.isArray(
        dadosTransacoes?.data,
      )
        ? dadosTransacoes.data
        : [];
    } catch (erro) {
      console.warn(
        "Aviso ao buscar transações para parcelamentos:",
        erro.message,
      );
    }

    // ==========================================
    // BUSCAR CARTÕES
    // ==========================================

    const dadosContas =
      await pierreRequest("get-accounts");

    const registros = Array.isArray(
      dadosContas?.data,
    )
      ? dadosContas.data
      : [];

    const cartoes = registros.filter(
      (conta) =>
        conta.type === "CREDIT" &&
        conta.itemIsActive !== false,
    );

    const mapaCartoes = new Map();

    cartoes.forEach((cartao) => {
      mapaCartoes.set(
        String(cartao.id),
        {
          id: cartao.id,

          nome:
            cartao.customName ||
            cartao.name ||
            "Cartão",

          banco:
            cartao.connectorName ||
            cartao.marketingName ||
            "Banco não informado",
        },
      );
    });

    // ==========================================
    // NORMALIZAR DESCRIÇÃO
    // ==========================================

    function normalizarDescricao(valor) {
      return String(valor || "")
        .normalize("NFD")
        .replace(
          /[\u0300-\u036f]/g,
          "",
        )
        .replace(
          /\d+\s*\/\s*\d+/g,
          "",
        )
        .replace(
          /[^a-zA-Z0-9]+/g,
          " ",
        )
        .toLowerCase()
        .trim();
    }

    // ==========================================
    // ENCONTRAR TRANSAÇÕES DA COMPRA
    // ==========================================

   function encontrarTransacoes(compra, descricao) {
  const base =
    normalizarDescricao(descricao);

  if (!base) {
    return [];
  }

  const accountIdCompra =
    compra.accountId ||
    compra.account_id ||
    null;

  return transacoes
    .filter((transacao) => {
      const accountIdTransacao =
        transacao.account_id ||
        transacao.accountId ||
        null;

      // ==========================================
      // PRIMEIRO: MESMO CARTÃO/CONTA
      // ==========================================

      if (
        accountIdCompra &&
        accountIdTransacao &&
        String(accountIdCompra) !==
          String(accountIdTransacao)
      ) {
        return false;
      }

      const info = lerParcela(transacao.description);
      const totalCompra = Number(compra.totalInstallments || compra.totalParcelas || lerParcela(compra.description)?.total || 0);
      if (info && totalCompra > 1 && info.total !== totalCompra) return false;
      if (info && compra.purchaseDate && transacao.date) {
        const inicioEstimado = adicionarMeses(transacao.date, 1 - info.numero);
        const distancia = Math.min(
          Math.abs(new Date(inicioEstimado) - new Date(compra.purchaseDate)),
          Math.abs(new Date(transacao.date) - new Date(compra.purchaseDate)),
        );
        if (Number.isFinite(distancia) && distancia > 45 * 86400000) return false;
      }

      // ==========================================
      // DEPOIS: DESCRIÇÃO
      // ==========================================

      const descricaoTransacao =
        normalizarDescricao(
          transacao.description,
        );

      if (!descricaoTransacao) {
        return false;
      }

      return (
        descricaoTransacao.includes(base) ||
        base.includes(descricaoTransacao)
      );
    })
    .sort((a, b) => {
      const aParcela =
        String(
          a.description || "",
        ).match(
          /(\d+)\s*\/\s*(\d+)/,
        );

      const bParcela =
        String(
          b.description || "",
        ).match(
          /(\d+)\s*\/\s*(\d+)/,
        );

      const numeroA = aParcela
        ? Number(aParcela[1])
        : 9999;

      const numeroB = bParcela
        ? Number(bParcela[1])
        : 9999;

      return numeroA - numeroB;
    });
}

    // get-installments pode omitir compras presentes no histórico bruto.
    // Recupera somente lançamentos parcelados de cartões identificados.
    const transacoesOrdenadas = [...transacoes].sort((a, b) =>
      (lerParcela(a.description)?.numero || 999) -
      (lerParcela(b.description)?.numero || 999),
    );
    for (const transacao of transacoesOrdenadas) {
      const info = lerParcela(transacao.description);
      const accountId = transacao.account_id || transacao.accountId;
      if (!info || info.total <= 1 || !mapaCartoes.has(String(accountId))) continue;
      if (String(transacao.type || "").toUpperCase() === "CREDIT") continue;
      if (!Number.isFinite(Number(transacao.amount)) || Number(transacao.amount) === 0) continue;
      const dataInicioCompra = adicionarMeses(transacao.date, 1 - info.numero);
      if (!dataInicioCompra) continue;

      const jaRepresentada = comprasMescladas.some(compra =>
        encontrarTransacoes(compra, compra.description || compra.name ||
          compra.installments?.[0]?.description || "").includes(transacao),
      );
      if (jaRepresentada) continue;

      comprasMescladas.push({
        id: `recuperada-${accountId}-${transacao.id || normalizarDescricao(transacao.description)}-${dataInicioCompra}`,
        description: String(transacao.description).replace(/\d+\s*\/\s*\d+/g, "").trim(),
        accountId,
        purchaseDate: dataInicioCompra,
        totalInstallments: info.total,
        installments: [],
      });
    }

    // ==========================================
    // FORMATAR COMPRAS
    // ==========================================

    const comprasFormatadas =
  comprasMescladas.map((compra) => {
        let parcelas =
          Array.isArray(
            compra.installments,
          )
            ? compra.installments
                .map((parcela) => ({
                  descricao:
                    parcela.description ||
                    "Parcela",

                  valor: Number(
                    parcela.amount ||
                      0,
                  ),

                  parcelaAtual:
                    Number(
                      parcela.installmentNumber ||
                        0,
                    ),

                  totalParcelas:
                    Number(
                      parcela.totalInstallments ||
                        compra.totalInstallments ||
                        compra.totalParcelas ||
                        0,
                    ),

                  vencimento:
                    parcela.dueDate ||
                    null,

                  status:
                    String(
                      parcela.status ||
                        "PENDING",
                    ).toUpperCase(),

                  categoria:
                    parcela.category ||
                    null,

                  accountId:
                    parcela.accountId ||
                    parcela.account_id ||
                    null,

                  projetada:
                    parcela.isProjected === true,

                  paga:
                    typeof parcela.isPaid === "boolean" ? parcela.isPaid : undefined,
                }))
                .filter(
                  (parcela) =>
                    parcela.parcelaAtual >
                      0 &&
                    parcela.totalParcelas >
                      0,
                )
            : [];

        parcelas.sort(
          (a, b) =>
            a.parcelaAtual -
            b.parcelaAtual,
        );

        // ======================================
        // NOME DA COMPRA
        // ======================================

        const nomeCompra =
          String(
            compra.description ||
              parcelas[0]?.descricao ||
              compra.name ||
              "Compra parcelada",
          )
            .replace(
              /\d+\s*\/\s*\d+/g,
              "",
            )
            .replace(
              /^[-–—:|]+/,
              "",
            )
            .trim();

        // ======================================
        // TRANSAÇÕES RELACIONADAS
        // ======================================

        const transacoesRelacionadas =
          encontrarTransacoes(
            compra,
            nomeCompra,
          );

        // ======================================
        // DESCOBRIR CARTÃO
        // ======================================

        let cartaoId =
          compra.accountId ||
          compra.account_id ||
          parcelas.find(
            (parcela) =>
              parcela.accountId,
          )?.accountId ||
          parcelas.find(
            (parcela) =>
              parcela.accountId,
          )?.account_id ||
          null;

        let transacaoParcela1 =
          transacoesRelacionadas.find(
            (transacao) =>
              lerParcela(transacao.description)?.numero === 1,
          );

        if (
          !transacaoParcela1 &&
          transacoesRelacionadas.length
        ) {
          transacaoParcela1 =
            transacoesRelacionadas[0];
        }

        if (
          !cartaoId &&
          transacaoParcela1
        ) {
          cartaoId =
            transacaoParcela1.account_id ||
            transacaoParcela1.accountId ||
            null;
        }

        const cartao =
          cartaoId
            ? mapaCartoes.get(
                String(cartaoId),
              )
            : null;

        // ======================================
        // CORRIGIR PARCELAMENTO INCOMPLETO
        // ======================================

        const primeiraTransacao =
          transacaoParcela1;

        const matchParcela =
          String(
            primeiraTransacao?.description ||
              "",
          ).match(
            /(\d+)\s*\/\s*(\d+)/,
          );

        const totalParcelasDaTransacao =
          matchParcela
            ? Number(
                matchParcela[2],
              )
            : 0;

        const reconstrucao = reconstruirParcelas(
          compra, parcelas, transacoesRelacionadas, nomeCompra, cartaoId,
        );
        parcelas = reconstrucao.parcelas;

        // ======================================
        // TOTAL DE PARCELAS
        // ======================================

        const totalParcelas =
          Math.max(
            Number(
              compra.totalInstallments ||
              compra.totalParcelas ||
                0,
            ),
            ...parcelas.map(
              (parcela) =>
                Number(
                  parcela.totalParcelas ||
                    0,
                ),
            ),
            totalParcelasDaTransacao,
          );

        // ======================================
        // TOTAL DA COMPRA
        // ======================================

        const valorTotal =
          parcelas.reduce(
            (total, parcela) =>
              total +
              Math.abs(
                Number(
                  parcela.valor ||
                    0,
                ),
              ),
            0,
          ) ||
          Number(
            compra.totalAmount ||
              0,
          );

        // ======================================
        // DATA DA COMPRA
        // ======================================

        const dataCompra =
          compra.purchaseDate ||
          primeiraTransacao?.date ||
          null;

        return {
          id:
            compra.id ||
            `${normalizarDescricao(
              nomeCompra,
            )}-${dataCompra || ""}`,

          nome:
            nomeCompra,

          descricao:
            nomeCompra,

          dataCompra,

          valorTotal: Math.round(valorTotal * 100) / 100,
          valorEstimado: reconstrucao.valorEstimado,

          cartaoId:
            cartao?.id ||
            cartaoId ||
            "",

          cartaoNome:
            cartao?.nome ||
            "Cartão",

          banco:
            cartao?.banco ||
            primeiraTransacao?.account_name ||
            "",

          parcelas,

          totalParcelas,

          categoria:
            parcelas[0]?.categoria ||
            null,
        };
      });

    // ==========================================
// REMOVER DUPLICAÇÕES DE COMPRAS
// ==========================================

function comprasSaoDuplicadas(compraA, compraB) {
  // Mesmo cartão
  if (
    String(compraA.cartaoId || "") !==
    String(compraB.cartaoId || "")
  ) {
    return false;
  }

  // Mesma quantidade de parcelas
  if (
    Number(compraA.totalParcelas || 0) !==
    Number(compraB.totalParcelas || 0)
  ) {
    return false;
  }

  // Nome normalizado
  const nomeA = normalizarDescricao(
    compraA.nome,
  );

  const nomeB = normalizarDescricao(
    compraB.nome,
  );

  const nomesParecidos =
    nomeA === nomeB ||
    nomeA.includes(nomeB) ||
    nomeB.includes(nomeA);

  if (!nomesParecidos) {
    return false;
  }

  // Primeiras parcelas
  const primeiraA =
    compraA.parcelas?.[0];

  const primeiraB =
    compraB.parcelas?.[0];

  if (!primeiraA || !primeiraB) {
    return false;
  }

  // Mesmo número da parcela inicial
  if (
    Number(primeiraA.parcelaAtual || 0) !==
    Number(primeiraB.parcelaAtual || 0)
  ) {
    return false;
  }

  // Datas da primeira parcela
  const vencimentoA =
    String(
      primeiraA.vencimento || "",
    ).slice(0, 10);

  const vencimentoB =
    String(
      primeiraB.vencimento || "",
    ).slice(0, 10);

  // Se as duas datas existem, permite diferença de até 10 dias
  if (vencimentoA && vencimentoB) {
    const dataA = new Date(vencimentoA);
    const dataB = new Date(vencimentoB);

    const diferencaDias =
      Math.abs(
        dataA.getTime() -
        dataB.getTime(),
      ) /
      (1000 * 60 * 60 * 24);

    if (diferencaDias > 10) {
      return false;
    }
  }

  // Valor total
  const valorA = Number(
    compraA.valorTotal || 0,
  );

  const valorB = Number(
    compraB.valorTotal || 0,
  );

  const diferencaTotal =
    Math.abs(valorA - valorB);

  // Se o total for praticamente igual,
  // consideramos a mesma compra.
  if (diferencaTotal <= 5) {
    return true;
  }

  // Caso o total seja diferente,
  // comparamos o valor da primeira parcela.
  const valorParcelaA =
    Number(primeiraA.valor || 0);

  const valorParcelaB =
    Number(primeiraB.valor || 0);

  const diferencaParcela =
    Math.abs(
      valorParcelaA -
      valorParcelaB,
    );

  if (diferencaParcela <= 5) {
    return true;
  }

  return false;
}

const comprasSemDuplicacao = [];

for (
  const compra of comprasFormatadas
) {
  const duplicada =
    comprasSemDuplicacao.find(
      (existente) =>
        comprasSaoDuplicadas(
          compra,
          existente,
        ),
    );

  if (duplicada) {
    continue;
  }

  comprasSemDuplicacao.push(
    compra,
  );
}

    res.json({
      sucesso: true,

      dataInicio,

      dataFim,

      quantidade:
        comprasSemDuplicacao.length,

      compras:
        comprasSemDuplicacao,

      resumo:
        dadosPierre?.data?.summary ||
        null,
    });
  } catch (erro) {
    console.error(
      "Erro ao buscar parcelamentos do Pierre:",
      erro.message,
    );

    res.status(500).json({
      sucesso: false,

      erro:
        erro.message ||
        "Erro ao buscar parcelamentos",
    });
  }
});

// ==========================================
// HEALTH
// ==========================================

app.get("/api/health", async (req, res) => {
  try {
    const dados = await pierreRequest("get-accounts");

    res.json({
      conectado: true,

      registros: Array.isArray(dados.data) ? dados.data.length : 0,
    });
  } catch (erro) {
    res.status(500).json({
      conectado: false,
      erro: erro.message,
    });
  }
});

// ==========================================
// CAIXINHAS - BUSCAR
// ==========================================

app.get("/api/caixinhas", exigirAdmin, async (req, res) => {
  try {
    const { data, error } = await supabaseAdmin
      .from("caixinhas")
      .select("*")
      .order("saldo", { ascending: false })
      .order("nome", { ascending: true });

    if (error) {
      throw error;
    }

    res.json({
      sucesso: true,
      caixinhas: data,
    });
  } catch (erro) {
    console.error("Erro ao buscar caixinhas:", erro.message);

    res.status(500).json({
      sucesso: false,
      erro: erro.message,
    });
  }
});

// ==========================================
// CAIXINHAS - CRIAR
// ==========================================

app.post("/api/caixinhas", exigirAdmin, async (req, res) => {
  try {
    const { nome, meta, saldo, descricao } = req.body;

    if (!nome || nome.trim() === "") {
      return res.status(400).json({
        sucesso: false,
        erro: "O nome da caixinha é obrigatório.",
      });
    }

    const metaNumerica = Number(meta);

    const saldoNumerico = Number(saldo) || 0;

    if (!Number.isFinite(metaNumerica) || metaNumerica <= 0) {
      return res.status(400).json({
        sucesso: false,
        erro: "A meta deve ser maior que zero.",
      });
    }

    if (!Number.isFinite(saldoNumerico) || saldoNumerico < 0) {
      return res.status(400).json({
        sucesso: false,
        erro: "O saldo inicial não pode ser negativo.",
      });
    }

    const { data, error } = await supabaseAdmin
      .from("caixinhas")
      .insert([
        {
          nome: nome.trim(),

          meta: metaNumerica,

          saldo: saldoNumerico,

          descricao: descricao?.trim() || null,
        },
      ])
      .select()
      .single();

    if (error) {
      throw error;
    }

    res.status(201).json({
      sucesso: true,

      mensagem: "Caixinha criada com sucesso.",

      caixinha: data,
    });
  } catch (erro) {
    console.error("Erro ao criar caixinha:", erro.message);

    res.status(500).json({
      sucesso: false,
      erro: erro.message,
    });
  }
});

// ==========================================
// MOVIMENTAÇÕES DAS CAIXINHAS
// ==========================================

app.post("/api/caixinhas/:id/movimentacoes", exigirAdmin, async (req, res) => {
  try {
    const { id } = req.params;

    const { tipo, valor, descricao } = req.body;

    if (!tipo || !valor) {
      return res.status(400).json({
        sucesso: false,
        erro: "Tipo e valor são obrigatórios.",
      });
    }

    const tiposPermitidos = [
  "ENTRADA",
  "SAIDA",
  "RENDIMENTO",
];

    if (!tiposPermitidos.includes(tipo)) {
      return res.status(400).json({
        sucesso: false,
        erro: "Tipo de movimentação inválido. Use ENTRADA, SAIDA ou RENDIMENTO.",
      });
    }

    const valorNumerico = Number(valor);

    if (!Number.isFinite(valorNumerico) || valorNumerico <= 0) {
      return res.status(400).json({
        sucesso: false,
        erro: "O valor deve ser maior que zero.",
      });
    }

    const { data: caixinha, error: erroCaixinha } = await supabaseAdmin
      .from("caixinhas")
      .select("id, saldo")
      .eq("id", id)
      .single();

    if (erroCaixinha) {
      return res.status(404).json({
        sucesso: false,
        erro: "Caixinha não encontrada.",
      });
    }

    const saldoAtual = Number(caixinha.saldo || 0);

    let novoSaldo;

    if (
  tipo === "ENTRADA" ||
  tipo === "RENDIMENTO"
) {
  novoSaldo =
    saldoAtual + valorNumerico;
} else {
  novoSaldo =
    saldoAtual - valorNumerico;
}

    if (novoSaldo < 0) {
      return res.status(400).json({
        sucesso: false,
        erro: "A caixinha não possui saldo suficiente para essa saída.",
      });
    }

    const { data, error } = await supabaseAdmin
      .from("movimentacoes_caixinhas")
      .insert([
        {
          caixinha_id: caixinha.id,

          tipo,

          valor: valorNumerico,

          descricao: descricao?.trim() || null,
        },
      ])
      .select()
      .single();

    if (error) {
      throw error;
    }

    const { data: caixinhaAtualizada, error: erroAtualizacao } = await supabaseAdmin
      .from("caixinhas")
      .update({
        saldo: novoSaldo,

        updated_at: new Date().toISOString(),
      })
      .eq("id", id)
      .select()
      .single();

    if (erroAtualizacao) {
      throw erroAtualizacao;
    }

    res.status(201).json({
      sucesso: true,

      mensagem: "Movimentação registrada com sucesso.",

      movimentacao: data,

      caixinha: caixinhaAtualizada,
    });
  } catch (erro) {
    console.error("Erro ao movimentar caixinha:", erro.message);

    res.status(500).json({
      sucesso: false,
      erro: erro.message,
    });
  }
});


// ==========================================
// SINCRONIZAR CAIXINHAS COM O PIERRE
// ==========================================

function dataOriginalMovimentacaoPierre(transacao) {
  const data = String(transacao.date || transacao.transaction_date ||
    transacao.transactionDate || transacao.postedAt || "");
  return /^\d{4}-\d{2}-\d{2}$/.test(data) ? data + "T12:00:00-03:00" : data;
}

app.post("/api/caixinhas/sincronizar", exigirAdmin, async (req, res) => {
  try {
    console.log("🔄 Iniciando sincronização das caixinhas...");

    const { data: caixinhas, error: erroCaixinhas } = await supabaseAdmin
      .from("caixinhas")
      .select("id, nome, saldo");

    if (erroCaixinhas) {
      throw erroCaixinhas;
    }

    if (!caixinhas || caixinhas.length === 0) {
      return res.json({
        sucesso: true,

        mensagem: "Nenhuma caixinha cadastrada para sincronizar.",

        sincronizadas: [],

        ignoradas: [],
      });
    }

    console.log(`📦 ${caixinhas.length} caixinhas encontradas.`);

    let { data: controleSincronizacao, error: erroControle } = await supabaseAdmin
      .from("sincronizacoes")
      .select("id, ultima_sincronizacao")
      .eq("id", 1)
      .maybeSingle();

    if (erroControle) {
      throw erroControle;
    }

    if (!controleSincronizacao) {
      const { data: novoControle, error: erroCriarControle } = await supabaseAdmin
        .from("sincronizacoes")
        .insert([
          {
            id: 1,

            ultima_sincronizacao: null,
          },
        ])
        .select()
        .single();

      if (erroCriarControle) {
        throw erroCriarControle;
      }

      controleSincronizacao = novoControle;
    }

    const agora = new Date();

    const dataInicio = new Date(agora);

    dataInicio.setDate(dataInicio.getDate() - 90);

    console.log(
      "🔄 Buscando movimentações dos últimos 90 dias para identificar novidades.",
    );

    // Saldos conciliados com extrato do Mercado Pago em 09/11/2026.
    // Nunca reaplicar transações históricas sobre esses saldos-base.
    const dataInicioFormatada = dataInicio.toISOString().slice(0, 10);

    const dataFim = new Date(agora);

dataFim.setDate(dataFim.getDate() + 1);

const dataFimFormatada = dataFim
  .toISOString()
  .slice(0, 10);

    console.log("📅 Período:", dataInicioFormatada, "até", dataFimFormatada);

    const respostaPierre = await pierreRequest("get-transactions", {
      startDate: dataInicioFormatada,

      endDate: dataFimFormatada,

      format: "raw",
    });

    if (!Array.isArray(respostaPierre?.data)) {
      throw new Error("Formato inesperado na resposta do Pierre.");
    }
    const transacoes = [...respostaPierre.data].sort((a, b) =>
      (Date.parse(dataOriginalMovimentacaoPierre(a)) || 0) -
      (Date.parse(dataOriginalMovimentacaoPierre(b)) || 0)
    );

    // Não importar transações anteriores ao saldo-base, mesmo se a API ignorar o filtro.
    const dataCorte = "2026-11-10";

    console.log(`📊 ${transacoes.length} transações encontradas.`);

    const sincronizadas = [];

    const ignoradas = [];
    const pendencias = [];
    const historicasAntesDaBase = [];

    for (const transacao of transacoes) {
      const dataOriginal = dataOriginalMovimentacaoPierre(transacao);
      const dataTransacao = dataOriginal.slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dataTransacao) || !Number.isFinite(Date.parse(dataOriginal))) {
        ignoradas.push({ transacao_id: transacao.id || null, motivo: "Transação sem data verificável." });
        continue;
      }
      if (dataTransacao >= dataFimFormatada) continue;
      if (dataTransacao < dataCorte) {
        const descricaoHistorica = String(transacao.description || transacao.descricao || "");
        const nomeHistorico = normalizarTexto(descricaoHistorica);
        const relacionada = caixinhas.some(c => nomeHistorico.includes(normalizarTexto(c.nome)));
        if (relacionada && /reserv|retirad|resgat|guardar dinheiro/.test(nomeHistorico)) {
          historicasAntesDaBase.push({ transacao_id: transacao.id || null, data: dataTransacao, descricao: descricaoHistorica, valor: transacao.amount });
        }
        continue;
      }
      const transacaoId =
        transacao.id || transacao.transaction_id || transacao.transactionId;

      const descricao = String(
        transacao.description || transacao.descricao || "",
      ).trim();

      const tipoPierre = String(transacao.type || "")
        .trim()
        .toUpperCase();

      const valorOriginal = Number(transacao.amount);

      if (!transacaoId) {
        ignoradas.push({
          motivo: "Transação sem ID.",

          descricao,
        });

        continue;
      }

      if (!descricao) {
        ignoradas.push({
          transacao_id: transacaoId,

          motivo: "Transação sem descrição.",
        });

        continue;
      }

      if (!Number.isFinite(valorOriginal) || valorOriginal === 0) {
        ignoradas.push({
          transacao_id: transacaoId,

          descricao,

          motivo: "Valor inválido ou igual a zero.",
        });

        continue;
      }

      const descricaoNormalizada = normalizarTexto(descricao);

      // ==========================================
      // RENDIMENTOS SÃO MANUAIS
      // ==========================================

      if (descricaoNormalizada.includes("rendimento")) {
        ignoradas.push({
          transacao_id: transacaoId,

          descricao,

          valor: valorOriginal,

          tipoPierre,

          motivo:
            "Rendimento ignorado: os rendimentos são adicionados manualmente no app.",
        });

        console.log("📈 Rendimento ignorado:", descricao, valorOriginal);

        continue;
      }

      // ==========================================
      // IDENTIFICAR MOVIMENTAÇÃO AUTOMÁTICA
      // ==========================================

      const ehReserva =
        descricaoNormalizada.includes("reserva por gastos") ||
        descricaoNormalizada.includes("dinheiro reservado") ||
        descricaoNormalizada.includes("valor reservado") ||
        descricaoNormalizada.includes("reserva ") ||
        descricaoNormalizada.includes("guardar dinheiro");

      const ehRetirada =
        descricaoNormalizada.includes("dinheiro retirado") ||
        descricaoNormalizada.includes("valor retirado") ||
        descricaoNormalizada.includes("retirada ") ||
        descricaoNormalizada.includes("resgate");

      if (!ehReserva && !ehRetirada) {
        ignoradas.push({
          transacao_id: transacaoId,

          descricao,

          valor: valorOriginal,

          tipoPierre,

          motivo:
            "Transação não identificada como reserva ou retirada de caixinha.",
        });

        continue;
      }

      // ==========================================
      // EVITAR DUPLICAÇÃO
      // ==========================================

      const { data: movimentacaoExistente, error: erroMovimentacaoExistente } =
        await supabaseAdmin
          .from("movimentacoes_caixinhas")
          .select("id")
          .eq("transacao_pierre_id", String(transacaoId))
          .maybeSingle();

      if (erroMovimentacaoExistente) {
        throw erroMovimentacaoExistente;
      }

     if (movimentacaoExistente) {
  console.log(
    "ℹ️ Transação já sincronizada:",
    descricao,
    transacaoId
  );

  ignoradas.push({
    transacao_id: transacaoId,

    descricao,

    motivo:
      "Transação já sincronizada anteriormente. Nenhuma duplicação criada.",
  });

  continue;
}

      // ==========================================
      // ENCONTRAR CAIXINHA
      // ==========================================

      const nomeNaDescricao = descricaoNormalizada
        .replace(/^(?:reserva por gastos|dinheiro reservado|valor reservado|reserva|guardar dinheiro|dinheiro retirado|valor retirado|retirada|resgate)(?:\s+|$)/, "")
        .trim();
      const candidatas = caixinhas.filter((c) => nomeNaDescricao && normalizarTexto(c.nome) === nomeNaDescricao);
      const caixinhaEncontrada = candidatas.length === 1 ? candidatas[0] : null;

      if (!caixinhaEncontrada) {
        pendencias.push({
          transacao_id: transacaoId,

          descricao,

          valor: valorOriginal,

          tipoPierre,

          motivo:
            "Movimentação de caixinha encontrada, mas nenhuma caixinha compatível foi localizada na descrição.",
        });

        console.log("⚠️ Caixinha não encontrada:", descricao);

        continue;
      }

      console.log(
        "📦 Caixinha encontrada:",
        caixinhaEncontrada.nome,
        "<-",
        descricao,
      );

      // ==========================================
      // TIPO DA MOVIMENTAÇÃO
      // ==========================================

      let tipoMovimentacao;

      if (ehReserva && !ehRetirada) {
        tipoMovimentacao = "ENTRADA";
      } else if (ehRetirada && !ehReserva) {
        tipoMovimentacao = "SAIDA";
      } else {
        ignoradas.push({
          transacao_id: transacaoId,

          descricao,

          tipoPierre,

          motivo: `Descrição ambígua: ${descricao}`,
        });

        continue;
      }

      const valor = Math.abs(valorOriginal);

      const saldoAtual = Number(caixinhaEncontrada.saldo || 0);

      let novoSaldo;

      if (tipoMovimentacao === "ENTRADA") {
        novoSaldo = saldoAtual + valor;
      } else {
        novoSaldo = saldoAtual - valor;
      }

      if (Math.round(novoSaldo * 100) < 0) {
        pendencias.push({
          transacao_id: transacaoId,
          caixinha: caixinhaEncontrada.nome,
          descricao,
          valor,
          motivo: "Saída superior ao saldo registrado; requer conciliação.",
        });

        continue;
      }

      console.log("➡️ TENTANDO SINCRONIZAR:", {
        caixinha: caixinhaEncontrada.nome,

        

        tipo: tipoMovimentacao,

        valor,

        transacaoId,

        descricao,
      });

      console.log(
  "🔎 TESTE SALÁRIOS:",
  {
    transacaoId,
    descricao,
    valorOriginal,
    tipoPierre,
  }
);

      const { data: movimentacao, error: erroInsercao } = await supabaseAdmin
        .from("movimentacoes_caixinhas")
        .insert([
          {
            caixinha_id: caixinhaEncontrada.id,

            tipo: tipoMovimentacao,

            valor,

            descricao: `Pierre: ${descricao}`,

            transacao_pierre_id: String(transacaoId),
            created_at: dataOriginal,
          },
        ])
        .select()
        .single();

      if (erroInsercao) {
        if (erroInsercao.code === "23505") {
          ignoradas.push({
            transacao_id: transacaoId,

            descricao,

            motivo: "Transação já existente no banco.",
          });

          continue;
        }

        throw erroInsercao;
      }

      // O trigger atualiza o saldo na mesma transação que insere a movimentação.
      const { data: caixinhaAtualizada, error: erroAtualizacao } = await supabaseAdmin
        .from("caixinhas")
        .select("saldo")
        .eq("id", caixinhaEncontrada.id)
        .single();

      if (erroAtualizacao) {
        throw erroAtualizacao;
      }

      caixinhaEncontrada.saldo = Number(caixinhaAtualizada.saldo || 0);

      sincronizadas.push({
        transacao_id: transacaoId,

        caixinha: caixinhaEncontrada.nome,

        tipo: tipoMovimentacao,

        valor,

        saldoAnterior: saldoAtual,

        saldoAtual: caixinhaEncontrada.saldo,

        descricao,
      });
    }

    // ==========================================
    // SALVAR ÚLTIMA SINCRONIZAÇÃO
    // ==========================================

    const { error: erroSalvarSincronizacao } = await supabaseAdmin
      .from("sincronizacoes")
      .update({
        ultima_sincronizacao: agora.toISOString(),
      })
      .eq("id", 1);

    if (erroSalvarSincronizacao) {
      throw erroSalvarSincronizacao;
    }

    console.log(`✅ ${sincronizadas.length} movimentações sincronizadas.`);

    console.log(`⚠️ ${ignoradas.length} movimentações ignoradas.`);

    console.log(
  "📋 MOTIVOS DAS MOVIMENTAÇÕES IGNORADAS:"
);

ignoradas.forEach((item) => {
  console.log(
    "⚠️",
    item.descricao,
    "→",
    item.motivo
  );
});

    res.json({
      sucesso: true,

      mensagem: "Novas movimentações processadas. Transações anteriores ao saldo-base são apenas diagnosticadas e não alteram os saldos.",

      periodoBusca: {
        inicio: dataInicioFormatada,

        fim: dataFimFormatada,
      },

      totalEncontradas: transacoes.length,

      totalSincronizadas: sincronizadas.length,

      totalIgnoradas: ignoradas.length,

      sincronizadas,

      ignoradas,
      pendencias,
      totalPendencias: pendencias.length,
      totalHistoricasAntesDaBase: historicasAntesDaBase.length,
      historicasAntesDaBase,
      conciliacaoCompleta: pendencias.length === 0,

      ultima_sincronizacao: agora.toISOString(),
    });
  } catch (erro) {
    console.error("❌ Erro ao sincronizar caixinhas:", erro.message);

    res.status(500).json({
      sucesso: false,
      erro: erro.message,
    });
  }
});

// ==========================================
// ADICIONAR RENDIMENTO À CAIXINHA
// ==========================================

// ==========================================
// RENDIMENTOS AUTOMÁTICOS DAS CAIXINHAS
// O Mercado Pago rende cada cofrinho separadamente e o extrato do Pierre
// mostra só "Rendimentos", sem dizer de qual cofrinho. O app busca esses
// rendimentos, sugere a caixinha pela proporção do saldo (a taxa é a mesma
// para todos) e você confirma. Cada rendimento guarda o id da transação do
// Pierre, então nunca entra duas vezes. Tabelas: supabase/rendimentos_automaticos.sql
// ==========================================

// Saldos conciliados até 10/11/2026 (mesma data-base da sincronização):
// rendimentos anteriores já foram lançados à mão.
const RENDIMENTOS_DESDE = "2026-11-11";

function ehRendimentoPierre(transacao) {
  const texto = normalizarTexto(transacao?.description || transacao?.descricao || "");
  return texto.includes("rendimento") && Number(transacao?.amount) > 0;
}

function idTransacaoPierre(transacao) {
  return String(transacao?.id || transacao?.transaction_id || transacao?.transactionId || "");
}

function dataTransacaoPierre(transacao) {
  return String(transacao?.date || transacao?.transaction_date || transacao?.transactionDate || transacao?.postedAt || "").slice(0, 10);
}

// Sugestão: o rendimento de cada cofrinho é proporcional ao saldo (a taxa é a
// mesma para todos). Então, em cada dia, o maior rendimento vai para a caixinha
// com mais saldo, o segundo para a segunda, e assim por diante. Só entram
// caixinhas com saldo e, se houver histórico, só as que já receberam rendimento.
function sugerirCaixinhas(rendimentosDoDia, caixinhas, comHistorico = new Set()) {
  let candidatas = caixinhas.filter((c) => Number(c.saldo) > 0);
  if (comHistorico.size && candidatas.some((c) => comHistorico.has(c.id))) {
    candidatas = candidatas.filter((c) => comHistorico.has(c.id));
  }
  candidatas.sort((a, b) => Number(b.saldo) - Number(a.saldo));
  const ordenados = [...rendimentosDoDia].sort((a, b) => b.valor - a.valor);
  const sugestoes = new Map();
  ordenados.forEach((r, i) => {
    if (candidatas[i]) sugestoes.set(r.transacaoId, candidatas[i].id);
  });
  return sugestoes;
}

async function buscarRendimentosPendentes() {
  const fim = new Date();
  fim.setDate(fim.getDate() + 1);

  const [respostaPierre, contasPierre, caixinhasRes, lancadosRes, ignoradosRes, historicoRes] = await Promise.all([
    pierreRequest("get-transactions", {
      startDate: RENDIMENTOS_DESDE,
      endDate: fim.toISOString().slice(0, 10),
      format: "raw",
    }),
    pierreRequest("get-accounts").catch(() => ({ data: [] })),
    supabaseAdmin.from("caixinhas").select("id, nome, saldo").order("nome"),
    supabaseAdmin.from("rendimentos_caixinhas").select("transacao_pierre_id").not("transacao_pierre_id", "is", null),
    supabaseAdmin.from("rendimentos_ignorados").select("transacao_pierre_id"),
    supabaseAdmin.from("rendimentos_caixinhas").select("caixinha_id"),
  ]);

  for (const r of [caixinhasRes, lancadosRes, ignoradosRes, historicoRes]) if (r.error) throw r.error;
  const comHistorico = new Set((historicoRes.data || []).map((r) => r.caixinha_id));

  const jaTratados = new Set([
    ...(lancadosRes.data || []).map((r) => r.transacao_pierre_id),
    ...(ignoradosRes.data || []).map((r) => r.transacao_pierre_id),
  ]);

  const contas = new Map(
    (Array.isArray(contasPierre?.data) ? contasPierre.data : []).map((c) => [
      String(c.id),
      c.connectorName || c.marketingName || c.customName || c.name || "",
    ]),
  );

  const transacoes = Array.isArray(respostaPierre?.data) ? respostaPierre.data : [];
  const pendentes = transacoes
    .filter(ehRendimentoPierre)
    .map((t) => ({
      transacaoId: idTransacaoPierre(t),
      data: dataTransacaoPierre(t),
      valor: Math.round(Number(t.amount) * 100) / 100,
      descricao: String(t.description || "Rendimento"),
      banco: contas.get(String(t.account_id || t.accountId)) || "",
    }))
    .filter((r) => r.transacaoId && r.data >= RENDIMENTOS_DESDE && !jaTratados.has(r.transacaoId))
    .sort((a, b) => (a.data === b.data ? b.valor - a.valor : b.data.localeCompare(a.data)));

  const caixinhas = caixinhasRes.data || [];
  const porDia = new Map();
  pendentes.forEach((r) => porDia.set(r.data, [...(porDia.get(r.data) || []), r]));
  for (const lista of porDia.values()) {
    const sugestoes = sugerirCaixinhas(lista, caixinhas, comHistorico);
    lista.forEach((r) => (r.caixinhaSugerida = sugestoes.get(r.transacaoId) || null));
  }

  return { pendentes, caixinhas };
}

app.get("/api/caixinhas/rendimentos-pendentes", exigirAdmin, async (_req, res) => {
  try {
    const { pendentes, caixinhas } = await buscarRendimentosPendentes();
    res.json({
      sucesso: true,
      desde: RENDIMENTOS_DESDE,
      pendentes,
      caixinhas: caixinhas.map((c) => ({ id: c.id, nome: c.nome, saldo: Number(c.saldo) || 0 })),
    });
  } catch (erro) {
    console.error("Erro ao buscar rendimentos pendentes:", erro.message);
    res.status(500).json({ sucesso: false, erro: "Não foi possível buscar os rendimentos agora." });
  }
});

// Mostra o que o Pierre manda em cada "Rendimentos" (últimos 10), para ver se
// existe algum campo que identifique o cofrinho. Só leitura.
app.get("/api/caixinhas/rendimentos-brutos", exigirAdmin, async (_req, res) => {
  try {
    const fim = new Date();
    fim.setDate(fim.getDate() + 1);
    const resposta = await pierreRequest("get-transactions", {
      startDate: RENDIMENTOS_DESDE,
      endDate: fim.toISOString().slice(0, 10),
      format: "raw",
    });
    const lista = (Array.isArray(resposta?.data) ? resposta.data : [])
      .filter(ehRendimentoPierre)
      .slice(0, 10)
      .map((t) => {
        // Achata 1 nível e esconde sequências longas de números (contas/cartões)
        const plano = {};
        for (const [k, v] of Object.entries(t)) {
          if (v && typeof v === "object" && !Array.isArray(v)) {
            for (const [k2, v2] of Object.entries(v)) {
              if (v2 === null || typeof v2 !== "object") plano[`${k}.${k2}`] = v2;
            }
          } else if (!Array.isArray(v)) {
            plano[k] = v;
          }
        }
        for (const k of Object.keys(plano)) {
          if (typeof plano[k] === "string") plano[k] = plano[k].replace(/\d{6,}/g, (m) => "•••" + m.slice(-3));
        }
        return plano;
      });
    res.json({ sucesso: true, rendimentos: lista });
  } catch (erro) {
    console.error("Erro ao buscar rendimentos brutos:", erro.message);
    res.status(500).json({ sucesso: false, erro: "Não foi possível consultar o Pierre." });
  }
});

// Lança uma lista de rendimentos pendentes. Recebe [{ transacaoId, caixinhaId }]
// ou [{ transacaoId, ignorar: true }]. O valor sempre vem do Pierre.
async function lancarRendimentos(itens, { pendentes, caixinhas }) {
  const porId = new Map(pendentes.map((p) => [p.transacaoId, p]));
  const saldos = new Map(caixinhas.map((c) => [c.id, Number(c.saldo) || 0]));
  const nomes = new Map(caixinhas.map((c) => [c.id, c.nome]));
  const lancados = [];
  const ignorados = [];
  const recusados = [];

  for (const item of itens) {
    const pendente = porId.get(String(item?.transacaoId || ""));
    if (!pendente) {
      recusados.push({ transacaoId: item?.transacaoId, motivo: "Já lançado, ignorado ou não encontrado no Pierre." });
      continue;
    }

    if (item.ignorar === true) {
      const { error } = await supabaseAdmin
        .from("rendimentos_ignorados")
        .upsert({ transacao_pierre_id: pendente.transacaoId }, { onConflict: "transacao_pierre_id" });
      if (error) throw error;
      ignorados.push(pendente.transacaoId);
      porId.delete(pendente.transacaoId);
      continue;
    }

    const caixinhaId = String(item?.caixinhaId || "");
    if (!saldos.has(caixinhaId)) {
      recusados.push({ transacaoId: pendente.transacaoId, motivo: "Caixinha não encontrada." });
      continue;
    }

    const { error: erroInsert } = await supabaseAdmin.from("rendimentos_caixinhas").insert([
      {
        caixinha_id: caixinhaId,
        valor: pendente.valor,
        descricao: `Rendimento ${pendente.banco || "automático"} · ${pendente.data.split("-").reverse().join("/")}`,
        transacao_pierre_id: pendente.transacaoId,
        created_at: `${pendente.data}T12:00:00Z`,
      },
    ]);
    if (erroInsert) {
      // 23505 = já existe (outro aparelho lançou ao mesmo tempo)
      if (erroInsert.code === "23505") {
        recusados.push({ transacaoId: pendente.transacaoId, motivo: "Já lançado." });
        continue;
      }
      throw erroInsert;
    }

    const novoSaldo = Math.round((saldos.get(caixinhaId) + pendente.valor) * 100) / 100;
    const { error: erroSaldo } = await supabaseAdmin
      .from("caixinhas")
      .update({ saldo: novoSaldo, updated_at: new Date().toISOString() })
      .eq("id", caixinhaId);
    if (erroSaldo) throw erroSaldo;

    saldos.set(caixinhaId, novoSaldo);
    porId.delete(pendente.transacaoId);
    lancados.push({ transacaoId: pendente.transacaoId, caixinhaId, caixinha: nomes.get(caixinhaId), valor: pendente.valor, data: pendente.data });
  }

  return { lancados, ignorados, recusados };
}

app.post("/api/caixinhas/rendimentos-pendentes/confirmar", exigirAdmin, async (req, res) => {
  try {
    const itens = Array.isArray(req.body?.itens) ? req.body.itens.slice(0, 200) : [];
    if (!itens.length) {
      return res.status(400).json({ sucesso: false, erro: "Nenhum rendimento informado." });
    }
    const resultado = await lancarRendimentos(itens, await buscarRendimentosPendentes());
    res.json({ sucesso: true, ...resultado });
  } catch (erro) {
    console.error("Erro ao confirmar rendimentos:", erro.message);
    res.status(500).json({ sucesso: false, erro: "Não foi possível lançar os rendimentos." });
  }
});

// Lança sozinho cada rendimento novo que tem caixinha sugerida.
// Cada transação só é lançada automaticamente UMA vez (rendimentos_auto):
// se você apagar o rendimento da caixinha, ele volta para "conferir" e não
// é relançado sozinho.
app.post("/api/caixinhas/rendimentos-pendentes/automatico", exigirAdmin, async (_req, res) => {
  try {
    const contexto = await buscarRendimentosPendentes();
    const { data: jaAuto, error } = await supabaseAdmin.from("rendimentos_auto").select("transacao_pierre_id");
    if (error) throw error;
    const vistos = new Set((jaAuto || []).map((r) => r.transacao_pierre_id));

    const itens = contexto.pendentes
      .filter((p) => p.caixinhaSugerida && !vistos.has(p.transacaoId))
      .map((p) => ({ transacaoId: p.transacaoId, caixinhaId: p.caixinhaSugerida }));

    const resultado = itens.length ? await lancarRendimentos(itens, contexto) : { lancados: [], ignorados: [], recusados: [] };

    if (resultado.lancados.length) {
      const { error: erroAuto } = await supabaseAdmin
        .from("rendimentos_auto")
        .upsert(resultado.lancados.map((l) => ({ transacao_pierre_id: l.transacaoId })), { onConflict: "transacao_pierre_id" });
      if (erroAuto) throw erroAuto;
    }

    res.json({ sucesso: true, lancados: resultado.lancados });
  } catch (erro) {
    console.error("Erro ao lançar rendimentos automáticos:", erro.message);
    res.status(500).json({ sucesso: false, erro: "Não foi possível lançar os rendimentos automaticamente." });
  }
});

// Rendimentos lançados a partir do Pierre nos últimos 30 dias (para trocar de caixinha)
app.get("/api/caixinhas/rendimentos-recentes", exigirAdmin, async (_req, res) => {
  try {
    const desde = new Date(Date.now() - 30 * 86400000).toISOString();
    const { data, error } = await supabaseAdmin
      .from("rendimentos_caixinhas")
      .select("id, caixinha_id, valor, created_at, transacao_pierre_id")
      .not("transacao_pierre_id", "is", null)
      .gte("created_at", desde)
      .order("created_at", { ascending: false })
      .limit(100);
    if (error) throw error;
    res.json({
      sucesso: true,
      recentes: (data || []).map((r) => ({
        transacaoId: r.transacao_pierre_id,
        caixinhaId: r.caixinha_id,
        valor: Number(r.valor) || 0,
        data: String(r.created_at).slice(0, 10),
      })),
    });
  } catch (erro) {
    console.error("Erro ao buscar rendimentos recentes:", erro.message);
    res.status(500).json({ sucesso: false, erro: "Não foi possível buscar os rendimentos lançados." });
  }
});

// Move um rendimento lançado para outra caixinha (ajusta os dois saldos)
app.post("/api/caixinhas/rendimentos-recentes/mover", exigirAdmin, async (req, res) => {
  try {
    const transacaoId = String(req.body?.transacaoId || "");
    const destinoId = String(req.body?.caixinhaId || "");
    if (!transacaoId || !destinoId) {
      return res.status(400).json({ sucesso: false, erro: "Informe o rendimento e a caixinha." });
    }

    const { data: rend, error: erroRend } = await supabaseAdmin
      .from("rendimentos_caixinhas")
      .select("id, caixinha_id, valor")
      .eq("transacao_pierre_id", transacaoId)
      .maybeSingle();
    if (erroRend) throw erroRend;
    if (!rend) return res.status(404).json({ sucesso: false, erro: "Rendimento não encontrado." });
    if (rend.caixinha_id === destinoId) return res.json({ sucesso: true });

    const { data: cxs, error: erroCx } = await supabaseAdmin
      .from("caixinhas")
      .select("id, saldo")
      .in("id", [rend.caixinha_id, destinoId]);
    if (erroCx) throw erroCx;
    const origem = cxs.find((c) => c.id === rend.caixinha_id);
    const destino = cxs.find((c) => c.id === destinoId);
    if (!destino) return res.status(404).json({ sucesso: false, erro: "Caixinha não encontrada." });

    const valor = Number(rend.valor) || 0;
    const agora = new Date().toISOString();
    const arred = (v) => Math.round(v * 100) / 100;

    const { error: e1 } = await supabaseAdmin.from("rendimentos_caixinhas").update({ caixinha_id: destinoId }).eq("id", rend.id);
    if (e1) throw e1;
    if (origem) {
      const { error: e2 } = await supabaseAdmin
        .from("caixinhas")
        .update({ saldo: arred((Number(origem.saldo) || 0) - valor), updated_at: agora })
        .eq("id", origem.id);
      if (e2) throw e2;
    }
    const { error: e3 } = await supabaseAdmin
      .from("caixinhas")
      .update({ saldo: arred((Number(destino.saldo) || 0) + valor), updated_at: agora })
      .eq("id", destino.id);
    if (e3) throw e3;

    res.json({ sucesso: true });
  } catch (erro) {
    console.error("Erro ao mover rendimento:", erro.message);
    res.status(500).json({ sucesso: false, erro: "Não foi possível trocar a caixinha." });
  }
});

app.post("/api/caixinhas/:id/rendimento", exigirAdmin, async (req, res) => {
  try {
    const { id } = req.params;

    const { valor, descricao } = req.body;

    const valorNumerico = Number(valor);

    if (!Number.isFinite(valorNumerico) || valorNumerico <= 0) {
      return res.status(400).json({
        sucesso: false,

        erro: "O valor do rendimento deve ser maior que zero.",
      });
    }

    const { data: caixinha, error: erroCaixinha } = await supabaseAdmin
      .from("caixinhas")
      .select("id, nome, saldo")
      .eq("id", id)
      .single();

    if (erroCaixinha || !caixinha) {
      return res.status(404).json({
        sucesso: false,

        erro: "Caixinha não encontrada.",
      });
    }

    const { data: rendimento, error: erroRendimento } = await supabaseAdmin
      .from("rendimentos_caixinhas")
      .insert([
        {
          caixinha_id: id,

          valor: valorNumerico,

          descricao: descricao?.trim() || "Rendimento",
        },
      ])
      .select()
      .single();

    if (erroRendimento) {
      throw erroRendimento;
    }

    const saldoAtual = Number(caixinha.saldo) || 0;

    const novoSaldo = saldoAtual + valorNumerico;

    const { data: caixinhaAtualizada, error: erroAtualizacao } = await supabaseAdmin
      .from("caixinhas")
      .update({
        saldo: novoSaldo,

        updated_at: new Date().toISOString(),
      })
      .eq("id", id)
      .select()
      .single();

    if (erroAtualizacao) {
      throw erroAtualizacao;
    }

    res.json({
      sucesso: true,

      mensagem: "Rendimento adicionado com sucesso.",

      rendimento,

      caixinha: caixinhaAtualizada,
    });
  } catch (erro) {
    console.error("Erro ao adicionar rendimento:", erro.message);

    res.status(500).json({
      sucesso: false,
      erro: erro.message,
    });
  }
});

// ==========================================
// EDITAR MOVIMENTAÇÃO MANUAL DA CAIXINHA
// ==========================================

app.put(
  "/api/caixinhas/:id/movimentacoes/:movimentacaoId",
  exigirAdmin,
  async (req, res) => {
    try {
      const { id, movimentacaoId } = req.params;
      const { tipo, valor, descricao } = req.body;

      const tiposPermitidos = ["ENTRADA", "SAIDA"];

      if (!tiposPermitidos.includes(tipo)) {
        return res.status(400).json({
          sucesso: false,
          erro: "Tipo inválido. Use ENTRADA ou SAIDA.",
        });
      }

      const valorNumerico = Number(valor);

      if (!Number.isFinite(valorNumerico) || valorNumerico <= 0) {
        return res.status(400).json({
          sucesso: false,
          erro: "O valor deve ser maior que zero.",
        });
      }

      const { data: movimentacao, error: erroMovimentacao } = await supabaseAdmin
        .from("movimentacoes_caixinhas")
        .select("id, caixinha_id, tipo, valor, descricao, transacao_pierre_id")
        .eq("id", movimentacaoId)
        .eq("caixinha_id", id)
        .single();

      if (erroMovimentacao || !movimentacao) {
        return res.status(404).json({
          sucesso: false,
          erro: "Movimentação não encontrada.",
        });
      }

      if (movimentacao.transacao_pierre_id) {
        return res.status(403).json({
          sucesso: false,
          erro: "Movimentações automáticas do Pierre não podem ser editadas.",
        });
      }

      const { data: caixinha, error: erroCaixinha } = await supabaseAdmin
        .from("caixinhas")
        .select("id, saldo")
        .eq("id", id)
        .single();

      if (erroCaixinha || !caixinha) {
        return res.status(404).json({
          sucesso: false,
          erro: "Caixinha não encontrada.",
        });
      }

      const saldoAtual = Number(caixinha.saldo || 0);
      const valorAntigo = Number(movimentacao.valor || 0);

      const efeitoAntigo =
        movimentacao.tipo === "SAIDA"
          ? -valorAntigo
          : valorAntigo;

      const efeitoNovo =
        tipo === "SAIDA"
          ? -valorNumerico
          : valorNumerico;

      const novoSaldo =
        saldoAtual - efeitoAntigo + efeitoNovo;

      if (novoSaldo < 0) {
        return res.status(400).json({
          sucesso: false,
          erro: "Essa alteração deixaria a caixinha com saldo negativo.",
        });
      }

      const { data: movimentacaoAtualizada, error: erroAtualizacao } =
        await supabaseAdmin
          .from("movimentacoes_caixinhas")
          .update({
            tipo,
            valor: valorNumerico,
            descricao: descricao?.trim() || null,
          })
          .eq("id", movimentacaoId)
          .eq("caixinha_id", id)
          .select()
          .single();

      if (erroAtualizacao) {
        throw erroAtualizacao;
      }

      const { data: caixinhaAtualizada, error: erroSaldo } = await supabaseAdmin
        .from("caixinhas")
        .update({
          saldo: novoSaldo,
          updated_at: new Date().toISOString(),
        })
        .eq("id", id)
        .select()
        .single();

      if (erroSaldo) {
        throw erroSaldo;
      }

      res.json({
        sucesso: true,
        mensagem: "Movimentação atualizada com sucesso.",
        movimentacao: movimentacaoAtualizada,
        caixinha: caixinhaAtualizada,
      });
    } catch (erro) {
      console.error("Erro ao editar movimentação:", erro.message);

      res.status(500).json({
        sucesso: false,
        erro: erro.message,
      });
    }
  },
);


// ==========================================
// EDITAR QUALQUER LANÇAMENTO MANUAL DA CAIXINHA
// ENTRADA / SAIDA / RENDIMENTO / SALDO INICIAL
// ==========================================

app.put(
  "/api/caixinhas/:id/lancamentos/:origem/:lancamentoId",
  exigirAdmin,
  async (req, res) => {
    try {
      const { id, origem, lancamentoId } = req.params;
      const { tipoDestino, valor, descricao } = req.body;

      const tiposPermitidos = [
        "ENTRADA",
        "SAIDA",
        "RENDIMENTO",
        "SALDO_INICIAL",
      ];

      if (!tiposPermitidos.includes(tipoDestino)) {
        return res.status(400).json({
          sucesso: false,
          erro: "Tipo de lançamento inválido.",
        });
      }

      const valorNumerico = Number(valor);

      if (!Number.isFinite(valorNumerico) || valorNumerico <= 0) {
        return res.status(400).json({
          sucesso: false,
          erro: "O valor deve ser maior que zero.",
        });
      }

      let efeitoAntigo;

      if (origem === "RENDIMENTO") {
        const { data, error } = await supabaseAdmin
          .from("rendimentos_caixinhas")
          .select("id, caixinha_id, valor, descricao")
          .eq("id", lancamentoId)
          .eq("caixinha_id", id)
          .single();

        if (error || !data) {
          return res.status(404).json({
            sucesso: false,
            erro: "Rendimento não encontrado.",
          });
        }

        efeitoAntigo = Number(data.valor || 0);
      } else if (origem === "MOVIMENTACAO") {
        const { data, error } = await supabaseAdmin
          .from("movimentacoes_caixinhas")
          .select(
            "id, caixinha_id, tipo, valor, descricao, transacao_pierre_id",
          )
          .eq("id", lancamentoId)
          .eq("caixinha_id", id)
          .single();

        if (error || !data) {
          return res.status(404).json({
            sucesso: false,
            erro: "Movimentação não encontrada.",
          });
        }

        if (data.transacao_pierre_id) {
          return res.status(403).json({
            sucesso: false,
            erro: "Movimentações automáticas do Pierre não podem ser editadas.",
          });
        }

        efeitoAntigo =
          data.tipo === "SAIDA"
            ? -Number(data.valor || 0)
            : Number(data.valor || 0);
      } else {
        return res.status(400).json({
          sucesso: false,
          erro: "Origem inválida.",
        });
      }

      const { data: caixinha, error: erroCaixinha } = await supabaseAdmin
        .from("caixinhas")
        .select("id, saldo")
        .eq("id", id)
        .single();

      if (erroCaixinha || !caixinha) {
        return res.status(404).json({
          sucesso: false,
          erro: "Caixinha não encontrada.",
        });
      }

      const efeitoNovo =
        tipoDestino === "SAIDA"
          ? -valorNumerico
          : valorNumerico;

      const novoSaldo =
        Number(caixinha.saldo || 0) -
        efeitoAntigo +
        efeitoNovo;

      if (novoSaldo < 0) {
        return res.status(400).json({
          sucesso: false,
          erro: "Essa alteração deixaria a caixinha com saldo negativo.",
        });
      }

      const descricaoFinal =
        descricao?.trim() ||
        (tipoDestino === "RENDIMENTO"
          ? "Rendimento"
          : tipoDestino === "SALDO_INICIAL"
            ? "Saldo inicial"
            : "");

      if (
        origem === "MOVIMENTACAO" &&
        tipoDestino !== "RENDIMENTO"
      ) {
        const tipoBanco =
          tipoDestino === "SALDO_INICIAL"
            ? "ENTRADA"
            : tipoDestino;

        const { error } = await supabaseAdmin
          .from("movimentacoes_caixinhas")
          .update({
            tipo: tipoBanco,
            valor: valorNumerico,
            descricao: descricaoFinal || null,
          })
          .eq("id", lancamentoId)
          .eq("caixinha_id", id);

        if (error) throw error;
      } else if (
        origem === "RENDIMENTO" &&
        tipoDestino === "RENDIMENTO"
      ) {
        const { error } = await supabaseAdmin
          .from("rendimentos_caixinhas")
          .update({
            valor: valorNumerico,
            descricao: descricaoFinal,
          })
          .eq("id", lancamentoId)
          .eq("caixinha_id", id);

        if (error) throw error;
      } else if (
        origem === "MOVIMENTACAO" &&
        tipoDestino === "RENDIMENTO"
      ) {
        const { data: novoRendimento, error: erroInsercao } =
          await supabaseAdmin
            .from("rendimentos_caixinhas")
            .insert([
              {
                caixinha_id: id,
                valor: valorNumerico,
                descricao: descricaoFinal,
              },
            ])
            .select()
            .single();

        if (erroInsercao) throw erroInsercao;

        const { error: erroExclusao } = await supabaseAdmin
          .from("movimentacoes_caixinhas")
          .delete()
          .eq("id", lancamentoId)
          .eq("caixinha_id", id);

        if (erroExclusao) {
          await supabaseAdmin
            .from("rendimentos_caixinhas")
            .delete()
            .eq("id", novoRendimento.id);

          throw erroExclusao;
        }
      } else {
        const tipoBanco =
          tipoDestino === "SALDO_INICIAL"
            ? "ENTRADA"
            : tipoDestino;

        const { data: novaMovimentacao, error: erroInsercao } =
          await supabaseAdmin
            .from("movimentacoes_caixinhas")
            .insert([
              {
                caixinha_id: id,
                tipo: tipoBanco,
                valor: valorNumerico,
                descricao: descricaoFinal || null,
              },
            ])
            .select()
            .single();

        if (erroInsercao) throw erroInsercao;

        const { error: erroExclusao } = await supabaseAdmin
          .from("rendimentos_caixinhas")
          .delete()
          .eq("id", lancamentoId)
          .eq("caixinha_id", id);

        if (erroExclusao) {
          await supabaseAdmin
            .from("movimentacoes_caixinhas")
            .delete()
            .eq("id", novaMovimentacao.id);

          throw erroExclusao;
        }
      }

      const { data: caixinhaAtualizada, error: erroSaldo } =
        await supabaseAdmin
          .from("caixinhas")
          .update({
            saldo: novoSaldo,
            updated_at: new Date().toISOString(),
          })
          .eq("id", id)
          .select()
          .single();

      if (erroSaldo) throw erroSaldo;

      res.json({
        sucesso: true,
        mensagem: "Lançamento atualizado com sucesso.",
        caixinha: caixinhaAtualizada,
      });
    } catch (erro) {
      console.error("Erro ao editar lançamento:", erro.message);

      res.status(500).json({
        sucesso: false,
        erro: erro.message,
      });
    }
  },
);

// ==========================================
// EXCLUIR MOVIMENTAÇÃO MANUAL DA CAIXINHA
// ==========================================

app.delete(
  "/api/caixinhas/:id/movimentacoes/:movimentacaoId",
  exigirAdmin,
  async (req, res) => {
    try {
      const { id, movimentacaoId } = req.params;

      const { data: movimentacao, error: erroMovimentacao } = await supabaseAdmin
        .from("movimentacoes_caixinhas")
        .select("id, caixinha_id, tipo, valor, transacao_pierre_id")
        .eq("id", movimentacaoId)
        .eq("caixinha_id", id)
        .single();

      if (erroMovimentacao || !movimentacao) {
        return res.status(404).json({
          sucesso: false,
          erro: "Movimentação não encontrada.",
        });
      }

      if (movimentacao.transacao_pierre_id) {
        return res.status(403).json({
          sucesso: false,
          erro: "Movimentações automáticas do Pierre não podem ser excluídas.",
        });
      }

      const { data: caixinha, error: erroCaixinha } = await supabaseAdmin
        .from("caixinhas")
        .select("id, saldo")
        .eq("id", id)
        .single();

      if (erroCaixinha || !caixinha) {
        return res.status(404).json({
          sucesso: false,
          erro: "Caixinha não encontrada.",
        });
      }

      const valor = Number(movimentacao.valor || 0);

      const efeito =
        movimentacao.tipo === "SAIDA"
          ? -valor
          : valor;

      const novoSaldo =
        Number(caixinha.saldo || 0) - efeito;

      if (novoSaldo < 0) {
        return res.status(400).json({
          sucesso: false,
          erro: "Não é possível excluir pois o saldo ficaria negativo.",
        });
      }

      const { error: erroExclusao } = await supabaseAdmin
        .from("movimentacoes_caixinhas")
        .delete()
        .eq("id", movimentacaoId)
        .eq("caixinha_id", id);

      if (erroExclusao) {
        throw erroExclusao;
      }

      const { data: caixinhaAtualizada, error: erroSaldo } = await supabaseAdmin
        .from("caixinhas")
        .update({
          saldo: novoSaldo,
          updated_at: new Date().toISOString(),
        })
        .eq("id", id)
        .select()
        .single();

      if (erroSaldo) {
        throw erroSaldo;
      }

      res.json({
        sucesso: true,
        mensagem: "Movimentação excluída com sucesso.",
        caixinha: caixinhaAtualizada,
      });
    } catch (erro) {
      console.error("Erro ao excluir movimentação:", erro.message);

      res.status(500).json({
        sucesso: false,
        erro: erro.message,
      });
    }
  },
);

// ==========================================
// EDITAR RENDIMENTO MANUAL
// ==========================================

app.put(
  "/api/caixinhas/:id/rendimentos/:rendimentoId",
  exigirAdmin,
  async (req, res) => {
    try {
      const { id, rendimentoId } = req.params;

      const {
        valor,
        descricao,
        converterParaSaldoInicial = false,
      } = req.body;

      const valorNumerico = Number(valor);

      if (!Number.isFinite(valorNumerico) || valorNumerico <= 0) {
        return res.status(400).json({
          sucesso: false,
          erro: "O valor deve ser maior que zero.",
        });
      }

      const { data: rendimento, error: erroRendimento } = await supabaseAdmin
        .from("rendimentos_caixinhas")
        .select("id, caixinha_id, valor, descricao")
        .eq("id", rendimentoId)
        .eq("caixinha_id", id)
        .single();

      if (erroRendimento || !rendimento) {
        return res.status(404).json({
          sucesso: false,
          erro: "Rendimento não encontrado.",
        });
      }

      const { data: caixinha, error: erroCaixinha } = await supabaseAdmin
        .from("caixinhas")
        .select("id, saldo")
        .eq("id", id)
        .single();

      if (erroCaixinha || !caixinha) {
        return res.status(404).json({
          sucesso: false,
          erro: "Caixinha não encontrada.",
        });
      }

      const valorAntigo = Number(rendimento.valor || 0);

      const novoSaldo =
        Number(caixinha.saldo || 0) -
        valorAntigo +
        valorNumerico;

      if (novoSaldo < 0) {
        return res.status(400).json({
          sucesso: false,
          erro: "Essa alteração deixaria a caixinha com saldo negativo.",
        });
      }

      if (converterParaSaldoInicial === true) {
        const { data: novaMovimentacao, error: erroInsercao } =
          await supabaseAdmin
            .from("movimentacoes_caixinhas")
            .insert([
              {
                caixinha_id: id,
                tipo: "ENTRADA",
                valor: valorNumerico,
                descricao: descricao?.trim() || "Saldo inicial",
              },
            ])
            .select()
            .single();

        if (erroInsercao) {
          throw erroInsercao;
        }

        const { error: erroExcluirRendimento } = await supabaseAdmin
          .from("rendimentos_caixinhas")
          .delete()
          .eq("id", rendimentoId)
          .eq("caixinha_id", id);

        if (erroExcluirRendimento) {
          await supabaseAdmin
            .from("movimentacoes_caixinhas")
            .delete()
            .eq("id", novaMovimentacao.id);

          throw erroExcluirRendimento;
        }

        const { data: caixinhaAtualizada, error: erroSaldo } = await supabaseAdmin
          .from("caixinhas")
          .update({
            saldo: novoSaldo,
            updated_at: new Date().toISOString(),
          })
          .eq("id", id)
          .select()
          .single();

        if (erroSaldo) {
          throw erroSaldo;
        }

        return res.json({
          sucesso: true,
          mensagem: "Rendimento convertido para saldo inicial.",
          movimentacao: novaMovimentacao,
          caixinha: caixinhaAtualizada,
        });
      }

      const { data: rendimentoAtualizado, error: erroAtualizacao } =
        await supabaseAdmin
          .from("rendimentos_caixinhas")
          .update({
            valor: valorNumerico,
            descricao: descricao?.trim() || "Rendimento",
          })
          .eq("id", rendimentoId)
          .eq("caixinha_id", id)
          .select()
          .single();

      if (erroAtualizacao) {
        throw erroAtualizacao;
      }

      const { data: caixinhaAtualizada, error: erroSaldo } = await supabaseAdmin
        .from("caixinhas")
        .update({
          saldo: novoSaldo,
          updated_at: new Date().toISOString(),
        })
        .eq("id", id)
        .select()
        .single();

      if (erroSaldo) {
        throw erroSaldo;
      }

      res.json({
        sucesso: true,
        mensagem: "Rendimento atualizado com sucesso.",
        rendimento: rendimentoAtualizado,
        caixinha: caixinhaAtualizada,
      });
    } catch (erro) {
      console.error("Erro ao editar rendimento:", erro.message);

      res.status(500).json({
        sucesso: false,
        erro: erro.message,
      });
    }
  },
);

// ==========================================
// EXCLUIR RENDIMENTO MANUAL
// ==========================================

app.delete(
  "/api/caixinhas/:id/rendimentos/:rendimentoId",
  exigirAdmin,
  async (req, res) => {
    try {
      const { id, rendimentoId } = req.params;

      const { data: rendimento, error: erroRendimento } = await supabaseAdmin
        .from("rendimentos_caixinhas")
        .select("id, caixinha_id, valor")
        .eq("id", rendimentoId)
        .eq("caixinha_id", id)
        .single();

      if (erroRendimento || !rendimento) {
        return res.status(404).json({
          sucesso: false,
          erro: "Rendimento não encontrado.",
        });
      }

      const { data: caixinha, error: erroCaixinha } = await supabaseAdmin
        .from("caixinhas")
        .select("id, saldo")
        .eq("id", id)
        .single();

      if (erroCaixinha || !caixinha) {
        return res.status(404).json({
          sucesso: false,
          erro: "Caixinha não encontrada.",
        });
      }

      const novoSaldo =
        Number(caixinha.saldo || 0) -
        Number(rendimento.valor || 0);

      if (novoSaldo < 0) {
        return res.status(400).json({
          sucesso: false,
          erro: "Não é possível excluir pois o saldo ficaria negativo.",
        });
      }

      const { error: erroExclusao } = await supabaseAdmin
        .from("rendimentos_caixinhas")
        .delete()
        .eq("id", rendimentoId)
        .eq("caixinha_id", id);

      if (erroExclusao) {
        throw erroExclusao;
      }

      const { data: caixinhaAtualizada, error: erroSaldo } = await supabaseAdmin
        .from("caixinhas")
        .update({
          saldo: novoSaldo,
          updated_at: new Date().toISOString(),
        })
        .eq("id", id)
        .select()
        .single();

      if (erroSaldo) {
        throw erroSaldo;
      }

      res.json({
        sucesso: true,
        mensagem: "Rendimento excluído com sucesso.",
        caixinha: caixinhaAtualizada,
      });
    } catch (erro) {
      console.error("Erro ao excluir rendimento:", erro.message);

      res.status(500).json({
        sucesso: false,
        erro: erro.message,
      });
    }
  },
);

// ==========================================
// EDITAR CAIXINHA
// ==========================================

app.put("/api/caixinhas/:id", exigirAdmin, async (req, res) => {
  try {
    const { id } = req.params;

    const { nome, meta, descricao } = req.body;

    if (!nome || meta === undefined) {
      return res.status(400).json({
        sucesso: false,

        erro: "Nome e meta são obrigatórios.",
      });
    }

    const metaNumerica = Number(meta);

    if (!Number.isFinite(metaNumerica) || metaNumerica <= 0) {
      return res.status(400).json({
        sucesso: false,

        erro: "A meta deve ser maior que zero.",
      });
    }

    const { data, error } = await supabaseAdmin
      .from("caixinhas")
      .update({
        nome: nome.trim(),

        meta: metaNumerica,

        descricao: descricao?.trim() || null,

        updated_at: new Date().toISOString(),
      })
      .eq("id", id)
      .select()
      .single();

    if (error) {
      throw error;
    }

    res.json({
      sucesso: true,

      mensagem: "Caixinha atualizada com sucesso.",

      caixinha: data,
    });
  } catch (erro) {
    console.error("Erro ao editar caixinha:", erro.message);

    res.status(500).json({
      sucesso: false,
      erro: erro.message,
    });
  }
});

// ==========================================
// EXCLUIR CAIXINHA
// ==========================================

app.delete("/api/caixinhas/:id", exigirAdmin, async (req, res) => {
  try {
    const { id } = req.params;

    const { error: erroMovimentacoes } = await supabaseAdmin
      .from("movimentacoes_caixinhas")
      .delete()
      .eq("caixinha_id", id);

    if (erroMovimentacoes) {
      throw erroMovimentacoes;
    }

    const { data, error } = await supabaseAdmin
      .from("caixinhas")
      .delete()
      .eq("id", id)
      .select()
      .single();

    if (error) {
      throw error;
    }

    res.json({
      sucesso: true,

      mensagem: "Caixinha excluída com sucesso.",

      caixinha: data,
    });
  } catch (erro) {
    console.error("Erro ao excluir caixinha:", erro.message);

    res.status(500).json({
      sucesso: false,
      erro: erro.message,
    });
  }
});

// ==========================================
// DASHBOARD DA CAIXINHA
// ==========================================

app.get("/api/caixinhas/:id/dashboard", exigirAdmin, async (req, res) => {
  try {
    const { id } = req.params;

    // ==========================================
    // BUSCAR CAIXINHA
    // ==========================================

    const { data: caixinha, error: erroCaixinha } = await supabaseAdmin
      .from("caixinhas")
      .select("id, nome, descricao, saldo, meta, created_at, updated_at")
      .eq("id", id)
      .single();

    if (erroCaixinha || !caixinha) {
      return res.status(404).json({
        sucesso: false,
        erro: "Caixinha não encontrada.",
      });
    }

    // ==========================================
    // BUSCAR MOVIMENTAÇÕES
    // ==========================================

    const {
      data: movimentacoes,
      error: erroMovimentacoes,
    } = await supabaseAdmin
      .from("movimentacoes_caixinhas")
      .select(
        "id, caixinha_id, tipo, valor, descricao, transacao_pierre_id, created_at",
      )
      .eq("caixinha_id", id)
      .order("created_at", {
        ascending: false,
      });

    if (erroMovimentacoes) {
      throw erroMovimentacoes;
    }

    // ==========================================
    // BUSCAR RENDIMENTOS
    // ==========================================

    const {
      data: rendimentos,
      error: erroRendimentos,
    } = await supabaseAdmin
      .from("rendimentos_caixinhas")
      .select("id, caixinha_id, valor, descricao, data, created_at, transacao_pierre_id")
      .eq("caixinha_id", id)
      .order("created_at", {
        ascending: false,
      });

    if (erroRendimentos) {
      throw erroRendimentos;
    }

    // ==========================================
    // CALCULAR TOTAIS
    // ==========================================

    const listaMovimentacoes = movimentacoes || [];
    const listaRendimentos = rendimentos || [];

    const totalEntradas = listaMovimentacoes
      .filter((item) => item.tipo === "ENTRADA")
      .reduce((total, item) => {
        return total + Number(item.valor || 0);
      }, 0);

    const totalSaidas = listaMovimentacoes
      .filter((item) => item.tipo === "SAIDA")
      .reduce((total, item) => {
        return total + Number(item.valor || 0);
      }, 0);

    const totalRendimentos = listaRendimentos.reduce(
      (total, item) => {
        return total + Number(item.valor || 0);
      },
      0,
    );

    // ==========================================
    // PROGRESSO DA META
    // ==========================================

    const saldo = Number(caixinha.saldo || 0);
    const meta = Number(caixinha.meta || 0);

    const progresso =
      meta > 0
        ? Math.min((saldo / meta) * 100, 100)
        : 0;

    // ==========================================
    // HISTÓRICO UNIFICADO
    // ==========================================

    const historicoMovimentacoes = listaMovimentacoes.map(
      (item) => ({
        id: item.id,
        tipo: item.tipo,
        valor: Number(item.valor || 0),
        descricao: item.descricao || "",
        transacao_pierre_id:
          item.transacao_pierre_id || null,
        data: item.created_at,
        origem: item.transacao_pierre_id
          ? "AUTOMATICO"
          : "MANUAL",
      }),
    );

    const historicoRendimentos = listaRendimentos.map(
      (item) => ({
        id: item.id,
        tipo: "RENDIMENTO",
        valor: Number(item.valor || 0),
        descricao: item.descricao || "Rendimento",
        transacao_pierre_id: item.transacao_pierre_id || null,
        data: item.data || item.created_at,
        origem: item.transacao_pierre_id ? "AUTOMATICO" : "MANUAL",
      }),
    );

    const historico = [
      ...historicoMovimentacoes,
      ...historicoRendimentos,
    ].sort((a, b) => {
      return new Date(b.data) - new Date(a.data);
    });

    // ==========================================
    // RESPOSTA
    // ==========================================

    res.json({
      sucesso: true,

      caixinha: {
        ...caixinha,

        saldo,

        meta,

        progresso,
      },

      resumo: {
        totalEntradas,
        totalSaidas,
        totalRendimentos,
      },

      historico,
    });
  } catch (erro) {
    console.error(
      "Erro ao carregar dashboard da caixinha:",
      erro.message,
    );

    res.status(500).json({
      sucesso: false,
      erro: erro.message,
    });
  }
});

// ==========================================
// PLANO (checklist e ideias) - BUSCAR E SALVAR
// Tabela: supabase/plano.sql
// ==========================================

function limparPlano(dados) {
  const texto = (valor, max) => String(valor ?? "").slice(0, max);
  const lista = (valor) => (Array.isArray(valor) ? valor.slice(0, 300) : []);
  const done = {};

  if (dados && typeof dados.done === "object" && !Array.isArray(dados.done)) {
    for (const [id, marcado] of Object.entries(dados.done).slice(0, 600)) {
      if (marcado === true) done[texto(id, 40)] = true;
    }
  }

  return {
    done,
    tasks: lista(dados?.tasks).map((t) => ({
      id: texto(t?.id, 40),
      t: texto(t?.t, 200),
      f: Math.min(3, Math.max(0, Number(t?.f) || 0)),
      a: texto(t?.a, 40),
      q: texto(t?.q, 20),
      o: texto(t?.o, 300),
    })),
    ideas: lista(dados?.ideas).map((i) => ({
      id: texto(i?.id, 40),
      t: texto(i?.t, 200),
      p: texto(i?.p, 300),
    })),
    logs: lista(dados?.logs).map((l) => ({
      id: texto(l?.id, 40),
      d: texto(l?.d, 10),
      t: texto(l?.t, 1000),
    })),
  };
}

app.get("/api/plano", exigirAdmin, async (req, res) => {
  try {
    const { data, error } = await supabaseAdmin
      .from("plano_usuario")
      .select("dados, updated_at")
      .eq("user_id", req.usuario.id)
      .maybeSingle();

    if (error) throw error;

    res.json({ sucesso: true, plano: data ? limparPlano(data.dados) : null });
  } catch (erro) {
    console.error("Erro ao buscar plano:", erro.message);
    res.status(500).json({ sucesso: false, erro: "Não foi possível carregar o plano." });
  }
});

app.put("/api/plano", exigirAdmin, async (req, res) => {
  try {
    const dados = limparPlano(req.body?.plano);

    const { error } = await supabaseAdmin.from("plano_usuario").upsert(
      { user_id: req.usuario.id, dados, updated_at: new Date().toISOString() },
      { onConflict: "user_id" },
    );

    if (error) throw error;

    res.json({ sucesso: true });
  } catch (erro) {
    console.error("Erro ao salvar plano:", erro.message);
    res.status(500).json({ sucesso: false, erro: "Não foi possível salvar o plano." });
  }
});

// ==========================================
// MEU DIA (tarefas de hoje, rotina e anotações) - BUSCAR E SALVAR
// Tabela: supabase/dia_usuario.sql
// ==========================================

function limparDia(dados) {
  const texto = (v, max) => String(v ?? "").slice(0, max);
  const lista = (v, max = 300) => (Array.isArray(v) ? v.slice(0, max) : []);
  const hora = (v) => (/^\d{2}:\d{2}$/.test(String(v || "")) ? String(v) : "");
  const data = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || "")) ? String(v) : "");
  const rotinaFeita = {};
  if (dados?.rotinaFeita && typeof dados.rotinaFeita === "object") {
    // guarda só os últimos 60 dias
    for (const [dia, ids] of Object.entries(dados.rotinaFeita).sort().slice(-60)) {
      if (data(dia)) rotinaFeita[dia] = lista(ids, 100).map((id) => texto(id, 40));
    }
  }
  return {
    tarefas: lista(dados?.tarefas).map((t) => ({
      id: texto(t?.id, 40),
      t: texto(t?.t, 200),
      hora: hora(t?.hora),
      data: data(t?.data),
      feito: t?.feito === true,
    })),
    rotina: lista(dados?.rotina, 100).map((r) => ({
      id: texto(r?.id, 40),
      t: texto(r?.t, 200),
      hora: hora(r?.hora),
      dias: lista(r?.dias, 7).map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6),
    })),
    rotinaFeita,
    notas: lista(dados?.notas, 200).map((n) => ({
      id: texto(n?.id, 40),
      t: texto(n?.t, 1000),
      criado: texto(n?.criado, 30),
    })),
  };
}

app.get("/api/dia", exigirAdmin, async (req, res) => {
  try {
    const { data, error } = await supabaseAdmin
      .from("dia_usuario")
      .select("dados")
      .eq("user_id", req.usuario.id)
      .maybeSingle();
    if (error) throw error;
    res.json({ sucesso: true, dia: data ? limparDia(data.dados) : null });
  } catch (erro) {
    console.error("Erro ao buscar Meu dia:", erro.message);
    res.status(500).json({ sucesso: false, erro: "Não foi possível carregar o seu dia." });
  }
});

app.put("/api/dia", exigirAdmin, async (req, res) => {
  try {
    const { error } = await supabaseAdmin.from("dia_usuario").upsert(
      { user_id: req.usuario.id, dados: limparDia(req.body?.dia), updated_at: new Date().toISOString() },
      { onConflict: "user_id" },
    );
    if (error) throw error;
    res.json({ sucesso: true });
  } catch (erro) {
    console.error("Erro ao salvar Meu dia:", erro.message);
    res.status(500).json({ sucesso: false, erro: "Não foi possível salvar o seu dia." });
  }
});

// ==========================================
// CONTAS FIXAS - BUSCAR
// ==========================================

app.get("/api/contas-fixas", exigirAdmin, async (req, res) => {
  try {
    const { data, error } = await supabase
      .from("contas_fixas")
      .select("*")
      .eq("user_id", req.usuario.id)
      .order("created_at", {
        ascending: true,
      });

    if (error) {
      throw error;
    }

    res.json({
  sucesso: true,

  contas: (data || []).map((conta) => ({
    id: conta.id,

    name: conta.name,

    amount: Number(conta.amount || 0),

    day: Number(conta.day || 1),

    category: conta.category || "Outros",

    tipo: conta.tipo || "fixa",

    totalParcelas:
      conta.total_parcelas !== null &&
      conta.total_parcelas !== undefined
        ? Number(conta.total_parcelas)
        : null,

    parcelaAtual:
      conta.parcela_atual !== null &&
      conta.parcela_atual !== undefined
        ? Number(conta.parcela_atual)
        : null,

    anoInicioParcela:
      conta.ano_inicio_parcela !== null &&
      conta.ano_inicio_parcela !== undefined
        ? Number(conta.ano_inicio_parcela)
        : null,

    mesInicioParcela:
      conta.mes_inicio_parcela !== null &&
      conta.mes_inicio_parcela !== undefined
        ? Number(conta.mes_inicio_parcela)
        : null,

    pagamentos:
      Array.isArray(conta.pagamentos)
        ? conta.pagamentos
        : [],

    finalizada: conta.finalizada === true,

    created_at: conta.created_at,

    updated_at: conta.updated_at,
  })),
});
  } catch (erro) {
    console.error(
      "Erro ao buscar contas fixas:",
      erro.message,
    );

    res.status(500).json({
      sucesso: false,
      erro: erro.message,
    });
  }
});

// ==========================================
// CONTAS FIXAS - CRIAR
// ==========================================

app.post("/api/contas-fixas", exigirAdmin, async (req, res) => {
  try {
    const {
      id,
      name,
      amount,
      day,
      category,
      tipo,
      totalParcelas,
      parcelaAtual,
      anoInicioParcela,
      mesInicioParcela,
      pagamentos,
      finalizada,
    } = req.body;

    if (!name || !String(name).trim()) {
      return res.status(400).json({
        sucesso: false,
        erro: "O nome da conta é obrigatório.",
      });
    }

    const valor = Number(amount);
    const dia = Number(day);

    if (!Number.isFinite(valor) || valor <= 0) {
      return res.status(400).json({
        sucesso: false,
        erro: "O valor da conta deve ser maior que zero.",
      });
    }

    if (!Number.isInteger(dia) || dia < 1 || dia > 31) {
      return res.status(400).json({
        sucesso: false,
        erro: "O dia deve estar entre 1 e 31.",
      });
    }

    const conta = {
      user_id: req.usuario.id,

      name: String(name).trim(),

      amount: valor,

      day: dia,

      category: category || "Outros",

      tipo: tipo || "fixa",

      total_parcelas:
        totalParcelas !== null &&
        totalParcelas !== undefined &&
        totalParcelas !== ""
          ? Number(totalParcelas)
          : null,

      parcela_atual:
        parcelaAtual !== null &&
        parcelaAtual !== undefined &&
        parcelaAtual !== ""
          ? Number(parcelaAtual)
          : null,

      ano_inicio_parcela:
        anoInicioParcela !== null &&
        anoInicioParcela !== undefined
          ? Number(anoInicioParcela)
          : null,

      mes_inicio_parcela:
        mesInicioParcela !== null &&
        mesInicioParcela !== undefined
          ? Number(mesInicioParcela)
          : null,

      pagamentos:
        Array.isArray(pagamentos)
          ? pagamentos
          : [],

      finalizada:
        finalizada === true,
    };

        // Preservar o ID antigo durante a migração
    if (id) {
      conta.id = id;
    }

    // ==========================================
    // EVITAR DUPLICAÇÃO DE CONTA FIXA
    // ==========================================

    const {
      data: contaExistente,
      error: erroExistente,
    } = await supabase
      .from("contas_fixas")
      .select("id")
      .eq("user_id", req.usuario.id)
      .eq("name", conta.name)
      .eq("amount", conta.amount)
      .eq("day", conta.day)
      .eq("tipo", conta.tipo)
      .maybeSingle();

    if (erroExistente) {
      throw erroExistente;
    }

    if (contaExistente) {
      return res.status(409).json({
        sucesso: false,
        erro: "Essa conta já está cadastrada.",
      });
    }

    const {
      data,
      error,
    } = await supabase
      .from("contas_fixas")
      .insert([conta])
      .select()
      .single();

    if (error) {
      throw error;
    }

    res.status(201).json({
      sucesso: true,
      mensagem: "Conta fixa criada com sucesso.",
      conta: data,
    });
  } catch (erro) {
    console.error(
      "Erro ao criar conta fixa:",
      erro.message,
    );

    res.status(500).json({
      sucesso: false,
      erro: erro.message,
    });
  }
});

// ==========================================
// CONTAS FIXAS - ATUALIZAR
// ==========================================

app.put("/api/contas-fixas/:id", exigirAdmin, async (req, res) => {
  try {
    const { id } = req.params;

    const {
      name,
      amount,
      day,
      category,
      tipo,
      totalParcelas,
      parcelaAtual,
      anoInicioParcela,
      mesInicioParcela,
      pagamentos,
      finalizada,
    } = req.body;

    const { data, error } = await supabase
      .from("contas_fixas")
      .update({
        name: String(name || "").trim(),

        amount: Number(amount),

        day: Number(day),

        category: category || "Outros",

        tipo: tipo || "fixa",

        total_parcelas:
          totalParcelas !== null &&
          totalParcelas !== undefined &&
          totalParcelas !== ""
            ? Number(totalParcelas)
            : null,

        parcela_atual:
          parcelaAtual !== null &&
          parcelaAtual !== undefined &&
          parcelaAtual !== ""
            ? Number(parcelaAtual)
            : null,

        ano_inicio_parcela:
          anoInicioParcela !== null &&
          anoInicioParcela !== undefined
            ? Number(anoInicioParcela)
            : null,

        mes_inicio_parcela:
          mesInicioParcela !== null &&
          mesInicioParcela !== undefined
            ? Number(mesInicioParcela)
            : null,

        pagamentos:
          Array.isArray(pagamentos)
            ? pagamentos
            : [],

        finalizada:
          finalizada === true,

        updated_at: new Date().toISOString(),
      })
      .eq("id", id)
      .eq("user_id", req.usuario.id)
      .select()
      .single();

    if (error) {
      throw error;
    }

    res.json({
      sucesso: true,
      mensagem: "Conta fixa atualizada.",
      conta: data,
    });
  } catch (erro) {
    console.error(
      "Erro ao atualizar conta fixa:",
      erro.message,
    );

    res.status(500).json({
      sucesso: false,
      erro: erro.message,
    });
  }
});

// ==========================================
// CONTAS FIXAS - EXCLUIR
// ==========================================

app.delete("/api/contas-fixas/:id", exigirAdmin, async (req, res) => {
  try {
    const { id } = req.params;

    const { data, error } = await supabase
      .from("contas_fixas")
      .delete()
      .eq("id", id)
      .eq("user_id", req.usuario.id)
      .select()
      .single();

    if (error) {
      throw error;
    }

    res.json({
      sucesso: true,
      mensagem: "Conta fixa excluída.",
      conta: data,
    });
  } catch (erro) {
    console.error(
      "Erro ao excluir conta fixa:",
      erro.message,
    );

    res.status(500).json({
      sucesso: false,
      erro: erro.message,
    });
  }
});

// ==========================================
// HEALTH CHECK
// ==========================================

app.get("/api/health", (_req, res) => {
  res.status(200).json({
    sucesso: true,
    status: "ok",
  });
});

// ==========================================
// ABRIR O SITE
// ==========================================

app.use((req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

// ==========================================
// INICIAR SERVIDOR
// ==========================================

const servidor = app.listen(PORT, HOST, () => {
  console.log("");

  console.log("=================================");

  console.log("      MEU APP FINANCEIRO");

  console.log("=================================");

  console.log("");

  console.log(`Servidor: http://${HOST}:${PORT}`);

  console.log("");

  console.log("Conexão com o Pierre preparada.");

  // Verificação de leitura em produção: usa a mesma rotina da rota autenticada.
  // Não publica rota de diagnóstico, não registra valores, IDs ou credenciais.
  void (async () => {
    let status = 200;
    const resposta = {
      status(codigo) { status = codigo; return this; },
      json(dados) {
        const resumos = Array.isArray(dados?.resumos) ? dados.resumos : [];
        const faturas = Array.isArray(dados?.faturas) ? dados.faturas : [];
        console.info("[PIERRE_FATURAS] teste_real", JSON.stringify({
          status, sucesso: dados?.sucesso === true, parcial: dados?.parcial === true,
          faturas: faturas.length, resumos: resumos.length,
          comLimite: resumos.filter(r => r.credit_limit != null).length,
          comDisponivel: resumos.filter(r => r.available_credit_limit != null).length
        }));
      }
    };
    try { await consultarFaturas({query: {}}, resposta); }
    catch { console.warn("[PIERRE_FATURAS] teste_real falhou"); }
  })();

  console.log("");
});

servidor.on("error", (erro) => {
  console.error("Erro ao iniciar servidor:", erro);
  process.exitCode = 1;
});
