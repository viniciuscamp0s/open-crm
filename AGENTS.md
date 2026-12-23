# AGENTS.md

Guia para IAs (Claude Code, Codex, Cursor e outras) que trabalham neste repositório. É a fonte única: o `CLAUDE.md`
só aponta para cá.

**Para quem é:** quem clonou o OPEN-CRM e quer instalar, personalizar ou estender. O repositório é seu (licença MIT);
não existe zona proibida. O que existe são regras que mantêm o sistema seguro e fácil de atualizar.

## Antes de mexer, leia o documento da área

| Área | Documento | Regra que mais quebra |
|---|---|---|
| Visão geral e pastas | `docs/arquitetura.md` | Regra pura em `lib/`, I/O em `server/`, tela em `app/` |
| Decisões da v1 | `docs/desenho-v1.md` | Mudou uma decisão, muda o documento no mesmo commit |
| Banco e isolamento | `docs/banco.md` | Tabela nova com `workspace_id` passa por `open_crm_proteger` e usa chave composta |
| Erros | `docs/erros.md` | Código novo entra em `lib/erros.ts` e em `docs/erros.md` juntos |
| Observabilidade | `docs/observabilidade.md` | Nunca segredo nem dado pessoal em `msg` de log |
| Instalação e deploy | `docs/deploy.md` | Variável nova entra em `lib/ambiente.ts` e no `.env.example` |
| Levar melhorias a outro CRM | `docs/portar-para-outro-crm.md` | Portar o comportamento, nunca copiar arquivo por cima |
| Personalização | `docs/personalizacao.md` | Mudança de quem instala mora em `custom/` |
| WhatsApp | `docs/canais.md` | Só `server/whatsapp/evolution.ts` fala com a Evolution; grupo e lista nunca |
| Agente SDR | `docs/sdr.md` | Chamada à IA nunca dentro de transação; preço e link só da base |
| Follow-up | `docs/follow-up.md` | Nada automático sai fora da janela, nem no domingo |
| Automações por evento | `docs/automacoes.md` | Evento sai na transação de quem muda o dado; ação nova respeita a trava contra laço |
| API, webhooks, link de entrada | `docs/api.md` | Nome de evento publicado não muda; webhook só por `server/webhooks/rede.ts` (anti-SSRF) |
| Cadastro da Meta | `docs/cadastro-meta.md` | Só `server/meta/graph.ts` fala com a Graph; webhook sem assinatura válida nunca grava |

Skills prontas (mesmo conteúdo em `.claude/skills/` e `.agents/skills/`): `instalar`, `personalizar`,
`criar-campo-e-funil`, `ligar-whatsapp`, `ligar-cadastro-meta`, `prompt-do-sdr`.

## Regras

1. **Isolamento entre espaços é sagrado.** Dado de negócio só se lê e escreve dentro de `comEspaco()`
   (`server/db/contexto.ts`) e toda consulta filtra `workspace_id`, mesmo com o RLS ligado. O teste
   `tests/integracao/isolamento.test.ts` é portão: se ele falhar, nada sobe.
2. **Função de servidor devolve `Resultado`** (`lib/resultado.ts`): `{ ok: true, data }` ou
   `{ ok: false, error: { code, message } }`. Erro esperado nunca é exceção, e mensagem do banco nunca chega à tela.
3. **Zod na borda.** Toda entrada que vem de formulário, rota ou API passa por um esquema antes de virar dado
   (`server/crm/esquemas.ts`). Tipo TypeScript não é validação.
4. **`lib/` é puro**: sem banco, sem rede, sem `Date.now()` solto (o relógio entra por parâmetro). Regra de negócio
   nova nasce lá, com teste em `tests/unidade/`.
5. **Migração aplicada não se edita.** Correção vai num arquivo novo. `ALTER TABLE` começa com `SET LOCAL lock_timeout = '3s'` (`docs/banco.md`). Oficiais: `db/migrations/` (0001 a 8999).
   De quem instala: `custom/migrations/` (9000 a 9999).
6. **Segredo nunca em log, nunca no git.** Segredo de integração guardado no banco passa por `server/cifra.ts`.
   Rota de máquina (cron, webhook) recusa tudo quando o segredo falta no ambiente.
7. **Arquivo de código com até 350 linhas.** Passou, divida por responsabilidade.
8. **Documento responsável muda junto** com comportamento, comando, schema ou variável, no mesmo commit.
   `tests/unidade/documentacao.test.ts` reprova caminho citado que não existe, código de erro sem documentação e
   variável de ambiente fora da lista.
9. **Sem telemetria.** Nenhuma chamada para fora que quem instala não configurou.
10. **Requisição para endereço cadastrado por usuário só por `server/webhooks/rede.ts`** (confere o IP na conexão).
    Chamada para fora nunca dentro de transação.
11. **Defeito só se afirma depois de reproduzido.** Correção de bug vem com reprodução e teste de regressão quando
    viável, e a reprodução vale quando falha 3 de 3 vezes contra um controle que não falha, mudando **uma condição de
    cada vez** (nova tentativa da mesma requisição, resposta perdida, relógio que pula, deploy no meio de uma tarefa
    agendada, a mesma pessoa em duas abas). Bug que aparece "às vezes" ainda não foi entendido.
12. **Tela se confere como quem usa, não como quem construiu.** Mudança visível é percorrida na largura de um celular
    e com usuários de pouca paciência: quem clica duas vezes no mesmo botão, quem abre a mesma tela em duas abas, quem
    volta pelo botão do navegador e quem perde a conexão no meio de um envio.
