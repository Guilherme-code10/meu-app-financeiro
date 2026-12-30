-- Ledger auxiliar de valores a receber: não altera transações, faturas ou contas.
create table if not exists public.reembolsos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  tipo text not null check (tipo in ('compra','pagamento')),
  pessoa text not null check (length(pessoa) between 1 and 100),
  descricao text not null check (length(descricao) between 1 and 160),
  cartao text not null default '',
  data date not null,
  competencia text not null check (competencia ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  valor_centavos bigint not null check (valor_centavos between 1 and 1000000000),
  total_compra_centavos bigint check (total_compra_centavos is null or total_compra_centavos between valor_centavos and 1000000000),
  parcela smallint not null default 1,
  total_parcelas smallint not null default 1 check (total_parcelas between 1 and 60),
  serie_id uuid,
  source_key text,
  projetado boolean not null default false,
  cancelado boolean not null default false,
  fingerprint text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (parcela between 1 and total_parcelas)
);
alter table public.reembolsos enable row level security;
-- A aplicação só usa a API do servidor autenticado, que restringe user_id.
revoke all on public.reembolsos from public, anon, authenticated;
grant select, insert, update on public.reembolsos to service_role;
create unique index if not exists reembolsos_fingerprint_unique
  on public.reembolsos(user_id,fingerprint) where not cancelado;
create unique index if not exists reembolsos_source_unique
  on public.reembolsos(user_id,source_key) where source_key is not null and not cancelado;
create index if not exists reembolsos_user_mes
  on public.reembolsos(user_id,competencia) where not cancelado;
