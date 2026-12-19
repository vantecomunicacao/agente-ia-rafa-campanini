-- Tabelas do agente de IA da Engedomus (Rafa Campanini)
-- Banco: Supabase da Campa Inc (credencial n8n "@campa-inc Postgres account")
-- Idempotente: pode rodar mais de uma vez.

create table if not exists public.engedomus_leads (
  id                   bigserial primary key,
  whatsapp             text not null unique,
  nome                 text,
  tipo_contato         text,          -- cliente | fornecedor | curriculo | reclamacao | duvida | outro
  ramo                 text,          -- engenharia | investimento
  qualificacao         jsonb not null default '{}'::jsonb,
  resumo               text,
  status               text not null default 'em_atendimento', -- em_atendimento | encaminhado | entregue | encerrado
  bot_ativo            boolean not null default true,
  followups_enviados   integer not null default 0,
  criado_em            timestamptz not null default now(),
  ultima_msg_em        timestamptz not null default now(),
  ultima_msg_agente_em timestamptz,
  entregue_em          timestamptz
);

create table if not exists public.engedomus_mensagens (
  id        bigserial primary key,
  whatsapp  text not null,
  autor     text not null,               -- contato | agente | followup
  tipo      text not null default 'texto', -- texto | audio | imagem | outro
  texto     text,
  criado_em timestamptz not null default now()
);

create index if not exists engedomus_mensagens_whatsapp_idx on public.engedomus_mensagens (whatsapp, criado_em);
create index if not exists engedomus_leads_followup_idx on public.engedomus_leads (status, bot_ativo, ultima_msg_em);

-- Sem políticas: a API pública (anon) não lê nada; o n8n usa a conexão Postgres direta.
alter table public.engedomus_leads enable row level security;
alter table public.engedomus_mensagens enable row level security;

select 'ok' as resultado,
       (select count(*) from public.engedomus_leads) as leads,
       (select count(*) from public.engedomus_mensagens) as mensagens;
