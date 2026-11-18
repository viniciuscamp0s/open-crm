# Arquitetura

As decisões e o porquê de cada uma estão em `docs/desenho-v1.md`. Aqui fica o mapa para achar onde mexer.

## Pastas

| Pasta | O que mora ali |
|---|---|
| `app/` | Telas e rotas do Next.js 16 (App Router). `app/(app)/` são as telas internas; `app/(entrada)/` login e primeiro acesso; `app/api/` rotas de máquina |
| `app/_componentes/` | Componentes de tela reaproveitados (formulário, linha do tempo, campos personalizados) |
| `lib/` | Regra pura: telefone, dinheiro, CSV, campos, kanban, agenda, painel, papéis, erros; `lib/whatsapp/` (leitura do evento), `lib/sdr/` (montagem, conferência, gasto), `lib/follow-up/` (janela, cadência, textos) |
| `server/` | Tudo que faz I/O. `server/crm/` (dados de negócio), `server/auth/` (login, convites), `server/db/` (conexão, migração, isolamento), `server/fila/` (tarefas agendadas), `server/whatsapp/` (Evolution, entrada, envio, caixa), `server/sdr/` (motor e provedores de IA), `server/follow-up/` (motor e configuração) |
| `db/migrations/` | SQL oficial, em ordem |
| `custom/` | O que é de quem instala (migrações 9000+ e o que mais quiser) |
| `tests/unidade/` | Testes da regra pura e da documentação |
| `tests/integracao/` | Testes com Postgres de verdade em memória (PGlite) |

## Caminho de uma requisição

1. `proxy.ts` carimba o `X-Request-Id` e manda para `/entrar` quem não tem cookie de sessão.
2. A página chama `sessaoAtual()` (`server/auth/sessao.ts`): confere a sessão e o espaço ativo (só vale se a pessoa
   for membro dele) e monta o `Ctx` (`workspaceId`, `userId`, `papel`, `requestId`).
3. A página ou a ação de servidor chama uma função de `server/crm/`, que passa por `rodar()` (`server/crm/base.ts`):
   confere o papel (`lib/papeis.ts`), valida a entrada com Zod e abre `comEspaco()`.
4. `comEspaco()` abre a transação com o papel `open_crm_app` e o espaço gravado: o RLS do Postgres filtra tudo.
5. O retorno é um `Resultado`. Se for falha, a transação é desfeita e a tela mostra a mensagem do código
   (`lib/erros.ts`). Erro inesperado vira `falha_interna` na tela e pilha completa no log.

## Caminho de uma mensagem de WhatsApp

1. A Evolution chama o webhook; a rota confere o segredo e lê o evento (`lib/whatsapp/evento.ts`).
2. `server/whatsapp/entrada.ts` grava numa transação e enfileira `sdr.responder`.
3. O relógio da fila roda `server/sdr/motor.ts`, que chama a IA, confere e envia por `server/whatsapp/envio.ts`.
4. A resposta enviada recomeça o follow-up; `followup.toque` (`server/follow-up/motor.ts`) envia os passos no horário.

Os tipos de tarefa da fila são registrados num lugar só: `server/tarefas-agendadas.ts`.

## Como acrescentar uma função

1. Regra pura em `lib/<area>.ts` com teste em `tests/unidade/`.
2. Função em `server/crm/<area>.ts` usando `rodar(ctx, acao, escopo, fn)` e um esquema Zod.
3. Teste de integração em `tests/integracao/`.
4. Tela em `app/(app)/<tela>/page.tsx`; ação em `actions.ts` chamando a função de `server/`.
5. Tabela nova: veja `docs/banco.md`. Código de erro novo: `lib/erros.ts` e `docs/erros.md`.
