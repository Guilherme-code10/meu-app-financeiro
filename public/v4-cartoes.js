// =========================================================
// MEU FINANCEIRO V4 — "SEUS CARTÕES"
// Lista todas as contas de cartão que o Pierre trouxe (um banco pode ter
// titular, adicional e virtual separados) e deixa escolher, para cada uma:
// mostrar separado, somar na fatura de outro cartão ou esconder.
// =========================================================

(() => {
  if (typeof mostrarCartoesEFaturas !== "function" || typeof modoCartao !== "function") return;

  const brl = (v) => Number(v || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  const esc = (s) =>
    String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

  const nomeCartao = (c) => `${c.nome}${c.ultimos4 ? ` · final ${c.ultimos4}` : ""}`;

  function montar() {
    let painel = document.querySelector("#v4Cartoes");
    if (painel) return painel;
    const titulo = document.querySelector("#cartoes > .section-title");
    if (!titulo) return null;
    painel = document.createElement("details");
    painel.id = "v4Cartoes";
    painel.className = "panel v4c";
    titulo.insertAdjacentElement("afterend", painel);

    painel.addEventListener("change", async (e) => {
      const sel = e.target.closest("select[data-cartao]");
      if (!sel) return;
      const accountId = sel.dataset.cartao;
      const [modo, somarEm] = sel.value.split("|");
      sel.disabled = true;
      try {
        await buscarDados("/api/cartoes/agrupamento", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ accountId, modo, somarEm: somarEm || null }),
        });
        agrupamentoCartoes[accountId] = { modo, somarEm: somarEm || null };
        painel.dataset.aberto = "1";
        mostrarCartoesEFaturas();
        if (typeof atualizarCompromissosMes === "function") atualizarCompromissosMes();
      } catch (erro) {
        sel.disabled = false;
        const aviso = painel.querySelector(".v4c-erro");
        if (aviso) aviso.textContent = erro.message || "Não foi possível salvar.";
      }
    });

    painel.addEventListener("click", async (e) => {
      const editar = e.target.closest("button[data-ajustar-fatura]");
      const remover = e.target.closest("button[data-remover-ajuste-fatura]");
      const botao = editar || remover;
      if (!botao) return;

      const accountId = botao.dataset.cartao;
      const periodKey = botao.dataset.mes;
      if (!accountId || !periodKey) {
        window.alert("Não encontrei o cartão ou o mês desta fatura.");
        return;
      }

      try {
        botao.disabled = true;
        if (editar) {
          const atual = String(botao.dataset.valor || "");
          const prefill = atual ? Number(atual).toFixed(2).replace(".", ",") : "";
          const digitado = window.prompt(
            "Informe o valor da fatura que aparece no app do banco:",
            prefill,
          );
          if (digitado === null) return;

          let normalizado = String(digitado).trim().replace(/[R$\s]/g, "");
          if (normalizado.includes(",")) {
            normalizado = normalizado.replace(/\./g, "").replace(",", ".");
          }
          const value = Number(normalizado);
          if (!Number.isFinite(value) || value < 0 || value > 100000000) {
            window.alert("Digite um valor válido, por exemplo 1.732,00.");
            return;
          }

          await buscarDados("/api/bills/manual-adjustment", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ accountId, periodKey, value }),
          });
        } else {
          if (!window.confirm("Remover o valor manual e voltar ao valor do Pierre?")) return;
          await buscarDados("/api/bills/manual-adjustment", {
            method: "DELETE",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ accountId, periodKey }),
          });
        }

        painel.dataset.aberto = "1";
        if (typeof carregarDados === "function") await carregarDados(true);
      } catch (erro) {
        window.alert(erro.message || "Não foi possível atualizar a fatura.");
      } finally {
        botao.disabled = false;
      }
    });

    return painel;
  }

  function desenhar() {
    const painel = montar();
    if (!painel) return;
    const cartoes = state.cartoes || [];
    if (cartoes.length < 2) {
      painel.hidden = true;
      return;
    }
    painel.hidden = false;
    const aberto = painel.open || painel.dataset.aberto === "1";

    const porBanco = new Map();
    cartoes.forEach((c) => porBanco.set(c.banco, [...(porBanco.get(c.banco) || []), c]));
    const varios = [...porBanco.values()].some((l) => l.length > 1);

    const linhas = cartoes
      .map((c) => {
        const config = agrupamentoCartoes[String(c.id)] || { modo: "SEPARADO" };
        const atual = config.modo === "SOMAR" ? `SOMAR|${config.somarEm}` : config.modo || "SEPARADO";
        const outros = cartoes.filter((o) => o.id !== c.id && (agrupamentoCartoes[String(o.id)]?.modo || "SEPARADO") === "SEPARADO");
        const faturasDoCartao = (state.faturas || []).filter((f) => String(f.accountId) === String(c.id));
        const faturaAtual = obterFaturaDestaqueDoCartao(faturasDoCartao);
        const resumoAtual = (state.resumos || []).find((r) => String(r.account_id || r.accountId || "") === String(c.id));
        const datasFatura = faturasDoCartao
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
        const periodoFatura =
          String(c.vencimento || faturaAtual?.dueDate || resumoAtual?.dueDate || "").substring(0, 7) ||
          proximaFatura?.substring(0, 7) ||
          mesSeguinte;
        const ajusteManualAtivo = resumoAtual?.ajusteManual === true || faturaAtual?.ajusteManual === true;
        const valorOriginalPierre = resumoAtual?.valorOriginalPierre ?? faturaAtual?.valorOriginalPierre;
        const valorAtual = valorFaturaDoCartao(c);
        const opcoes = [
          `<option value="SEPARADO" ${atual === "SEPARADO" ? "selected" : ""}>Mostrar separado</option>`,
          ...outros.map(
            (o) => `<option value="SOMAR|${esc(o.id)}" ${atual === `SOMAR|${o.id}` ? "selected" : ""}>Somar na fatura de ${esc(nomeCartao(o))}</option>`,
          ),
          `<option value="ESCONDER" ${atual === "ESCONDER" ? "selected" : ""}>Esconder</option>`,
        ].join("");
        return `<li class="v4c-item">
          <div class="v4c-info">
            <strong>${esc(c.nome)}</strong>
            <small>${esc(c.banco)}${c.ultimos4 ? ` · final ${esc(c.ultimos4)}` : ""}${c.bandeira ? ` · ${esc(c.bandeira)}` : ""}</small>
          </div>
          <span class="v4c-valor" title="Fatura do ciclo informada pelo banco ou valor manual confirmado no banco">${valorAtual == null ? "Aguardando fatura" : esc(brl(valorAtual))}</span>
          <div class="v4c-ajustes">
            <button type="button" data-ajustar-fatura data-cartao="${esc(c.id)}" data-mes="${esc(periodoFatura)}" data-valor="${esc(valorAtual ?? "")}" ${periodoFatura ? "" : "disabled"}>${ajusteManualAtivo ? "Editar valor manual" : "Informar valor do banco"}</button>
            ${ajusteManualAtivo ? `<button type="button" data-remover-ajuste-fatura data-cartao="${esc(c.id)}" data-mes="${esc(periodoFatura)}">Voltar ao Pierre</button><small>Manual · Pierre: ${esc(brl(valorOriginalPierre))}</small>` : ""}
          </div>
          <select data-cartao="${esc(c.id)}" aria-label="Como mostrar ${esc(c.nome)}">${opcoes}</select>
        </li>`;
      })
      .join("");

    painel.innerHTML = `
      <summary>
        <span>Seus cartões <small>${cartoes.length} contas de cartão${varios ? " · algum banco tem mais de um" : ""}</small></span>
      </summary>
      <p class="v4c-dica">Você pode informar o valor que aparece no app do banco para a fatura atual. O ajuste fica ligado apenas a este cartão e competência; o valor original do Pierre continua visível para comparação. Use "Voltar ao Pierre" para remover o ajuste.</p>
      <p class="v4c-erro" role="alert"></p>
      <ul class="v4c-lista">${linhas}</ul>
    `;
    painel.open = aberto;
  }

  // Diagnóstico: uma vez por abertura do app, manda o valor mostrado de cada
  // cartão para o servidor comparar com o que o Pierre devolve.
  let diagnosticoEnviado = false;
  function enviarDiagnostico() {
    if (diagnosticoEnviado || !(state.cartoes || []).length || !(state.faturas || []).length) return;
    diagnosticoEnviado = true;
    const cartoes = state.cartoes.map((c) => {
      const config = agrupamentoCartoes[String(c.id)] || { modo: "SEPARADO" };
      const temResumo = (state.resumos || []).some((r) => String(r.account_id || r.accountId || "") === String(c.id));
      return {
        id: c.id,
        modo: modoCartao(c),
        configurado: config.modo || "SEPARADO",
        somarEm: config.somarEm || null,
        valorProprio: valorFaturaDoCartao(c) == null ? null : Math.round(valorFaturaDoCartao(c) * 100) / 100,
        fonte: temResumo ? "resumo" : valorFaturaDoCartao(c) == null ? "indisponivel" : "fatura_real",
      };
    });
    buscarDados("/api/cartoes/diagnostico", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cartoes }),
    }).catch((erro) => console.warn("Diagnóstico das faturas:", erro.message));
  }

  const original = mostrarCartoesEFaturas;
  mostrarCartoesEFaturas = function v4MostrarCartoes(...args) {
    const r = original.apply(this, args);
    try {
      desenhar();
      enviarDiagnostico();
    } catch (erro) {
      console.warn("Seus cartões:", erro);
    }
    return r;
  };
})();
