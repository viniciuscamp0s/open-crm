-- 0005: fila de tarefas agendadas no banco (server/fila/).
-- Reserva com FOR UPDATE SKIP LOCKED: duas instâncias nunca pegam a mesma tarefa.
-- Tabela de sistema: open_crm_app não tem grant; quem processa usa o caminho de sistema e, para mexer em
-- dado de um espaço, abre comEspaco() com o workspace_id da tarefa.

create table fila_tarefas (
  id bigint generated always as identity primary key,
  workspace_id uuid references workspaces (id) on delete cascade,
  tipo text not null check (tipo ~ '^[a-z][a-z0-9_.]{1,60}$'),
  dados jsonb not null default '{}',
  -- Evita enfileirar duas vezes a mesma coisa (ex.: o mesmo toque de follow-up).
  chave_unica text unique,
  status text not null default 'pendente' check (status in ('pendente', 'ok', 'erro', 'desistido')),
  executar_em timestamptz not null default now(),
  reservado_ate timestamptz,
  tentativas integer not null default 0,
  max_tentativas integer not null default 5 check (max_tentativas between 1 and 20),
  ultimo_erro text,
  criado_em timestamptz not null default now(),
  concluido_em timestamptz
);
create index fila_prontas_idx on fila_tarefas (executar_em) where status = 'pendente';
alter table fila_tarefas enable row level security;
