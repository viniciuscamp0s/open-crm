# OPEN-CRM

CRM de código aberto, em português, para instalar no seu próprio servidor. Contatos, empresas, negócios em kanban,
vários funis, campos personalizados, tarefas, importação de planilha e painel do funil, com os dados de cada empresa
totalmente separados. Sem mensalidade, sem telemetria, licença MIT.

Criado por [viniciuscamp0s_](https://github.com/viniciuscamp0s).

> **Estado:** versão 0.1 em construção. O núcleo de CRM, o WhatsApp (Evolution API), o agente SDR de IA e o follow-up
> automático estão prontos e testados. Automações, API e webhooks estão sendo construídos e entram nas próximas versões.

## O que já faz

- **Espaços de trabalho isolados:** várias empresas na mesma instalação, cada uma vendo só os próprios dados
  (isolamento no banco, conferido por teste a cada mudança). Papéis dono, admin e membro; convite por link.
- **Contatos e empresas** com linha do tempo, busca por nome (sem acento), telefone e e-mail.
- **Negócios** com valor em R$, responsável, previsão de fechamento, ganho ou perdido com motivo.
- **Vários funis** com etapas editáveis (nome, cor, ordem, prazo em dias, probabilidade) e kanban com arrastar.
- **Campos personalizados** (texto, número, moeda, data, seleção, sim/não, telefone, e-mail), obrigatórios por etapa.
- **Tarefas e agenda:** atrasadas, hoje, próximas; minhas ou de todos.
- **Planilhas:** importar CSV com mapeamento de colunas e relatório por linha; exportar CSV.
- **Painel do funil:** abertos, valor, valor ponderado, conversão, ticket médio, parados e previstos.
- **Sua marca:** nome, logo e cor configuráveis na tela, modo claro e escuro.
- **WhatsApp** pela Evolution API (opcional): conecta por QR ou por código de pareamento (para quem só tem o celular),
  caixa de entrada com envio pela equipe. Nunca responde grupo, lista de transmissão nem status. Veja `docs/canais.md`.
- **Agente SDR de IA** (Anthropic ou OpenAI): responde com as suas instruções e a sua base de conhecimento (perguntas
  frequentes e PDF), registra dados no CRM, passa para a equipe quando precisa e nunca envia preço ou link que não
  está na base. Teto diário de tokens com o gasto na tela. Veja `docs/sdr.md`.
- **Follow-up automático** com mensagens prontas, sem IA: textos e esperas editáveis, só de segunda a sexta das 08h às
  18h e sábado das 09h às 12h, nunca domingo; para quando o contato responde; depois, nutrição semanal. Veja
  `docs/follow-up.md`.

## Instalação rápida (Docker)

```bash
git clone https://github.com/viniciuscamp0s/open-crm.git
cd open-crm
cp .env.example .env      # preencha os segredos (instruções dentro do arquivo)
docker compose up -d --build
docker compose logs app   # mostra a chave do primeiro acesso
```

Abra `http://localhost:3000/primeiro-acesso`, cole a chave e crie a sua conta. Guia completo, Postgres de fora
(Supabase, Neon), cron e backup: `docs/deploy.md`.

### Instalar com uma IA

Cole no Claude Code ou no Codex, dentro da pasta do projeto:

```text
Instale o OPEN-CRM seguindo a skill "instalar" (.claude/skills/instalar/SKILL.md). Gere os segredos sem me mostrar,
suba com Docker, confira o /api/health e me entregue o link do primeiro acesso com a chave.
```

## Desenvolvimento

```bash
npm install
npm run dev               # sobe com PGlite (Postgres embutido), sem instalar banco
npm run verificar         # tipos, lint, testes e build: o mesmo que o CI roda
```

Para IAs e para quem vai mexer no código: comece por `AGENTS.md`.

## Erros comuns

| Sintoma | Solução |
|---|---|
| O app não sobe e o log diz `ambiente_invalido` | A linha seguinte diz a variável e como corrigir |
| Não acho a chave do primeiro acesso | `docker compose logs app`; ela aparece enquanto ninguém criou a conta |
| `muitas_tentativas` ao entrar | Espere 15 min; atrás de proxy reverso, configure `OPEN_CRM_PROXIES` |

Tabela completa de mensagens, causas e soluções: `docs/erros.md`.

## Licença

MIT. Veja `LICENSE`.
