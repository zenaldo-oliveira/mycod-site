-- Missão 003 · Tabela base de leads (Supabase DEV, ldqtbgzrikbnsdmxcjtm)
-- Status: EXECUTADO MANUALMENTE NO DEV pelo fundador em 2026-11-28. Não reexecutar.
--
-- Versão sincronizada com os ajustes de segurança da execução:
--   - Transação explícita (BEGIN/COMMIT).
--   - Schema public explícito.
--   - Permissões anteriores removidas de PUBLIC, anon, authenticated e service_role,
--     na tabela e na sequência.
--   - Concessão mínima ao service_role: SELECT, INSERT, UPDATE na tabela e USAGE na sequência.
--     DELETE não é concedido.
--   - RLS ativo, sem políticas: anon e authenticated não acessam a tabela.
--
-- Não aplicar em produção sem autorização expressa do fundador.

begin;

create table if not exists public.leads (
  id bigint generated always as identity primary key,
  nome text not null,
  whatsapp text not null,
  interesse text not null default '',
  criado_em timestamptz not null default now()
);

alter table public.leads enable row level security;

revoke all on table public.leads from public, anon, authenticated, service_role;
revoke all on sequence public.leads_id_seq from public, anon, authenticated, service_role;

grant select, insert, update on table public.leads to service_role;
-- O INSERT com id gerado por identidade exige uso da sequência.
grant usage on sequence public.leads_id_seq to service_role;

commit;
