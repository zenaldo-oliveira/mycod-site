-- Missão 003 · Captação de leads (Supabase DEV, ldqtbgzrikbnsdmxcjtm)
-- Status: EXECUTADO MANUALMENTE NO DEV pelo fundador em 2026-11-28. Não reexecutar.
--
-- Pré-requisito: 01_leads_tabela_base.sql executado.
--
-- Sincronizado com a execução: transação explícita, schema public explícito e RLS
-- reforçado (habilitado, sem políticas). Confirmar se o SQL executado tinha ajustes
-- adicionais de RLS (ver nota no relatório da validação).
--
-- Índice único de WhatsApp: NÃO criado. Só após limpeza das duplicidades.

begin;

-- 1. Colunas para preservar todos os campos enviados pelo formulário e pelo MyCod AI.
alter table public.leads add column if not exists email text;
alter table public.leads add column if not exists empresa text;
alter table public.leads add column if not exists segmento text;
alter table public.leads add column if not exists necessidade text;
alter table public.leads add column if not exists origem text;
alter table public.leads add column if not exists projeto_tipo text;
alter table public.leads add column if not exists urgencia text;
alter table public.leads add column if not exists orcamento text;
alter table public.leads add column if not exists intencao text;
alter table public.leads add column if not exists score integer;
alter table public.leads add column if not exists status_qualificacao text;
alter table public.leads add column if not exists dados_extras jsonb;

-- 2. Controle de envio e de notificação (recuperação de falhas).
alter table public.leads add column if not exists ultimo_envio_em timestamptz;
alter table public.leads add column if not exists notificacao_status text not null default 'pendente'
  check (notificacao_status in ('pendente', 'enviado', 'falhou', 'ignorado'));
alter table public.leads add column if not exists notificacao_tentativas integer not null default 0;
alter table public.leads add column if not exists notificacao_erro text;
alter table public.leads add column if not exists notificado_em timestamptz;

-- 3. Índice para deduplicação por WhatsApp (não único).
create index if not exists leads_whatsapp_idx on public.leads (whatsapp);

-- 4. Índice para o reenvio de avisos pendentes.
create index if not exists leads_notificacao_pendente_idx
  on public.leads (notificacao_status, criado_em)
  where notificacao_status in ('pendente', 'falhou');

-- 5. RLS: habilitado, sem políticas. Leitura e escrita somente pelo backend (service_role).
alter table public.leads enable row level security;

commit;
