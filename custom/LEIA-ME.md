# custom/

Pasta de quem instala. Atualizações do OPEN-CRM nunca escrevem aqui.

## Migrações próprias

Arquivos em `custom/migrations/` com número de 9000 a 9999, no formato `9000_descricao.sql`. Rodam junto com as
oficiais, em ordem. Número fora da faixa impede o servidor de subir, com o nome do arquivo na mensagem.

Toda tabela com dado de um espaço de trabalho precisa de três coisas: a coluna `workspace_id`, a chave composta nas
ligações e a chamada a `open_crm_proteger`. Sem a última, a tabela fica visível para todos os espaços. Modelo:

```sql
-- 9000_visitas.sql: visitas técnicas ligadas a um contato.
create table visitas (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces (id) on delete cascade,
  contato_id uuid not null,
  agendada_para timestamptz not null,
  observacao text,
  unique (workspace_id, id),
  constraint visitas_contato_fk foreign key (workspace_id, contato_id)
    references contatos (workspace_id, id) on delete cascade
);
select open_crm_proteger('visitas');
```

Detalhes em `docs/banco.md`.
