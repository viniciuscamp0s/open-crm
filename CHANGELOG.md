# Changelog

## 2026-12-25

SDR: perguntas antes de encaminhar. Migração 0010 (uma coluna em `sdr_config`; rode `npm run db:migrar` ou suba o
servidor). Com o campo vazio, nada muda.

- Campo "Perguntas antes de encaminhar" em Configurações > Agente SDR: o SDR faz uma por mensagem e termina pelo
  prazo. O cadastro do formulário não substitui nenhuma.
- Trava de código: com pergunta faltando, o encaminhamento qualificado vira a pergunta, sem outra chamada à IA.
- Quem não disse nenhum dado não vai à equipe como qualificado, nem pela resposta ao prazo nem pelo silêncio
  (`docs/sdr.md`, "Perguntas antes de encaminhar").

## 2026-12-24

SDR: a última pergunta antes de encaminhar. Sem migração e sem mudança de configuração.

- Antes de passar um contato qualificado à equipe, o SDR pergunta uma vez quando ele pretende começar. A trava é de
  código: sem prazo e sem a pergunta feita, o encaminhamento vira a pergunta.
- Qualquer resposta encaminha. Sem resposta em 2 horas, o contato vai para a equipe sem receber mensagem (segunda a
  sábado, 08h às 20h, até 48 horas).
- Pedido de pessoa, suporte, reclamação e desconto seguem direto, como antes (`docs/sdr.md`, "A última pergunta").

## 0.3.0 - 2026-12-23

Kanban, busca e desempenho. Migração 0009: só índices e funções, nenhum dado muda.

**Novo**

- Busca única no Kanban e na caixa de entrada: nome sem acento, telefone com ou sem o 9, e-mail, empresa, título do
  negócio e texto das mensagens, na base inteira (`server/crm/busca.ts`).
- Kanban com 30 cartões por coluna e "Carregar mais"; total e soma contados no banco. Lead novo entra no topo da coluna.
- Cartão com telefone, prévia da conversa, etiquetas, quem atende e três atalhos: conversa, etapa e etiqueta.
- Conversa ao lado do Kanban, com rascunho guardado e mensagens anteriores.
- Saúde do funil em cima do Kanban, recolhível: funil agora, avanço por etapa, perdas e quem espera a equipe.
- Filtros que se somam (responsável, etiqueta, origem, atendimento, situação, período) e ficam no endereço.
- Caixa de entrada paginada, com filtros, etapa do negócio e etiquetas na linha.
- `docs/portar-para-outro-crm.md`: como levar cada comportamento a um CRM de outra base.

**Corrigido**

- Não dava para soltar o cartão no fundo de uma coluna curta ao lado de uma comprida.
- Kanban com mais de 200 negócios numa etapa mostrava só 200, sem jeito de ver o resto.
- Salvar um negócio cujo contato (além dos 200 primeiros) ou empresa (além das 500 primeiras) não estava na lista
  soltava o vínculo.
- Dois cliques no mesmo instante mandavam o formulário duas vezes.
- A tela recarregava tudo a cada poucos segundos; agora pergunta se mudou e só então atualiza.
- No celular, a barra de navegação alargava todas as telas; alvos de toque passaram a 44 px.

## 0.2.0 - 2026-12-17

- Cadastro de formulário da Meta cria contato e negócio, abre a conversa no WhatsApp com mensagens prontas e segue com SDR e follow-up, com assinatura, isolamento, ritmo e freio contra falhas.
- Groq entra como provedor gratuito padrão do SDR; Anthropic e OpenAI continuam disponíveis.

## 2026-12-16

- SDR: faixa ou estimativa de formulário deixa de contar como valor exato quando as instruções da empresa exigem o
  número (`lib/sdr/regras-fixas.ts`, `docs/sdr.md`, skill `prompt-do-sdr`). Erro corrigido: o SDR encaminhava como
  qualificado só com a faixa. Sem essa exigência nas instruções, nada muda.
- `AGENTS.md`, regra 15: retomada confere o real e repete a última verificação antes de código novo.
- `AGENTS.md`, regra 16: teste de regra crítica se prova com defeito plantado de propósito.
- `AGENTS.md`, regra 17: mudança de prompt do SDR se mede nos mesmos casos, separando consertos de quebras.

## 2026-12-13

- Regra 14 do `AGENTS.md`: reescrita ou simplificação de módulo se mede contra checagens congeladas. A suíte roda no
  código original antes, a versão nova passa em todas sem rodar menos testes, e o tamanho antes e depois vai escrito;
  reescrita que não reduz não entra.
- Teste da cifra de segredos sem falha intermitente: a adulteração agora troca um bit do dado, em vez de letras fixas no
  fim, que em 1 de cada 256 vezes reproduziam o byte original.

## 2026-12-12

- Migração com teto de espera de trava (`docs/banco.md`, `AGENTS.md` regra 5): todo `ALTER TABLE` em tabela com
  tráfego começa com `SET LOCAL lock_timeout = '3s'`, para não travar o sistema atrás de uma transação longa; se
  estourar, a migração falha limpa e se roda de novo. Índice em tabela grande sai com `CREATE INDEX CONCURRENTLY`, fora
  de transação (neste executor, à mão), e índice `INVALID` se apaga antes de repetir.

## 2026-12-03

- `ferramentas/conferir-390.mjs` (novo, sem IA e sem dependência): confere uma tela a 390 e 1440 px, em claro e
  escuro, e acusa rolagem horizontal, texto cortado, alvo de toque menor que 44 px e número partido, com um print por
  rodada. Aceita login de usuário de teste (senha só por variável de ambiente) e `--rolagem` para página animada
  (cena travada, rolagem horizontal no meio, fonte que falhou).
- Erro corrigido: `--rolagem 4` era recusado como "argumento a mais"; o número de paradas agora é lido.
- Erro corrigido: no celular, a barra de rolagem ainda visível entrava no print de cada parada e fazia uma cena
  travada passar como viva; as paradas agora são fotografadas sem a barra (falhava 3 de 3, passa 3 de 3).
- `AGENTS.md`, regra 13: tela só é dita pronta depois de a conferência sair sem achado.

## 2026-11-30

- SDR, regra fixa "Qualificação leve" (`lib/sdr/regras-fixas.ts`): a primeira mensagem pede no máximo uma coisa
  simples, nunca questionário nem dado técnico; antes de chamar a equipe, só o essencial que as instruções marcam
  como mínimo; o resto vai numa única mensagem final opcional, junto do encaminhamento, que nunca o segura. Motivo
  medido: a abertura que pedia três dados ficava sem resposta em 42 a 44% das conversas, contra 28% na média.
- `docs/sdr.md` e a skill `prompt-do-sdr` explicam a regra e como marcar o mínimo nas instruções da empresa.

## 2026-11-26

- `AGENTS.md`, regra 11: defeito só se afirma depois de reproduzido 3 de 3 vezes contra um controle que não falha,
  mudando uma condição de cada vez, e a correção vem com teste de regressão.
- `AGENTS.md`, regra 12: mudança de tela se confere na largura de celular e como usuário com pressa (clique duplo,
  duas abas, botão voltar, conexão perdida no meio).
- `ferramentas/publicar.mjs`: publicação sem IA (varredura de privacidade, testes, commit só dos arquivos do
  repositório e push pelo gancho).