13. **Tela conferida por comando antes de dizer pronto.** `node ferramentas/conferir-390.mjs <url>` abre a tela num
    Chrome ou Edge sem janela a 390 e 1440 px, em claro e escuro, salva os 4 prints numa pasta e acusa, sem IA:
    rolagem horizontal, texto cortado, alvo de toque menor que 44 px (só no celular) e número partido (o símbolo da
    moeda separado do valor). Tela com login: `--login <urlDoLogin> --email <email> --senha-env <VARIAVEL>`, sempre com
    usuário de teste; a senha nunca vai por argumento. Saiu com código 1, corrija e rode de novo até zerar (2 é erro de
    uso ou de ambiente). Página animada por rolagem leva `--rolagem`: 11 paradas de 0 a 100%, com print de cada uma,
    acusando cena travada, rolagem horizontal no meio da página e fonte que falhou. Isso substitui conferir a largura
    no olho; percorrer a tela como usuário (regra 12) continua.
14. **Reescrita se mede contra checagem congelada.** Reescrever ou simplificar um módulo pede plano aprovado por quem é
    dono do sistema, uma área por vez, e três travas: **congelar antes** (rode a suíte no código original e anote quais
    checagens passam e quantas são; a versão nova só vale se passar em todas); **a contagem não encolhe** (se a suíte
    nova roda menos testes, por teste apagado ou por configuração ou mock novo que esconde caso, a checagem conta como
    não conferida, nunca como verde); **medir o ganho** (tamanho do código sem testes antes e depois, pelos arquivos do
    `git ls-files` da pasta, bytes / 4 como estimativa de tokens, escrito no plano e no commit). Reescrita que não
    reduz não entra.
15. **Retomada confere o real.** Trabalho retomado (sessão nova, resumo da anterior) se confere no git, nos arquivos e
    nos processos, nunca só no resumo. Antes de escrever código novo, rode de novo a última verificação que tinha
    passado: se ela falha, o problema é da passagem ou do ambiente, não da mudança que vem.
16. **Teste de regra crítica se prova com defeito de propósito.** Dinheiro, permissão, envio a contato e trava só contam
    como testados quando o teste falha com a regra quebrada: quebre a linha (inverta a condição, tire a trava), rode o
    teste, veja falhar e desfaça. Suíte verde sozinha não prova: numa medição real, ela deixou passar 8 de 30 defeitos
    plantados.
17. **Mudança de prompt do SDR se mede nos mesmos casos, antes e depois,** contando à parte o que consertou e o que
    quebrou. A média esconde a quebra: 15 consertados e 5 quebrados parece só "melhorou 10". Um erro crítico novo
    (preço inventado, promessa que a empresa não fez, dado de outra pessoa) barra a mudança mesmo com ganho no total, e
    todo caso real corrigido entra na lista de casos. O ensaio respeita o teto de tokens.

## Comandos

| O que | Comando |
|---|---|
| Rodar em desenvolvimento (PGlite, sem instalar banco) | `npm run dev` |
| Tipos | `npm run typecheck` |
| Lint | `npm run lint` |
| Testes | `npm test` (em PC com pouca memória: `VITEST_MAX_WORKERS=1 npm test`) |
| Build | `npm run build` |
| Tudo que o CI roda | `npm run verificar` |
| Conferir uma tela (celular e computador, claro e escuro) | `node ferramentas/conferir-390.mjs <url>` |
| Testar a conferência de tela | `node --test ferramentas/conferir-390.test.mjs` |
| Migrar um Postgres de verdade | `npm run db:migrar` |

Os mesmos portões rodam no CI (`.github/workflows/ci.yml`) e no gancho local `.githooks/pre-push`
(ligue com `npm run hooks:instalar`).

## Onde fica cada coisa

| Quero mexer em | Arquivo |
|---|---|
| Uma regra de negócio (cálculo, validação) | `lib/` |
| Leitura ou escrita de contato, empresa, negócio, tarefa | `server/crm/` |
| Quem pode o quê | `lib/papeis.ts` |
| Login, convite, primeiro acesso | `server/auth/` |
| Uma tela | `app/(app)/<tela>/page.tsx` e o `actions.ts` ao lado |
| Cores e componentes visuais | `app/globals.css` (Kanban, chat e filtros: `app/kanban.css`) |
| Kanban: cartões, busca, filtros, saúde do funil | `server/crm/quadro.ts`, `server/crm/busca.ts`, `server/crm/filtro-do-quadro.ts`, `server/crm/saude.ts` e `lib/quadro/` |
| Tarefa agendada | `server/fila/fila.ts` (`enfileirar`) e `server/tarefas-agendadas.ts` (registro dos tipos) |
| WhatsApp, caixa de entrada | `server/whatsapp/` e `lib/whatsapp/evento.ts` |
| SDR (IA) | `server/sdr/` e `lib/sdr/` |
| Follow-up | `server/follow-up/` e `lib/follow-up/` |
| Automações | `lib/automacoes/` e `server/automacoes/` (eventos em `server/eventos/`) |
| API v1 | `app/api/v1/` e `server/api/` |
| Webhook de saída, link de entrada | `server/webhooks/` e `server/entrada/` |
| Cadastro de formulário da Meta | `server/meta/`, `lib/meta/` e `app/api/meta/webhook/route.ts` |
| Subida do servidor | `server/boot.ts` |

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
