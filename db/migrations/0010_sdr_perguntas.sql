-- 0010: perguntas que o SDR faz antes de encaminhar um contato qualificado (docs/sdr.md).
-- Vazio = só a pergunta do prazo, como antes.

set local lock_timeout = '3s';

alter table sdr_config add column perguntas text[] not null default '{}'
  check (cardinality(perguntas) <= 8);
