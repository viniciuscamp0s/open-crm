# Arquitetura

As decisões e o porquê de cada uma estão em `docs/desenho-v1.md`. Aqui fica o mapa para achar onde mexer.

## Pastas

| Pasta | O que mora ali |
|---|---|
| `app/` | Telas e rotas do Next.js 16 (App Router). `app/(app)/` são as telas internas; `app/(entrada)/` login e primeiro acesso; `app/api/` rotas de máquina |
| `app/_componentes/` | Componentes de tela reaproveitados (formulário, linha do tempo, campos personalizados) |
| `lib/` | Regra pura: telefone, dinheiro, CSV, campos, kanban, agenda, painel, papéis, erros; `lib/meta/` (assinatura, leitura e abertura do cadastro), `lib/whatsapp/` (leitura do evento), `lib/sdr/` (montagem, conferência, gasto), `lib/follow-up/` (janela, cadência, textos), `lib/quadro/` (filtros, contas da coluna na tela, desenho do funil), `lib/automacoes/` (eventos, condições, trava contra laço, etiquetas), `lib/webhooks/` (anti-SSRF), `lib/api/` (formato da chave), `lib/entrada.ts` (lead do link) |
| `server/` | Tudo que faz I/O. `server/meta/` (Graph, páginas e processamento de cadastros), `server/crm/` (dados de negócio), `server/auth/` (login, convites), `server/db/` (conexão, migração, isolamento), `server/fila/` (tarefas agendadas), `server/whatsapp/` (Evolution, entrada, envio, caixa), `server/sdr/` (motor e provedores de IA), `server/follow-up/` (motor e configuração), `server/eventos/` (emissão, retrato e distribuição de eventos), `server/automacoes/` (execução, ações, varredura), `server/webhooks/` (entrega assinada, anti-SSRF), `server/api/` (API v1), `server/entrada/` (link de entrada), `server/http/` (corpo com teto, limite por minuto) |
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

## Kanban, busca e atualização da tela

- **Uma busca só** (`server/crm/busca.ts`), usada pelo Kanban, pela caixa de entrada e pelos seletores. **Um filtro só**
  (`server/crm/filtro-do-quadro.ts`), usado pelos cartões, pelos totais e pela saúde do funil: os números sempre batem.
- **O quadro pagina por coluna** (`server/crm/quadro.ts`), com cursor pela posição, que não pula nem repete quando alguém
  move um cartão no meio. Por isso quem chega sem lugar pedido entra no topo (`server/crm/posicao.ts`): no fim, ficaria
  atrás do "Carregar mais".
- **A tela pergunta "mudou algo?"** (`server/versao.ts`) a cada 8 s e só recarrega se a resposta mudou. Aba escondida não
  pergunta. No meio de um arrasto ou com um diálogo aberto, a atualização espera.
- **Filtro mora no endereço e muda só por `router.replace`** (`app/_componentes/useBuscaNaUrl.ts`). Trocar o `?` com
  `history.replaceState` e chamar `router.refresh()` faz o Next recarregar a página inteira de vez em quando. O que o
  servidor não lê (a conversa aberta ao lado) fica depois do `#`.

## Caminho de uma mensagem de WhatsApp

1. A Evolution chama o webhook; a rota confere o segredo e lê o evento (`lib/whatsapp/evento.ts`).
2. `server/whatsapp/entrada.ts` grava numa transação e enfileira `sdr.responder`.
3. O relógio da fila roda `server/sdr/motor.ts`, que chama a IA, confere e envia por `server/whatsapp/envio.ts`.
4. A resposta enviada recomeça o follow-up; `followup.toque` (`server/follow-up/motor.ts`) envia os passos no horário.

## Caminho de um evento (automações e webhooks)

1. A mudança chama `registrarEvento` (linha do tempo), que emite o evento público na mesma transação
   (`server/eventos/emitir.ts`), só se alguma automação ou webhook quer o tipo.
2. `evento.distribuir` cria uma tarefa por automação e uma entrega por webhook (`server/eventos/distribuir.ts`).
3. `automacao.executar` confere condições e a trava contra laço e roda as ações; `webhook.entregar` manda o corpo
   assinado e tenta de novo se falhar. Detalhes em `docs/automacoes.md` e `docs/api.md`.

## Caminho de um cadastro da Meta

1. `app/api/meta/webhook/route.ts` confere a assinatura do corpo cru e deduplica o `leadgen_id`.
2. `meta.cadastro` lê a Graph fora da transação e grava contato, negócio e respostas pelo mesmo caminho do link de entrada.
3. O motor confere as travas, marca a tentativa, prepara a abertura e envia pela Evolution; a abertura inicia o follow-up.

Os tipos de tarefa da fila são registrados num lugar só: `server/tarefas-agendadas.ts`. A varredura de hora em hora
(negócio parado e limpeza) é agendada por `agendarRecorrentes`, chamada pelo relógio e pelo cron externo.

## Como acrescentar uma função

1. Regra pura em `lib/<area>.ts` com teste em `tests/unidade/`.
2. Função em `server/crm/<area>.ts` usando `rodar(ctx, acao, escopo, fn)` e um esquema Zod.
3. Teste de integração em `tests/integracao/`.
4. Tela em `app/(app)/<tela>/page.tsx`; ação em `actions.ts` chamando a função de `server/`.
5. Tabela nova: veja `docs/banco.md`. Código de erro novo: `lib/erros.ts` e `docs/erros.md`.
