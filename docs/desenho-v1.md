# Desenho da v1

Registro curto das decisões de arquitetura da primeira versão. Quando uma decisão mudar, este arquivo muda no
mesmo commit.

## Glossário

| Termo na tela | Tabela | O que é |
|---|---|---|
| Espaço de trabalho | `workspaces` | Um negócio que usa o CRM. Uma instalação tem vários; os dados de um nunca aparecem no outro |
| Membro | `membros` | Pessoa com acesso a um espaço, com papel `dono`, `admin` ou `membro` |
| Contato | `contatos` | Pessoa (lead, cliente) |
| Empresa | `empresas` | Empresa-cliente (B2B) à qual contatos e negócios se ligam |
| Funil, etapa | `funis`, `etapas` | Caminho de venda e seus passos |
| Negócio | `negocios` | Oportunidade com valor, responsável e etapa |
| Tarefa | `tarefas` | Algo a fazer com prazo e responsável |
| Linha do tempo | `linha_do_tempo` | Eventos de um contato, empresa ou negócio |
| Canal de WhatsApp | `canais_whatsapp` | O número conectado de um espaço (instância da Evolution) |
| Conversa, mensagem | `conversas`, `mensagens` | A caixa de entrada: uma conversa por contato |
| Agente SDR | `sdr_config`, `sdr_base`, `sdr_gasto` | IA que responde no WhatsApp, a base de conhecimento e o gasto do dia |
| Follow-up | `follow_up_config`, `follow_ups` | Mensagens prontas por tempo e a posição de cada conversa nelas |
| Automação | `automacoes`, `automacao_execucoes` | "Quando isto, se aquilo, faça aquilo", e o histórico de cada vez que rodou |
| Evento | `eventos` | O que aconteceu no CRM e dispara automação e webhook |
| Chave da API | `chaves_api` | Acesso de outro sistema a um espaço |
| Webhook de saída | `webhooks_saida`, `webhook_entregas` | Endereço avisado quando algo acontece, e cada aviso |
| Link de entrada | `links_entrada` | Endereço que recebe lead de formulário, n8n ou Zapier |

## Camadas

- `lib/`: regra pura. Sem banco, sem rede, sem `Date.now()` solto (o relógio entra por parâmetro). Pode ser usada no
  navegador e no servidor.
- `server/`: tudo que faz I/O (banco, auth, log, fila). Todo arquivo começa com `import "server-only"`.
- `app/`: telas e rotas do Next. Ações de servidor ficam em `actions.ts` ao lado da página e só chamam `server/`.
- Função de servidor que pode falhar por motivo esperado devolve `Resultado<T>`
  (`{ ok: true, data } | { ok: false, error: { code, message } }`), definido em `lib/resultado.ts`. Os códigos são uma
  lista fechada em `lib/erros.ts` e cada um tem linha em `docs/erros.md` (um teste confere).

## Banco e isolamento entre espaços

- Postgres 17 puro, acessado por Kysely. Em desenvolvimento e nos testes, sem `DATABASE_URL`, roda PGlite (o mesmo
  Postgres em WASM) com as mesmas migrações.
- Toda tabela de negócio tem `workspace_id`, e toda ligação entre tabelas usa chave estrangeira composta
  `(workspace_id, id)`: o banco recusa ligar um negócio a um contato de outro espaço.
- RLS em toda tabela de negócio. O código de tela roda dentro de `comEspaco()` (`server/db/contexto.ts`), que abre uma
  transação, troca o papel para `open_crm_app` (sem privilégio de dono das tabelas, então o RLS vale) e grava o espaço
  em `app.workspace_id`. Além disso, toda consulta filtra `workspace_id` no código. As duas proteções são conferidas
  pelo teste de isolamento (`tests/integracao/isolamento.test.ts`), que é portão do CI.
- Tabelas de sistema (login, espaços, convites em aceite, fila, instalação) são lidas por `sistema()`, o caminho sem
  troca de papel, usado só onde ainda não existe espaço escolhido.
- Migrações em SQL puro, `NNNN_nome.sql`, aplicadas em ordem e registradas com hash (`schema_migrations`). Migração
  aplicada não se edita: correção vai numa nova. As oficiais (`db/migrations/`) usam 0001 a 8999; as de quem instala
  (`custom/migrations/`) usam 9000 a 9999. O executor recusa número fora da faixa com mensagem que diz o arquivo.

## Login, papéis e primeiro acesso

- better-auth com e-mail e senha (mínimo 8 caracteres), cadastro público desligado e limite de tentativas no banco.
- Primeiro acesso: enquanto não existe nenhum usuário, o servidor imprime no log uma chave derivada de
  `BETTER_AUTH_SECRET`. A tela `/primeiro-acesso` pede essa chave, cria o dono, o primeiro espaço e o funil padrão, e a
  porta fecha para sempre (reivindicação atômica em `instalacao`).
- Convite por link: token aleatório de 24 bytes, guardado só o hash, validade de 7 dias, uso único. Quem não tem conta
  cria a conta na própria tela do convite.
- Papéis por espaço: `dono` e `admin` configuram (funis, campos, equipe, importação, exportação); `membro` trabalha em
  todas as telas de CRM. O dono da instalação (primeira conta) é o único que cria espaços novos e muda a marca.

