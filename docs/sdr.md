# Agente SDR de IA

O SDR responde no WhatsApp quem escreveu, com IA, usando só o que a empresa escreveu: as instruções e a base de
conhecimento (perguntas frequentes e PDFs). Ele registra dados no CRM pelas ferramentas e passa a conversa para uma
pessoa quando precisa. Configuração na tela Configurações > Agente SDR.

## Inteligência de vendas

O SDR já vem treinado com o método de venda da [inteligencia-sdr](https://github.com/viniciuscamp0s/inteligencia-sdr):
as regras e as travas que saíram de mais de 170 incidentes reais de agentes SDR em produção. A empresa só escreve o
negócio dela (instruções e base); o resto já vem pronto.

| O que | Onde |
|---|---|
| Regras fixas: formato de WhatsApp, uma pergunta por vez, nunca repetir pergunta, sem bordão, sem desculpa, tom de gente, verdade (só preço e link das fontes), honestidade sobre ser IA, quem é quem na conversa | `lib/sdr/regras-fixas.ts` |
| Qualificação leve: a primeira mensagem pede no máximo uma coisa simples (nunca questionário nem dado técnico); antes de chamar a equipe, só o essencial que as instruções marcam como mínimo; o resto vai numa única mensagem final opcional, junto do encaminhamento, que nunca o segura. Medido em atendimento real: a primeira mensagem que pedia três dados ficava sem resposta em 42 a 44% das conversas, contra 28% na média | `lib/sdr/regras-fixas.ts` |
| Pontuação de robô (travessão, ponto e vírgula, reticências) limpa por código, sem outra chamada | `lib/sdr/estilo.ts` |
| Conferência de estilo: desculpa, "fico à disposição" e parecidos, mais de 4 parágrafos ou parágrafo com mais de 300 caracteres, responder à pergunta do nosso lado como se fosse o contato | `lib/sdr/estilo.ts` |
| Recusa explícita ("não tenho interesse", "quem te deu meu número") para o SDR e o follow-up sem gastar IA; preço, dúvida e o "não" que responde a uma pergunta nunca são recusa | `lib/sdr/recusa.ts` |

As instruções da empresa seguem o roteiro da ficha (skill `prompt-do-sdr`): quem atende, o que vende, para quem, as
fases da conversa com as frases entre aspas, tom, objeções e quando chamar a equipe.

### Faixa de formulário não é o valor exato

Formulário de anúncio costuma entregar o dado principal em faixa. Como o SDR não pergunta o que o CRM já tem, ele
encaminharia só com a faixa. Medido em atendimento real: 52 de 70 encaminhamentos como qualificado saíram só com a faixa
do formulário, e contatos que marcaram a faixa alta disseram valores muito menores na conversa. Se a sua proposta depende
do número, escreva nas instruções que o valor exato é obrigatório: a regra fixa passa a pedir o valor depois da abertura
(no máximo duas vezes), a não encaminhar como qualificado sem ele, a não registrar a faixa como valor e a conferir o
corte pelo que o contato disse. Sem o valor, o follow-up segue como sempre. Sem essa linha nas instruções, nada muda.

Isto é regra de prompt, não trava de código. Se encaminhar sem o valor custar caro no seu negócio, some uma checagem em
`server/sdr/ferramentas.ts` (`passar_para_humano`) que recuse o encaminhamento qualificado sem o valor dito.

### Perguntas antes de encaminhar

Formulário preenchido não qualifica: se o SDR encaminha só com o cadastro, a conversa fica rasa e a proposta vira um
documento sem valor. Escreva em Configurações > Agente SDR, no campo "Perguntas antes de encaminhar", o que a equipe
precisa saber (uma por linha, até 8). O SDR faz uma por mensagem, na ordem, e termina pela do prazo (abaixo). Medido em
atendimento real: com o roteiro de perguntas, 55% de quem respondeu chegou a 4 mensagens ou mais; no roteiro curto, 38%
(os anúncios também mudaram no período: é indício, não prova). Com o campo vazio, vale só a pergunta do prazo.

| Trava | Como funciona |
|---|---|
| Cadastro não substitui | Só se pula o que o contato respondeu na própria conversa (a IA informa em `respondidas`) |
| Não passa sem perguntar | `passar_para_humano` qualificado com pergunta faltando não encaminha: sai a pergunta exata, escrita pelo sistema, sem outra chamada à IA |
| Uma vez cada | Qualquer resposta serve e nenhuma se repete |
| Só com algum dado | Quem respondeu tudo com "não sei" recebe uma vez o pedido de pelo menos um detalhe e não vai à equipe como qualificado. Se insistir sem dizer nada, a conversa passa para a equipe com o aviso "não está qualificado" no motivo, sem repetir a mensagem |
| Silêncio | 2 horas sem resposta a uma dessas perguntas: quem já disse algum dado vai para a equipe sem receber nada; quem não disse nenhum fica com o follow-up |

O que é só desejável (um documento, um endereço) não entra nesse campo: escreva nas instruções como pedido opcional,
que vai numa única mensagem final. As frases e a regra estão em `lib/sdr/perguntas.ts`.

### A última pergunta: quando pretende começar

Antes de encaminhar um contato pronto para seguir (proposta, orçamento, visita, compra), o SDR pergunta uma vez
"Pra finalizar, quando você pretende começar?". Quem responde este mês ou o próximo tem interesse real, e a equipe lê
isso no motivo da tarefa. As travas são de código:

| Trava | Como funciona |
|---|---|
| Não passa sem perguntar | `passar_para_humano` com `qualificado` e sem `prazo` não encaminha: sai a pergunta exata, escrita pelo sistema, sem depender do que a IA escreveu |
| Uma vez só | Se a conversa já tem a pergunta (mesmo parafraseada), ou o contato já disse o prazo, não se pergunta |
| Perguntas da empresa | Se ainda falta alguma, ela sai antes, mesmo que o contato já tenha respondido o prazo |
| Qualquer resposta serve | A resposta seguinte encaminha, mesmo que a IA esqueça a ferramenta (com perguntas da empresa, valem as travas acima) |
| Silêncio | 2 horas sem resposta, o contato vai para a equipe sozinho e **não recebe nada**. Só de segunda a sábado, das 08h às 20h; fora disso espera. Depois de 48 horas, ou se o contato ou alguém da equipe escreveu, não faz nada |
| Nunca é barrado | Pedido de pessoa, suporte, reclamação, desconto, indicação e assunto fora da base (`qualificado` falso) |

O porquê da saída por silêncio: numa medição real, 105 de 336 contatos (31%) que chegaram a orçamento não escreveram
mais nada depois. Uma pergunta nova no fim do funil não pode virar mais um lugar onde o contato se perde. A frase, os
tempos e o horário estão em `lib/sdr/prazo.ts`.

## Provedor e modelo

| Provedor | Modelo padrão | Como chama |
|---|---|---|
| Groq (padrão) | `llama-3.3-70b-versatile` | API compatível com a OpenAI (`server/sdr/openai.ts`) |
| Anthropic | `claude-opus-5-5`, esforço `low` | SDK oficial `@anthropic-ai/sdk` (`server/sdr/anthropic.ts`) |
| OpenAI | `gpt-5.4-mini` | API de chat completions por HTTP (`server/sdr/openai.ts`) |

O plano grátis do Groq tem limite por minuto e por dia (console.groq.com/settings/limits): mantenha a base de conhecimento curta, ou troque para um provedor pago quando o volume crescer. Quando o limite estoura, a resposta volta para a fila e tenta de novo.

O modelo é editável na tela. Por que esse padrão: conversa curta de WhatsApp não precisa de raciocínio longo, e o
esforço baixo corta tokens e espera sem perder a qualidade da resposta. A parte fixa do pedido (regras, instruções da
empresa, base) vai com cache do provedor, porque se repete em toda resposta. Nos modelos Claude que aceitam, recusa do
filtro de segurança cai para outro modelo do próprio provedor (`fallbacks`); se mesmo assim recusar, a conversa passa
para a equipe.

A chave da API fica cifrada no banco (`server/cifra.ts`) e nunca volta para a tela.

## O que acontece quando chega uma mensagem

1. A entrada enfileira a tarefa `sdr.responder` com 6 segundos de espera: quem manda três mensagens seguidas recebe
   uma resposta só, com as três no histórico.
2. `server/sdr/motor.ts` confere se ainda é a vez dele: SDR ligado; modo teste só para os números de teste; conversa
   sem pausa, sem atendimento humano e sem pedido de saída; nenhuma mensagem mais nova do contato; ninguém respondeu
   depois; teto do dia não atingido.
3. Monta o pedido (`lib/sdr/prompt.ts`): regras fixas, instruções da empresa, base (até 60.000 caracteres), dados que
   o CRM já tem do contato (para não perguntar de novo) e as últimas 30 mensagens.
4. Chama o provedor. Nenhuma transação do banco fica aberta enquanto a IA pensa.
5. Soma o gasto do dia, limpa a pontuação de robô e passa a resposta pela **conferência** (preço, link e estilo).
6. Confere de novo se ainda é a vez dele, grava a mensagem e envia. A resposta recomeça o follow-up.

## Ferramentas no CRM

Presas ao espaço e ao contato da conversa (`server/sdr/ferramentas.ts`); toda entrada passa por Zod.

| Ferramenta | O que faz |
|---|---|
| `salvar_contato` | Grava nome e e-mail que o contato disse |
| `criar_tarefa` | Cria tarefa para a equipe sobre o contato (retorno, visita, ligação), com prazo opcional |
| `consultar_negocios` | Lê os negócios do contato (título, etapa, valor, situação) |
| `passar_para_humano` | Passa para a equipe: o SDR e o follow-up param, e nasce uma tarefa com o motivo. Recebe `qualificado`, `prazo` e `respondidas`; qualificado com pergunta faltando (da empresa ou do prazo) não passa |

## Conferência (preço, link e estilo)

`lib/sdr/conferencia.ts` lê a resposta e acha todo preço (R$ 1.234,56, 300 reais) e todo link (https://, www., domínio
solto). Cada um tem de estar escrito nas instruções ou na base. A conferência de estilo (`lib/sdr/estilo.ts`) entra na mesma
rodada. Se algo reprovar, o SDR recebe a lista de erros e responde de novo, uma vez. Se insistir, nada sai: a conversa passa para a equipe com o motivo na tarefa. É código, não pedido no
prompt: a IA não consegue contornar.

## Teto de tokens

Teto diário por espaço (padrão 200.000 tokens, editável). O dia vira à meia-noite do `OPEN_CRM_FUSO`. Atingido o teto,
o SDR fica quieto até o dia seguinte (log `sdr_teto_atingido`). A tela mostra o gasto de hoje e dos últimos 7 dias.

## Falhas do provedor

| O que o provedor responde | O que acontece |
|---|---|
| 429, 529 ou 5xx, ou sem resposta | A tarefa volta para a fila e tenta de novo (até 3 vezes) |
| 401, 400 e parecidos | Desiste na hora (`sdr_provedor_falhou` no log); conferir chave e modelo |
| Recusa de segurança | A conversa passa para a equipe |

## Testar antes de ligar para todos

Deixe o modo **Teste** com o seu número em "Números de teste", escreva para o WhatsApp conectado e confira as respostas
na tela Conversas. Só depois mude para **Real**.

Ao mudar as instruções de um SDR já em uso, teste os mesmos casos antes e depois e conte à parte o que consertou e o que
quebrou (`AGENTS.md`, regra 17).
