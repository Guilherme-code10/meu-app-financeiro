(() => {
  const $ = id => document.getElementById(id);
  const section = $("reembolsos");
  if (!section) return;
  const fmt = n => (n/100).toLocaleString("pt-BR",{style:"currency",currency:"BRL"});
  const norm = v => String(v??"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").trim().toLowerCase();
  const today = () => new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Sao_Paulo"}).format(new Date());
  const el = (tag, text) => { const e=document.createElement(tag); if(text!==undefined) e.textContent=text; return e; };
  const cents = v => { const n=Number(v); return Math.round(n*100); };
  const json = (method, body) => ({method,headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
  let registros=[], fontes=new Map(), editando=null, carregando=0, salvando=false;
  const form=$("raForm"), mes=$("raMes"), filtro=$("raPessoaFiltro"), status=$("raStatus");
  mes.value=today().slice(0,7);
  function statusMsg(txt){status.textContent=txt;}
  function limpar(){
    editando=null;form.reset();
    $("raData").value=today(); $("raCompetencia").value=mes.value||today().slice(0,7);
    if(filtro.value) $("raPessoa").value=filtro.value;
    $("raParcela").value="1";$("raParcelas").value="1"; $("raFuturas").disabled=false;
    $("raFormTitulo").textContent="Registrar valor a receber";$("raSalvar").textContent="Registrar";$("raCancelar").hidden=true;
    atualizarFontes();
  }
  function listaFontes(){
    const unicas=new Map();
    for(const t of [...(state.transacoes||[]),...(state.transacoesParcelas||[])]){
      const id=t.id||t.transactionId||t.transaction_id, conta=t.accountId||t.account_id;
      if(!id||!conta||!t.data||!Number.isFinite(Number(t.valor))) continue;
      const info=analisarTransacao(t);
      if($("raTipo").value==="compra" ? !(info.ehCartao&&info.ehSaida) : !(info.ehEntrada&&!info.ehCartao)) continue;
      const key="tx:"+String(conta)+":"+String(id);
      if(!unicas.has(key)) unicas.set(key,t);
    }
    return [...unicas].sort((a,b)=>String(b[1].data).localeCompare(String(a[1].data)));
  }
  function atualizarFontes(escolha=$("raFonte").value){
    fontes=new Map(listaFontes());
    const busca=norm($("raFonteBusca").value), fonte=$("raFonte");
    const ocupadas=new Set(registros.filter(r=>r.id!==editando&&r.source_key).map(r=>r.source_key));
    fonte.replaceChildren(new Option("Sem vínculo / a conferir",""));
    const matches=[...fontes].filter(([k,t])=>!ocupadas.has(k)&&(!busca||norm([t.descricao,t.conta,t.data,Math.abs(t.valor)].join(" ")).includes(busca)));
    for(const [k,t] of matches.slice(0,200)){
      fonte.add(new Option(`${String(t.data).slice(0,10)} · ${t.conta} · ${t.descricao} · ${fmt(cents(Math.abs(t.valor)))}`,k));
    }
    if(escolha&&!Array.from(fonte.options).some(o=>o.value===escolha)){
      const t=fontes.get(escolha);
      const label=t ? `${String(t.data).slice(0,10)} · ${t.conta} · ${t.descricao}` : "Vínculo anterior (fora da consulta atual)";
      fonte.add(new Option(label,escolha));
    }
    fonte.value=escolha||"";
  }
  function preencherFonte(){
    const t=fontes.get($("raFonte").value);if(!t)return;
    const valor=cents(Math.abs(Number(t.valor)));
    $("raData").value=String(t.data).slice(0,10);
    $("raCartao").value=String(t.conta||"").slice(0,100);
    $("raDescricao").value=String(t.descricao||"").slice(0,160);
    if($("raTipo").value==="compra"){
      $("raBruto").value=(valor/100).toFixed(2);
      if(!editando) $("raValor").value=(valor/100).toFixed(2);
      const venc=t.installmentDueDate||t.creditCardData?.installmentDueDate;
      if(/^\d{4}-\d{2}/.test(String(venc||""))) $("raCompetencia").value=String(venc).slice(0,7);
      else statusMsg("Confirme o mês de vencimento da fatura antes de salvar.");
    } else if(!editando) $("raValor").value=(valor/100).toFixed(2);
  }
  function resumo(rows,competencia){
    const tot=(arr,tipo)=>arr.filter(r=>r.tipo===tipo).reduce((s,r)=>s+Number(r.valor_centavos),0);
    const atual=rows.filter(r=>r.competencia===competencia), anterior=rows.filter(r=>r.competencia<competencia), futuro=rows.filter(r=>r.competencia>competencia);
    const deb=tot(atual,"compra"), pagos=tot(atual,"pagamento"), prev=tot(anterior,"compra")-tot(anterior,"pagamento");
    return {deb,pagos,prev,saldo:prev+deb-pagos,pend:tot(atual.filter(r=>!r.source_key||r.projetado),"compra"),futuro:tot(futuro,"compra")-tot(futuro,"pagamento")};
  }
  function desenhar(){
    const pessoa=filtro.value, comp=mes.value, dados=registros.filter(r=>!pessoa||norm(r.pessoa)===norm(pessoa));
    const a=resumo(dados,comp), resumoEl=$("raResumo"); resumoEl.replaceChildren();
    for(const [label,valor] of [["Compras do mês",a.deb],["Recebido no mês",a.pagos],["Saldo anterior",a.prev],["Total a receber (até o mês)",a.saldo],["Compras deste mês a conferir",a.pend],["Parcelas futuras (líquido)",a.futuro]]){
      const card=el("article");card.className="card"+(label.startsWith("Total")?" highlight":"");
      card.append(el("span",label),el("strong",fmt(valor)));resumoEl.append(card);
    }
    const lista=$("raLista");lista.replaceChildren();
    const linhas=dados.filter(r=>r.competencia===comp);
    if(!linhas.length){lista.append(el("p","Nenhum lançamento nesta competência."));return;}
    const table=el("table"), head=el("thead"), hrow=el("tr");
    for(const h of ["Pessoa","Descrição","Data","Cartão/conta","Parcela","Valor","Situação","Ações"])hrow.append(el("th",h));
    head.append(hrow);table.append(head);const body=el("tbody");
    for(const r of linhas){
      const tr=el("tr"), valor=fmt(Number(r.valor_centavos))+(r.tipo==="pagamento"?" recebido":"");
      const situacao=r.source_key?"Vinculado":r.projetado?"Previsto":r.tipo==="pagamento"?"Recebido informado":"A conferir";
      for(const v of [r.pessoa,r.descricao,r.data,r.cartao||"—",r.total_parcelas>1?`${r.parcela}/${r.total_parcelas}`:"—",valor,situacao])tr.append(el("td",v));
      const ac=el("td"), editar=el("button","Editar / vincular"), cancelar=el("button","Cancelar");
      editar.type=cancelar.type="button";editar.className=cancelar.className="link-btn";
      editar.addEventListener("click",()=>abrirEdicao(r));
      cancelar.addEventListener("click",async()=>{
        if(!confirm("Cancelar somente este lançamento de reembolso? A compra da fatura não será alterada."))return;
        try{await buscarDados("/api/reembolsos/"+encodeURIComponent(r.id),{method:"DELETE"});limpar();await carregar();statusMsg("Lançamento cancelado.");}catch(e){statusMsg(e.message);}
      });
      ac.append(editar,cancelar);tr.append(ac);body.append(tr);
    }
    table.append(body);lista.append(table);
  }
  function abrirEdicao(r){
    editando=r.id;
    const campos={raTipo:r.tipo,raPessoa:r.pessoa,raData:r.data,raCompetencia:r.competencia,raDescricao:r.descricao,raCartao:r.cartao,raValor:(r.valor_centavos/100).toFixed(2),raBruto:r.total_compra_centavos==null?"":(r.total_compra_centavos/100).toFixed(2),raParcela:r.parcela,raParcelas:r.total_parcelas};
    for(const [id,val] of Object.entries(campos))$(id).value=val;
    $("raFuturas").checked=false;$("raFuturas").disabled=true;$("raFonteBusca").value="";
    atualizarFontes(r.source_key||"");$("raFormTitulo").textContent="Editar / vincular lançamento";
    $("raSalvar").textContent="Salvar alteração";$("raCancelar").hidden=false;
    statusMsg("Editando o registro existente; nenhuma compra será duplicada.");
    form.scrollIntoView({behavior:"smooth",block:"start"});
  }
  async function carregar(){
    const seq=++carregando;
    statusMsg("Carregando...");
    try{
      const d=await buscarDados("/api/reembolsos");if(seq!==carregando)return;
      registros=d.registros||[];
      const antes=filtro.value, pessoas=[...new Set(registros.map(r=>r.pessoa))].sort();
      filtro.replaceChildren(new Option("Todas",""),...pessoas.map(p=>new Option(p,p)));filtro.value=pessoas.includes(antes)?antes:pessoas.length===1?pessoas[0]:"";
      if(!editando&&!$("raPessoa").value&&filtro.value)$("raPessoa").value=filtro.value;
      atualizarFontes();desenhar();statusMsg("");
    }catch(e){if(seq!==carregando)return;registros=[];$("raResumo").replaceChildren();$("raLista").replaceChildren();statusMsg(e.message);}
  }
  form.addEventListener("submit",async e=>{
    e.preventDefault();if(salvando)return;
    const b={tipo:$("raTipo").value,pessoa:$("raPessoa").value,descricao:$("raDescricao").value,cartao:$("raCartao").value,data:$("raData").value,competencia:$("raCompetencia").value,valor_centavos:cents($("raValor").value),total_compra_centavos:$("raBruto").value?cents($("raBruto").value):null,parcela:Number($("raParcela").value),total_parcelas:Number($("raParcelas").value),gerar_futuras:$("raFuturas").checked&&!editando,source_key:$("raFonte").value||null};
    // Coincidências manuais e importadas devem ser reconciliadas, não duplicadas.
    const similares=registros.filter(r=>r.id!==editando&&r.tipo===b.tipo&&norm(r.pessoa)===norm(b.pessoa)&&r.competencia===b.competencia&&Number(r.valor_centavos)===b.valor_centavos&&(r.data===b.data||(!r.source_key&&norm(r.cartao)===norm(b.cartao))));
    if(similares.length&&!confirm("Existe um lançamento com o mesmo valor nesta competência. Verifique se é outra compra. Só confirme se forem lançamentos distintos."))return;
    salvando=true;$("raSalvar").disabled=true;
    try{
      await buscarDados("/api/reembolsos"+(editando?"/"+encodeURIComponent(editando):""),json(editando?"PUT":"POST",b));
      mes.value=b.competencia;limpar();await carregar();statusMsg("Salvo. Nenhuma alteração na fatura original.");
    }catch(err){statusMsg(err.message);}
    finally{salvando=false;$("raSalvar").disabled=false;}
  });
  $("raCancelar").addEventListener("click",()=>{limpar();statusMsg("");});
  $("raAtualizar").addEventListener("click",carregar);
  $("raFonteBusca").addEventListener("input",()=>atualizarFontes());
  $("raFonte").addEventListener("change",preencherFonte);
  $("raTipo").addEventListener("change",()=>{ $("raFonte").value="";$("raBruto").value="";atualizarFontes("");});
  mes.addEventListener("change",()=>{if(!editando)$("raCompetencia").value=mes.value;desenhar();});
  filtro.addEventListener("change",()=>{if(!editando&&filtro.value)$("raPessoa").value=filtro.value;desenhar();});
  limpar();
  const anterior=navegar;
  navegar=function(secao){anterior(secao);if(secao==="reembolsos"){limpar();carregar();}};
})();
