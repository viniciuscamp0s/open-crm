# Banco e isolamento entre espaços

Postgres 17 puro, acessado por Kysely. Funciona em Docker, Supabase, Neon ou qualquer Postgres pelo `DATABASE_URL`.
Sem `DATABASE_URL`, o desenvolvimento roda PGlite (o mesmo Postgres em WASM) em `.data/pglite`.

## As duas proteções

1. **RLS (Row Level Security).** Toda tabela de negócio tem a política "só o espaço da transação". O código entra
   por `comEspaco()` (`server/db/contexto.ts`), que assume o papel `open_crm_app` e grava `app.workspace_id` só
   para aquela transação. O papel `open_crm_app` não é dono das tabelas, então o RLS vale até com conexão de
   superusuário.
2. **Chave estrangeira composta `(workspace_id, id)`.** Um negócio só aponta para contato, etapa ou responsável do
   mesmo espaço; o banco recusa o resto, mesmo no caminho de sistema.

E, por cima das duas, toda consulta filtra `workspace_id` no código. As três coisas são conferidas por
`tests/integracao/isolamento.test.ts`.

## Caminho de sistema

`sistema()` acessa o banco sem RLS. Só para o que vem antes de existir espaço escolhido ou é da instalação inteira:
login, lista de espaços do usuário, aceite de convite, primeiro acesso, marca e fila. Nada de dado de cliente.

## Tabela nova

Toda tabela com dado de um espaço precisa destas três coisas:

```sql
create table minha_tabela (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces (id) on delete cascade,
  contato_id uuid,
  -- ...suas colunas...
  unique (workspace_id, id),
  constraint minha_tabela_contato_fk foreign key (workspace_id, contato_id)
    references contatos (workspace_id, id) on delete set null (contato_id)
);
select open_crm_proteger('minha_tabela'); -- liga o RLS, cria a política e dá os grants
```

O teste "toda tabela com workspace_id tem RLS ligado" reprova a tabela que esquecer a última linha. Depois, espelhe
a tabela em `server/db/tipos.ts`.

## Tabelas da etapa 2 (WhatsApp, SDR, follow-up)

| Tabela | Uma linha por | Observação |
|---|---|---|
| `canais_whatsapp` | espaço | Instância da Evolution, estado e hash do segredo do webhook |
| `conversas` | contato | `jid` é o endereço de envio; `humano_desde`, `sdr_pausado` e `saiu_em` calam o que é automático |
| `mensagens` | mensagem | `id_externo` único por espaço: reentrega do webhook não duplica |
| `sdr_config` | espaço | Chave do provedor cifrada (`chave_cifrada`) |
| `sdr_base` | item da base | Pergunta frequente ou texto extraído de PDF |
| `sdr_gasto` | espaço e dia | Tokens somados por dia, no fuso da instalação |
| `follow_up_config` | espaço | Passos e nutrição em `jsonb` |
| `follow_ups` | conversa | Fase, passo e `geracao` (tarefa de geração velha não faz nada) |

A fila (`fila_tarefas`) continua de sistema; o papel do app só pode **inserir** nela, no próprio espaço, para a
tarefa nascer na mesma transação do dado que a criou.

## Tabelas da etapa 3 (automações, API, webhooks, link de entrada)

| Tabela | Uma linha por | Observação |
|---|---|---|
| `eventos` | evento de negócio | Só existe se alguma automação ou webhook quer o tipo; `cadeia` guarda a trava contra laço; `chave` evita repetir o "parado" |
| `automacoes` | automação | Nasce com `ativo = false`; `condicoes` e `acoes` em `jsonb`, validados por `lib/automacoes/regras.ts` |
| `automacao_execucoes` | automação e evento | Única por (automação, evento): no máximo uma execução; o motivo de barrar fica em `detalhe` |
| `chaves_api` | chave | Só prefixo e sha256 do segredo |
| `webhooks_saida` | webhook | Segredo de assinatura cifrado; desliga sozinho depois de 20 falhas seguidas |
| `webhook_entregas` | webhook e evento | O corpo fica guardado: a reentrega manda o mesmo |
| `links_entrada` | link | Token de 32 caracteres; etapa opcional com chave composta (funil, etapa) |

