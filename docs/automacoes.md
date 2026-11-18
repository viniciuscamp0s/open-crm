# Automações por evento

"Quando **isto** acontecer, se **estas condições** valerem, faça **estas ações**." Tela: Configurações > Automações
(só dono e admin). Toda automação nasce **desligada**.

## Peças

| Peça | Arquivo |
|---|---|
| Eventos (lista fechada, nomes estáveis) | `lib/automacoes/eventos.ts` |
| Condições, ações, formato e trava contra laço (regra pura) | `lib/automacoes/regras.ts` |
| Etiquetas do contato | `lib/automacoes/etiquetas.ts` |
| Emissão do evento (na transação de quem mudou o dado) | `server/eventos/emitir.ts` |
| Cadeia de automações em curso | `server/eventos/cadeia.ts` |
| Distribuição (uma tarefa por automação, uma entrega por webhook) | `server/eventos/distribuir.ts` |
| Execução e ações | `server/automacoes/executar.ts`, `server/automacoes/acoes.ts` |
| WhatsApp pedido por automação | `server/automacoes/whatsapp.ts` |
| Negócio parado e limpeza (de hora em hora) | `server/automacoes/varredura.ts` |
| Cadastro (tela) | `server/automacoes/config.ts`, `app/(app)/config/automacoes/page.tsx` |
| Testes | `tests/unidade/automacoes-integracoes.test.ts`, `tests/integracao/automacoes.test.ts` |

## Caminho de um evento

1. Alguma coisa muda (tela, API, link de entrada, WhatsApp, outra automação). Quem muda chama `registrarEvento`
   (`server/crm/linha-do-tempo.ts`); o tipo da linha do tempo que tem evento público (tabela em
   `lib/automacoes/eventos.ts`) chama `emitirEvento` **na mesma transação**. Se a transação desfaz, o evento some.
2. `emitirEvento` só grava se alguma automação ligada ou webhook ativo quer aquele tipo (uma consulta pequena).
   Grava em `eventos` com a **cadeia** (ids das automações que levaram até aqui) e põe `evento.distribuir` na fila.
3. A distribuição cria uma tarefa `automacao.executar` por automação ligada com aquele gatilho (chave única
   automação + evento) e uma entrega por webhook inscrito (`docs/api.md`).
4. A execução lê o **retrato** do evento (`server/eventos/contexto.ts`: contato e negócio como estão, e os fatos),
   confere as condições, passa pela trava, grava a linha em `automacao_execucoes` **antes** de agir e roda as ações
   em ordem, dentro da cadeia. Uma ação que falha não impede as seguintes; o resultado (ok, em parte, falhou,
   barrada) e o detalhe de cada ação aparecem na tela.

## Eventos

| Evento | Quando |
|---|---|
| `contato.criado` | Contato novo pela tela, API, link de entrada ou primeira mensagem de WhatsApp. Importação de planilha não dispara |
| `contato.etiquetado` | Etiqueta nova no contato (tela, API ou automação); uma vez por etiqueta |
| `negocio.criado` | Negócio novo |
| `negocio.etapa_mudou` | Negócio mudou de etapa. A condição "etapa" confere a etapa de destino desse evento |
| `negocio.ganho`, `negocio.perdido` | Negócio fechado |
| `negocio.parado` | Negócio aberto na mesma etapa há N dias (N da automação). Uma vez por etapa em que parou |
| `mensagem.recebida` | Mensagem do contato pelo WhatsApp (o texto vira o fato "texto") |
| `lead.recebido` | Lead pelo link de entrada |
| `tarefa.criada` | Só webhook (não é gatilho de automação) |

Evento só de contato (mensagem, etiqueta) usa o negócio aberto mais recente do contato como negócio do retrato: assim
"mensagem recebida + etapa é Proposta" funciona, e "mover etapa" age nesse negócio.

## Condições e ações

Condições (todas precisam valer; dado que o evento não tem nunca passa): funil, etapa, origem do contato, etiqueta,
valor do negócio em R$, texto da mensagem, responsável. Texto compara sem acento e sem caixa.

| Ação | O que faz | Observação |
|---|---|---|
| `mover_etapa` | Move o negócio | Passa pelos campos obrigatórios da etapa, como na tela |
| `criar_tarefa` | Tarefa ligada ao contato e ao negócio, vence às 18h do dia (hoje + prazo) | Responsável: o do negócio, ninguém ou um membro |
| `atribuir` | Troca o responsável do negócio | Só membro do espaço |
| `etiquetar` | Põe etiqueta no contato | Dispara `contato.etiquetado` (dentro da cadeia) |
| `enviar_whatsapp` | Mensagem pronta com `{nome}` | **Só de seg a sex 08h às 18h e sáb 09h às 12h, nunca domingo** (`lib/follow-up/janela.ts`); fora disso espera o próximo horário. Nunca para quem pediu para sair. No máximo uma vez |
| `chamar_webhook` | Entrega o evento a um webhook cadastrado, mesmo que ele não esteja inscrito no evento | Mesma assinatura e reentrega |

A automação age como "automação" (sem pessoa: `userId` nulo, poder de membro da equipe), pelas mesmas funções da
tela. Referência a etapa, pessoa ou webhook é conferida ao salvar (`automacao_invalida`).

## Trava contra laço

Três barreiras (`decidirTrava` em `lib/automacoes/regras.ts`), cada uma pega um tipo de laço:

1. **A automação já está na cadeia do evento.** A move para a etapa X, B (gatilho "etapa mudou") devolve para Y, A
   dispararia de novo: barrada. A cadeia viaja com o evento por `AsyncLocalStorage` (`server/eventos/cadeia.ts`),
   então nenhuma função do CRM precisa passar parâmetro.
2. **Cadeia longa:** a partir de 3 automações seguidas, para.
3. **Laço lento** (que passa pelo tempo, como "parado" + alguém que devolve): a mesma automação no mesmo negócio ou
   contato no máximo 5 vezes por hora.

Barrada vira linha `bloqueada` com o motivo, e `laco_bloqueado` no log (`docs/erros.md`).

## Regras para quem estende

- Evento novo: entra em `EVENTOS` e `ROTULO_DO_EVENTO` (`lib/automacoes/eventos.ts`), é emitido na transação que muda o
  dado, e ganha linha na tabela acima e em `docs/api.md`. Nome publicado não muda (integrações dependem dele).
- Ação nova: entra no `esquemaAcao` e em `executarAcao`; tem de ser segura para não repetir (a execução grava antes de
  agir e não refaz) e, se mandar algo para fora, respeitar a janela e a saída do contato.
- Nada de IA nas automações: ação é determinística e de custo zero.
