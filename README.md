# OPEN-CRM

CRM de código aberto, em português, para instalar no seu próprio servidor. Contatos, empresas, negócios em kanban,
vários funis, tarefas, WhatsApp com agente de IA, follow-up automático, automações, API e webhooks, com os dados de
cada empresa totalmente separados. Sem mensalidade, sem telemetria, licença MIT.

Criado por [viniciuscamp0s_](https://github.com/viniciuscamp0s).

> **Estado:** versão 0.3.0. Tudo o que está listado abaixo está pronto e coberto por testes automáticos.

## O que faz

- **Espaços de trabalho isolados:** várias empresas na mesma instalação, cada uma vendo só os próprios dados
  (isolamento no banco, conferido por teste a cada mudança). Papéis dono, admin e membro; convite por link.
- **Contatos e empresas** com linha do tempo, etiquetas e busca por nome (sem acento), telefone e e-mail.
- **Negócios** com valor em R$, responsável, previsão de fechamento, ganho ou perdido com motivo.
- **Vários funis** com etapas editáveis (nome, cor, ordem, prazo em dias, probabilidade).
- **Kanban para muitos leads:** cada coluna traz 30 cartões e carrega mais; total e soma saem do banco. O cartão mostra
  telefone, prévia da conversa, etiquetas e quem atende, com atalhos para conversa, etapa e etiqueta. A conversa abre ao
  lado do quadro, e um resumo do funil recolhível fica em cima. Dá para soltar o cartão no fundo de qualquer coluna.
- **Busca e filtros:** nome sem acento, telefone (com ou sem o 9), título do negócio e texto das mensagens, no Kanban e
  na caixa de entrada; filtros por responsável, etiqueta, origem, atendimento, situação e período, somados.
- **Campos personalizados** (texto, número, moeda, data, seleção, sim/não, telefone, e-mail), obrigatórios por etapa.
- **Tarefas e agenda:** atrasadas, hoje, próximas; minhas ou de todos.
- **Planilhas:** importar CSV com mapeamento de colunas e relatório por linha; exportar CSV.
- **Painel do funil:** abertos, valor, valor ponderado, conversão, ticket médio, parados e previstos.
- **Sua marca:** nome, logo e cor configuráveis na tela, modo claro e escuro.
- **WhatsApp** pela Evolution API (opcional): conecta por QR ou por código de pareamento (para quem só tem o celular),
  caixa de entrada com envio pela equipe. Nunca responde grupo, lista de transmissão nem status.
- **Agente SDR de IA** (Groq grátis por padrão, Anthropic ou OpenAI): responde com as suas instruções e a sua base de conhecimento, registra
  dados no CRM, passa para a equipe quando precisa e nunca envia preço ou link que não está na base. Já vem treinado
  com o método de venda da [inteligencia-sdr](https://github.com/viniciuscamp0s/inteligencia-sdr): conversa que parece
  gente, uma pergunta por vez, sem bordão nem desculpa, e recusa explícita encerrada sem gastar IA, com travas em
  código. Teto diário de tokens com o gasto na tela.
- **Follow-up automático** com mensagens prontas, sem IA, só em horário comercial (nunca domingo), e nutrição semanal.
- **Cadastro de anúncio da Meta:** Lead Ads cria contato e negócio, abre a conversa no WhatsApp com mensagens prontas e entrega a continuação ao SDR e ao follow-up.
- **Automações:** "quando um negócio muda de etapa, se o valor passa de R$ 5.000, crie uma tarefa e avise o n8n".
  Gatilhos (contato criado, etiqueta, mensagem recebida, etapa mudou, ganho, perdido, parado há N dias, lead
  recebido), condições e ações (mover etapa, criar tarefa, atribuir, etiquetar, enviar WhatsApp, chamar webhook).
  Nascem desligadas e têm trava contra laço.
- **API v1** com chave por espaço, **webhooks de saída** assinados (com reentrega e bloqueio de endereço interno) e
  **link de entrada de lead** para o formulário do seu site, n8n ou Zapier.

Detalhes de cada parte em `docs/` (comece por `docs/arquitetura.md`).

## Requisitos

Docker com Compose, ou Node 22+ e um Postgres 17.

| | Mínimo | Recomendado |
|---|---|---|
| Memória (RAM) | 2 GB | 4 GB |

De onde saem esses números (medidos em 18/11/2026, Node 24, memória física somada de todos os processos):

| O que foi medido | Pico |
|---|---|
| `npm run build` (o momento mais pesado) | 1.719 MB |
| App rodando (`npm start`), parado | 141 MB |
| App com 5.000 contatos, 2.000 negócios e 3.000 tarefas, sob 450 chamadas de API e 50 telas em 5 minutos | 372 MB |
| Postgres 17 durante essa carga | 167 MB |

O mínimo cobre o build e, depois dele, o app e o banco com folga para o sistema. Com 2 GB, faça o build com o app
parado (ou em outra máquina, subindo só a imagem pronta). O recomendado deixa espaço para o WhatsApp (Evolution
API), que não entrou nesta medição, e para o sistema operacional.

## Instalação (cerca de 20 minutos)

### Com uma IA (Claude Code ou Codex)

Clone o repositório, abra o Claude Code (ou o Codex) dentro da pasta e cole:

```text
Instale o OPEN-CRM neste computador seguindo a skill "instalar" (.claude/skills/instalar/SKILL.md;
no Codex, .agents/skills/instalar/SKILL.md). Regras:
1. Confira os requisitos do README antes de começar e me diga se esta máquina atende.
2. Gere os segredos do .env sozinho, com valores aleatórios, e nunca me mostre nenhum deles.
3. Suba com Docker (docker compose up -d --build). Sem Docker, use Node 22 e um Postgres 17.
4. Confira GET /api/health e /api/health/deep e corrija o que estiver errado usando docs/erros.md.
5. Me entregue o endereço de /primeiro-acesso e a chave do primeiro acesso que aparece no log.
6. No fim, me diga em português simples o que foi instalado, onde está o .env e como fazer backup.
Pergunte só o que for decisão minha (domínio, se quero WhatsApp); o resto resolva sozinho.
```

Depois, para adaptar ao seu negócio, peça: *"personalize o CRM para o meu negócio usando a skill personalizar"*. Há
skills prontas também para criar funil e campos, ligar o WhatsApp e escrever o prompt do agente SDR.

### Na mão, com Docker

```bash
git clone https://github.com/viniciuscamp0s/open-crm.git
cd open-crm
cp .env.example .env      # preencha os segredos (instruções dentro do arquivo)
docker compose up -d --build
docker compose logs app   # mostra a chave do primeiro acesso
```

### Na mão, sem Docker (Node 22+ e um Postgres 17)

```bash
git clone https://github.com/viniciuscamp0s/open-crm.git
cd open-crm
cp .env.example .env      # preencha os segredos e a DATABASE_URL do seu Postgres
npm ci
npm run build
npm start                 # migra o banco sozinho e mostra a chave do primeiro acesso no terminal
```

Abra `http://localhost:3000/primeiro-acesso`, cole a chave e crie a sua conta. Guia completo, Postgres de fora
(Supabase, Neon), cron, WhatsApp e backup: `docs/deploy.md`.

## Desenvolvimento

```bash
npm install
npm run dev               # sobe com PGlite (Postgres embutido), sem instalar banco
npm run verificar         # tipos, lint, testes e build: o mesmo que o CI roda
```

Para IAs e para quem vai mexer no código: comece por `AGENTS.md`. O que for só seu (tabelas, ajustes) mora em
`custom/`, que nenhuma atualização sobrescreve.

## Erros comuns

| Sintoma | Solução |
|---|---|
| O app não sobe e o log diz `ambiente_invalido` | A linha seguinte diz a variável e como corrigir |
| Não acho a chave do primeiro acesso | `docker compose logs app`; ela aparece enquanto ninguém criou a conta |
| `muitas_tentativas` ao entrar | Espere 15 min; atrás de proxy reverso, configure `OPEN_CRM_PROXIES` |
| O build morre sem mensagem ou com "heap out of memory" | Pouca memória: veja os requisitos acima e use swap |
| Webhook recusado com `url_webhook_invalida` | Use https público; para n8n na mesma rede, `OPEN_CRM_WEBHOOK_REDE_INTERNA=1` |
| Automação não rodou | Ela nasce desligada; o histórico com o motivo fica em Configurações > Automações |

Tabela completa de mensagens, causas e soluções: `docs/erros.md`.

## Licença

MIT. Veja `LICENSE`.