`contatos.etiquetas` (lista, até 30) e o autor `automacao` em `mensagens` também entram na 0007. Limpeza automática:
eventos com 30 dias (os de varredura, 400), entregas com 30, execuções com 90, tarefas da fila terminadas com 7.

## Tabelas do cadastro da Meta

| Tabela | Uma linha por | Observação |
|---|---|---|
| `meta_paginas` | página da Meta | `page_id` é único na instalação; token cifrado, destino, abertura e freio pertencem a um espaço |
| `meta_cadastros` | `leadgen_id` | Só ids, horas e estado; nunca guarda nome, telefone, e-mail nem resposta |
| `respostas_formulario` | resposta recebida | Dado pessoal preso ao contato por chave composta e apagado com ele |

## Busca e desempenho (migração 0009)

- **Índices trigrama** (`pg_trgm`) em nome, telefone, e-mail, título e texto da mensagem, para `like '%termo%'`. Se o
  servidor não permitir a extensão, a migração segue sem ela: a busca acha o mesmo, só que mais devagar.
- **Funções `open_crm_buscar_contatos` e `open_crm_buscar_negocios`.** Com RLS, o Postgres não usa índice em `like` (o
  operador não é `leakproof`). As duas são `security definer`, filtram o espaço da transação em cada consulta, devolvem
  só ids, têm `search_path` fixo e só o papel do app as executa. Sem espaço na transação, não devolvem nada.
- **Índices de cursor** do quadro, da caixa e das mensagens substituem os três antigos, que não cobriam o desempate.
- **Base já grande:** a 0009 cria os índices dentro da migração, e escrever nessas tabelas espera enquanto isso. Suba fora
  do horário de movimento.

## Migrações

- Arquivo `NNNN_descricao.sql`, SQL puro, com um comentário no topo dizendo o porquê.
- Oficiais em `db/migrations/` (0001 a 8999). De quem instala em `custom/migrations/` (9000 a 9999).
- Cada arquivo roda numa transação junto com o registro em `schema_migrations` (nome e hash).
- Migração aplicada não se edita: o executor (`server/db/migrar.ts`) recusa subir se o hash mudou. Correção vai num
  arquivo novo.
- **Teto de espera de trava.** Todo `ALTER TABLE` (inclusive `ADD COLUMN`, que pega um instante de trava exclusiva)
  em tabela com tráfego começa com `SET LOCAL lock_timeout = '3s';`. Sem o teto, a migração fica na fila atrás de uma
  transação longa e toda consulta que chega depois fica presa atrás dela: o sistema parece fora do ar. Se estourar, a
  migração falha limpa (nada é registrado em `schema_migrations`) e se roda de novo. O `SET LOCAL` vale só para a
  transação do arquivo.
- **Índice em tabela grande** sai com `CREATE INDEX CONCURRENTLY`, que não roda dentro de transação. Como o executor
  deste repositório roda cada arquivo numa transação, esse índice se cria à mão, fora da migração, e a migração
  seguinte só o confere. Se o índice falhar no meio, ele fica `INVALID`: apague-o antes de repetir.
- Em produção, o servidor migra sozinho ao subir, com trava (`pg_advisory_lock`) para várias instâncias. Para
  migrar à mão: `npm run db:migrar` (e `npm run db:conferir` só mostra o que falta).

## Tipos de dado

| Dado | Como fica |
|---|---|
| Dinheiro | `bigint` em centavos (`valor_centavos`) |
| Telefone | só dígitos com código do país (`5511988887777`), único por espaço em `contatos` |
| Data sem hora | `date`, lida como texto `AAAA-MM-DD` (nunca anda um dia por fuso) |
| Data com hora | `timestamptz` em UTC; a tela converte para `OPEN_CRM_FUSO` |
| Campos personalizados | `campos jsonb`, chave = `campos_def.chave` (nunca muda) |
