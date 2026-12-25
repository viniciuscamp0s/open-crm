---
name: prompt-do-sdr
description: Escreve as instruções e a base de conhecimento do agente SDR do OPEN-CRM a partir do negócio da pessoa, liga em modo teste e confere as respostas. Use quando pedirem para configurar, treinar ou ajustar o SDR de IA do WhatsApp.
---

# Escrever o prompt do SDR

Referência: `docs/sdr.md`. O método de venda (formato de WhatsApp, uma pergunta por vez, sem bordão nem desculpa,
só preço e link das fontes, honestidade sobre ser IA) já vem do sistema em `lib/sdr/regras-fixas.ts`, com travas em
código: não repita no prompt. As instruções descrevem só o negócio.

1. Entreviste a pessoa, uma pergunta por vez: o que vende, para quem, região atendida, o que o SDR deve descobrir
   (ex.: nome, cidade, o que procura, prazo), quando passar para uma pessoa, tom (formal, próximo) e o nome de quem
   atende.
2. Escreva as **instruções da empresa** como uma ficha, nesta ordem (cada seção em frases curtas):
   - **Quem atende:** nome de uma pessoa real da equipe e o cargo (persona fictícia só se a empresa pedir).
   - **Segmento:** o que a empresa faz e onde atende, em 1 ou 2 frases.
   - **Público:** quem é, quem não é (e a frase educada para encerrar), o corte (valor mínimo, região).
   - **Roteiro:** o objetivo da conversa numa frase e as fases: abertura (a frase entre aspas), a pergunta que
     decide se vale seguir, as perguntas de qualificação na ordem (uma por vez, entre aspas), como apresentar a
     proposta e o próximo passo concreto do fechamento. A abertura pede no máximo uma coisa simples; a
     qualificação marca só o mínimo para chamar a equipe (em geral nome e o dado que define a proposta); o
     que é só desejável vira a lista curta do pedido opcional da mensagem final, que nunca segura o
     encaminhamento (regra fixa "Qualificação leve", em `lib/sdr/regras-fixas.ts`).
   - **Tom de voz:** 3 a 6 linhas, com as palavras que a marca usa e as que nunca usa.
   - **Objeções:** cada uma com a resposta curta entre aspas, que já conduz ao próximo passo.
   - **Quando chamar a equipe** e **o que nunca dizer**.
   **Perguntas antes de encaminhar:** o que a equipe precisa saber para a proposta não ser genérica vai no campo
   próprio da tela (uma por linha, até 8), com as palavras exatas, e não no roteiro. O cadastro não substitui nenhuma;
   quem não disser nenhum dado não é encaminhado como qualificado (`docs/sdr.md`).
   **Valor exato:** se o formulário entrega o dado que decide a proposta só em faixa ("de 1 mil a 3 mil por mês") e a
   proposta depende do número, escreva no roteiro "pedir o valor exato de <dado> antes de encaminhar". A abertura não
   muda; o pedido vem depois da primeira resposta do contato. Sem isso, o SDR trata a faixa como já respondida.
   Sem preços aqui: preço mora na base. Cinco cuidados que evitam os erros mais caros: só o que o SDR pode dizer
   ao contato (nada de "confirmado com o cliente", "PENDENTE", nota de quem montou); nenhum campo com placeholder
   ("a definir", "R$ X"), porque o modelo completa inventando; linguagem natural, nunca seta nem símbolo; variável
   sempre `{chave}`; nunca descreva capacidade que o SDR não tem (agendar, mandar arquivo).
3. Monte a **base de conhecimento**: uma pergunta frequente por assunto (preço, prazo, forma de pagamento, endereço,
   horário, links), com a resposta exata. Tabela ou catálogo em PDF com texto entra pelo envio de PDF. Todo preço e
   todo link que o SDR puder citar precisa estar escrito ali, exatamente: a conferência barra o resto.
4. Na tela Configurações > Agente SDR: provedor e chave (a pessoa cola a chave; nunca peça a chave no chat), nome de
   quem atende, instruções, perguntas antes de encaminhar, teto diário, **modo Teste** com o número da pessoa em "Números de teste". Ligue.
5. Peça à pessoa para conversar pelo WhatsApp como se fosse um cliente: perguntar preço, pedir link, pedir uma pessoa.
   Confira em Conversas: respostas curtas, preço só da base, passagem para a equipe quando pediu.
6. Ajuste as instruções pelo que viu e repita o teste com os mesmos casos, anotando o que consertou e o que quebrou
   (`AGENTS.md`, regra 17). Só então a pessoa muda para **Real**.

Resposta barrada pela conferência aparece como tarefa "Continuar atendimento no WhatsApp" com o motivo: se a
informação estiver certa, ela entra na base.
