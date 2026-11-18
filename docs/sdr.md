# Agente SDR de IA

O SDR responde no WhatsApp quem escreveu, com IA, usando só o que a empresa escreveu: as instruções e a base de
conhecimento (perguntas frequentes e PDFs). Ele registra dados no CRM pelas ferramentas e passa a conversa para uma
pessoa quando precisa. Configuração na tela Configurações > Agente SDR.

## Provedor e modelo

| Provedor | Modelo padrão | Como chama |
|---|---|---|
| Anthropic (padrão) | `claude-opus-5-5`, esforço `low` | SDK oficial `@anthropic-ai/sdk` (`server/sdr/anthropic.ts`) |
| OpenAI | `gpt-5.4-mini` | API de chat completions por HTTP (`server/sdr/openai.ts`) |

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
5. Soma o gasto do dia e passa a resposta pela **conferência**.
6. Confere de novo se ainda é a vez dele, grava a mensagem e envia. A resposta recomeça o follow-up.

## Ferramentas no CRM

Presas ao espaço e ao contato da conversa (`server/sdr/ferramentas.ts`); toda entrada passa por Zod.

| Ferramenta | O que faz |
|---|---|
| `salvar_contato` | Grava nome e e-mail que o contato disse |
| `criar_tarefa` | Cria tarefa para a equipe sobre o contato (retorno, visita, ligação), com prazo opcional |
| `consultar_negocios` | Lê os negócios do contato (título, etapa, valor, situação) |
| `passar_para_humano` | Passa para a equipe: o SDR e o follow-up param, e nasce uma tarefa com o motivo |

## Conferência (preço e link)

`lib/sdr/conferencia.ts` lê a resposta e acha todo preço (R$ 1.234,56, 300 reais) e todo link (https://, www., domínio
solto). Cada um tem de estar escrito nas instruções ou na base. Se não estiver, o SDR recebe uma correção e responde
de novo, uma vez. Se insistir, nada sai: a conversa passa para a equipe com o motivo na tarefa. É código, não pedido no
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