## Tarefas agendadas

Fila no banco (`fila_tarefas`), reservada com `FOR UPDATE SKIP LOCKED`, com nova tentativa espaçada e desistência.
Quem roda a fila é o relógio interno (a cada 30 s, desligável com `OPEN_CRM_RELOGIO=0`) ou um cron externo que chama
`POST /api/interno/tick` com o segredo interno. Duas instâncias nunca pegam a mesma tarefa.

## Observabilidade

`X-Request-Id` em toda requisição (gerado em `proxy.ts`), log JSON de uma linha com o id e redação de segredo,
consulta lenta registrada com a duração, `/api/health` (vivo) e `/api/health/deep` (banco, fila, memória; detalhes só
com o segredo interno). Sem telemetria.

## Personalização

`custom/` é de quem instala: migrações próprias (9000+) e o que mais a pessoa quiser guardar ali. Atualização do
OPEN-CRM nunca escreve nessa pasta. A marca (nome, logo, cor) muda na tela de configurações, sem código.

## Decisões de UI

Sem biblioteca de componentes: um arquivo de tokens (`app/globals.css`) com modo claro e escuro, e componentes simples
em `app/_componentes/`. O kanban arrasta com o mouse e tem, em cada cartão, um seletor de etapa que serve ao toque
e ao teclado. Quem rola é o quadro, nos dois sentidos, e todas as colunas têm a altura da mais comprida
(`app/kanban.css`): dá para soltar no fundo de uma coluna curta.

## WhatsApp, SDR e follow-up (etapa 2)

- **Canal**: Evolution API, uma instância por espaço, configurada para a instalação inteira por `EVOLUTION_URL` e
  `EVOLUTION_API_KEY`. Um arquivo só fala com ela (`server/whatsapp/evolution.ts`); canal novo (Meta oficial) entra
  atrás da mesma interface. Webhook por instância com segredo próprio (só o hash no banco), comparado em tempo
  constante. Regras de entrada e envio em `docs/canais.md`.
- **Entrada numa transação**: contato, conversa, mensagem (idempotente pelo id do WhatsApp), parada do follow-up e a
  tarefa do SDR entram juntos. Para isso o papel do app pode **inserir** na fila (só no próprio espaço; ler e
  processar continua só pelo caminho de sistema).
- **Chamada externa nunca dentro de transação**: a IA e a Evolution são chamadas com o banco livre; antes de gravar o
  resultado, o motor confere de novo se ainda é a vez dele.
- **SDR**: provedor Anthropic (padrão `claude-opus-5-5` com esforço baixo, pelo SDK oficial) ou OpenAI. Conferência de
  preço e link por código, teto diário de tokens por espaço, modo teste por número. Detalhes em `docs/sdr.md`.
- **Follow-up**: mensagens prontas sem IA, janela seg a sex 08h às 18h e sáb 09h às 12h, nunca domingo; nutrição
  semanal sem fim; `geracao` torna inofensiva toda tarefa velha. Detalhes em `docs/follow-up.md`.
- **Atendimento humano** (`conversas.humano_desde`): assumir pela tela, pelo celular (com o SDR ligado) ou pela
  ferramenta do SDR cala o SDR e o follow-up até alguém devolver a conversa.

## Automações, API, webhooks e link de entrada (etapa 3)

- **Eventos pela linha do tempo**: todo tipo da linha do tempo com evento público vira evento na mesma transação
  (`server/eventos/emitir.ts`), e só é gravado quando alguém (automação ligada ou webhook ativo) quer o tipo. Um ponto
  só de emissão: tela, API, link de entrada, WhatsApp e automação disparam igual.
- **Caixa de saída na fila**: `eventos` + `evento.distribuir`; uma tarefa por automação e uma entrega por webhook,
  cada uma com chave única, então a falha de uma não repete as outras.
- **Automação no máximo uma vez por evento**: a execução grava a linha antes de agir; repetição depois de queda não
  refaz. Ação que manda WhatsApp é tarefa de uma tentativa, na janela comercial.
- **Trava contra laço em três barreiras** (cadeia, profundidade 3, 5 por hora no mesmo alvo). A cadeia viaja por
  `AsyncLocalStorage`, sem mudar a assinatura das funções do CRM.
- **Quem age sem pessoa**: automação, API e link de entrada usam `Ctx` com `userId` nulo; a chave da API tem poder
  de membro. As escritas passam pelas mesmas funções da tela.
- **API v1** com chave por espaço (prefixo + sha256, tempo constante), `{ data }` ou `{ error: { code } }` e HTTP
  fixo por código (`server/api/http.ts`). Limite por chave em memória.
- **Webhook de saída** assinado (HMAC-SHA256 com timestamp), corpo guardado, reentrega pela fila (8 tentativas),
  desliga depois de 20 falhas seguidas, e anti-SSRF que confere o IP na hora de conectar (vence DNS rebinding).
- **Link de entrada** com token como endereço, CORS aberto, campos com nomes variados, campo-armadilha contra robô e
  limite por visitante.
- Detalhes em `docs/automacoes.md` e `docs/api.md`.

## Fora da v1

E-mail, MCP do CRM inteiro, WhatsApp oficial da Meta (a interface de canal já está pronta para ele), 2FA,
notificações, propostas em PDF e tradução.
