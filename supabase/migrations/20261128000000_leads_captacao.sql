-- Missão 003 · Captação de leads (branch mission/003-captacao-leads)
--
-- NÃO APLICAR AUTOMATICAMENTE. Aplicar só após aprovação do fundador, com backup.
-- Pré-requisitos antes de habilitar RLS:
--   1. SUPABASE_SERVICE_ROLE_KEY definida no servidor (a rota grava com ela).
--   2. Verificar duplicidades de whatsapp (consulta abaixo) antes de criar índices únicos.
--
-- Verificação prévia (somente leitura):
--   select whatsapp, count(*) from leads group by whatsapp having count(*) > 1;

-- 1. Colunas para preservar todos os campos enviados pelo formulário e pelo MyCod AI.
alter table leads add column if not exists email text;
alter table leads add column if not exists empresa text;
alter table leads add column if not exists segmento text;
alter table leads add column if not exists necessidade text;
alter table leads add column if not exists origem text;
alter table leads add column if not exists projeto_tipo text;
alter table leads add column if not exists urgencia text;
alter table leads add column if not exists orcamento text;
alter table leads add column if not exists intencao text;
alter table leads add column if not exists score integer;
alter table leads add column if not exists status_qualificacao text;
alter table leads add column if not exists dados_extras jsonb;

-- 2. Controle de criação, último envio e de notificação (recuperação de falhas).
alter table leads add column if not exists criado_em timestamptz not null default now();
alter table leads add column if not exists ultimo_envio_em timestamptz;
alter table leads add column if not exists notificacao_status text not null default 'pendente'
  check (notificacao_status in ('pendente', 'enviado', 'falhou', 'ignorado'));
alter table leads add column if not exists notificacao_tentativas integer not null default 0;
alter table leads add column if not exists notificacao_erro text;
alter table leads add column if not exists notificado_em timestamptz;

-- 3. Índice para deduplicação por WhatsApp (não único até a limpeza de duplicidades).
create index if not exists leads_whatsapp_idx on leads (whatsapp);

-- 4. Índice para o reenvio de avisos pendentes.
create index if not exists leads_notificacao_pendente_idx
  on leads (notificacao_status, criado_em)
  where notificacao_status in ('pendente', 'falhou');

-- 5. RLS (executar só depois dos pré-requisitos e de testar o insert com a chave de serviço).
-- alter table leads enable row level security;
-- Nenhuma política para o papel anon: leitura e escrita somente pelo servidor.
