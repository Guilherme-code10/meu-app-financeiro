"use strict";
const express = require("express");
const {construirRegistros} = require("../lib/reembolsos");
function criarRouterReembolsos({supabaseAdmin}) {
  const router = express.Router();
  const tabela = () => supabaseAdmin.from("reembolsos");
  const campos = "id,tipo,pessoa,descricao,cartao,data,competencia,valor_centavos,total_compra_centavos,parcela,total_parcelas,serie_id,source_key,projetado,cancelado";
  function falha(res, erro) {
    if (erro?.code === "23505") return res.status(409).json({sucesso:false,erro:"Já existe um lançamento igual ou vinculado à mesma transação. Edite o existente em vez de duplicar."});
    console.error("Falha no controle de reembolsos:", erro?.code || "indisponível");
    return res.status(500).json({sucesso:false,erro:"Não foi possível acessar os valores a receber."});
  }
  function preparar(req,res,editar=false) {
    try { return construirRegistros({...req.body, ...(editar ? {gerar_futuras:false} : {})}); }
    catch(erro) { res.status(400).json({sucesso:false,erro:erro.message}); return null; }
  }
  router.get("/", async(req,res)=>{
    try {
      const registros=[];
      for(let inicio=0;;inicio+=500) {
        const {data,error}=await tabela().select(campos).eq("user_id",req.usuario.id).eq("cancelado",false).order("competencia").order("id").range(inicio,inicio+499);
        if(error) throw error;
        registros.push(...(data||[]));
        if((data||[]).length<500) break;
      }
      res.json({sucesso:true,registros});
    }catch(erro){falha(res,erro);}
  });
  router.post("/",async(req,res)=>{
    const registros=preparar(req,res); if(!registros) return;
    try{
      const {data,error}=await tabela().insert(registros.map(r=>({...r,user_id:req.usuario.id}))).select(campos);
      if(error) throw error;
      res.status(201).json({sucesso:true,registros:data});
    }catch(erro){falha(res,erro);}
  });
  router.put("/:id",async(req,res)=>{
    const registros=preparar(req,res,true); if(!registros) return;
    const {serie_id,projetado,cancelado,...registro}=registros[0];
    try{
      const {data,error}=await tabela().update({...registro,projetado:false,updated_at:new Date().toISOString()})
        .eq("id",req.params.id).eq("user_id",req.usuario.id).eq("cancelado",false).select(campos).maybeSingle();
      if(error) throw error;
      if(!data) return res.status(404).json({sucesso:false,erro:"Registro não encontrado."});
      res.json({sucesso:true,registro:data});
    }catch(erro){falha(res,erro);}
  });
  router.delete("/:id",async(req,res)=>{
    try{
      const {data,error}=await tabela().update({cancelado:true,updated_at:new Date().toISOString()}).eq("id",req.params.id)
        .eq("user_id",req.usuario.id).eq("cancelado",false).select("id").maybeSingle();
      if(error) throw error;
      if(!data) return res.status(404).json({sucesso:false,erro:"Registro não encontrado."});
      res.json({sucesso:true});
    }catch(erro){falha(res,erro);}
  });
  return router;
}
module.exports = {criarRouterReembolsos};
