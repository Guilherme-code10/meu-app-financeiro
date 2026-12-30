const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const {randomUUID}=require("node:crypto");
const {criarRouterReembolsos}=require("../routes/reembolsos");
const base={tipo:"compra",pessoa:"Teste",descricao:"Item teste",cartao:"Cartão A",data:"2026-12-30",competencia:"2027-01",valor_centavos:1000,total_compra_centavos:2000,parcela:1,total_parcelas:2};
function bancoFalso(){
  const rows=[];
  const used=r=>rows.find(x=>!x.cancelado&&!r.cancelado&&x.user_id===r.user_id&&x.id!==r.id&&(x.fingerprint===r.fingerprint||(r.source_key&&r.source_key===x.source_key)));
  return {rows,from(nome){
    assert.equal(nome,"reembolsos");
    let modo="read",filter=[],add=null,patch=null,limit=null,single=false;
    const q={
      select(){return q},eq(k,v){filter.push([k,v]);return q},order(){return q},
      range(a,b){limit=[a,b];return q},insert(values){modo="insert";add=values;return q},
      update(v){modo="update";patch=v;return q},maybeSingle(){single=true;return q},
      then(resolve,reject){
        try {
          let result=rows.filter(r=>filter.every(([k,v])=>r[k]===v));
          if(modo==="insert"){
            const next=add.map(r=>({id:randomUUID(),...r}));
            if(next.some(used))return resolve({error:{code:"23505"}});
            rows.push(...next);result=next;
          }
          if(modo==="update"){
            if(result.some(r=>used({...r,...patch})))return resolve({error:{code:"23505"}});
            result.forEach(r=>Object.assign(r,patch));
          }
          if(limit)result=result.slice(limit[0],limit[1]+1);
          resolve({data:single?(result[0]||null):result,error:null});
        }catch(e){reject(e);}
      }
    };return q;
  }};
}
test("API: cria parcelas, separa usuários, impede duplicação, vincula e baixa reembolso sem mexer em faturas",async t=>{
  const banco=bancoFalso(),app=express();app.use(express.json());
  app.use("/api/reembolsos",(req,res,next)=>{const user=req.get("x-test-user");if(!user)return res.sendStatus(401);req.usuario={id:user};next();},criarRouterReembolsos({supabaseAdmin:banco}));
  const server=app.listen(0,"127.0.0.1"); await new Promise(r=>server.once("listening",r));t.after(()=>server.close());
  const api="http://127.0.0.1:"+server.address().port+"/api/reembolsos";
  async function call(method,payload,user="a",suffix=""){
    const r=await fetch(api+suffix,{method,headers:{"x-test-user":user,"Content-Type":"application/json"},...(payload?{body:JSON.stringify(payload)}:{})});
    return [r.status,r.status===401?null:await r.json()];
  }
  assert.equal((await call("GET",null,""))[0],401);
  let [st,dados]=await call("POST",{...base,gerar_futuras:true});assert.equal(st,201);assert.equal(dados.registros.length,2);
  const id=dados.registros[0].id;
  assert.equal((await call("POST",{...base,gerar_futuras:true}))[0],409);
  assert.equal((await call("GET",null,"b"))[1].registros.length,0);
  assert.equal((await call("PUT",{...base,source_key:"tx:card:id"},"b","/"+id))[0],404);
  assert.equal((await call("PUT",{...base,source_key:"tx:card:id"},"a","/"+id))[0],200);
  assert.equal((await call("POST",{...base,descricao:"Outro",source_key:"tx:card:id"}))[0],409);
  assert.equal((await call("POST",{...base,tipo:"pagamento",descricao:"Pix",valor_centavos:400,total_compra_centavos:null}))[0],201);
  assert.equal((await call("GET"))[1].registros.length,3);
  assert.equal((await call("DELETE",null,"b","/"+id))[0],404);
  assert.equal((await call("DELETE",null,"a","/"+id))[0],200);
  assert.equal((await call("GET"))[1].registros.length,2);
});
