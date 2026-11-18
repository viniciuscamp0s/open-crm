---
name: prompt-do-sdr
description: Escreve as instruções e a base de conhecimento do agente SDR do OPEN-CRM a partir do negócio da pessoa, liga em modo teste e confere as respostas. Use quando pedirem para configurar, treinar ou ajustar o SDR de IA do WhatsApp.
---

# Escrever o prompt do SDR

Referência: `docs/sdr.md`. As regras fixas (resposta curta, não inventar preço nem link, não perguntar o que o CRM já
sabe, ser honesto se perguntarem se é IA) já vêm do sistema em `lib/sdr/prompt.ts`: não repita no prompt.

1. Entreviste a pessoa, uma pergunta por vez: o que vende, para quem, região atendida, o que o SDR deve descobrir
   (ex.: nome, cidade, o que procura, prazo), quando passar para uma pessoa, tom (formal, próximo) e o nome de quem
   atende.
2. Escreva as **instruções da empresa** em frases curtas, nessa ordem: quem somos; o que oferecemos; o que descobrir
   na conversa e em que ordem; quando chamar a equipe; o que nunca dizer. Sem preços aqui: preço mora na base.
3. Monte a **base de conhecimento**: uma pergunta frequente por assunto (preço, prazo, forma de pagamento, endereço,
   horário, links), com a resposta exata. Tabela ou catálogo em PDF com texto entra pelo envio de PDF. Todo preço e
   todo link que o SDR puder citar precisa estar escrito ali, exatamente: a conferência barra o resto.
4. Na tela Configurações > Agente SDR: provedor e chave (a pessoa cola a chave; nunca peça a chave no chat), nome de
   quem atende, instruções, teto diário, **modo Teste** com o número da pessoa em "Números de teste". Ligue.
5. Peça à pessoa para conversar pelo WhatsApp como se fosse um cliente: perguntar preço, pedir link, pedir uma pessoa.
   Confira em Conversas: respostas curtas, preço só da base, passagem para a equipe quando pediu.
6. Ajuste as instruções pelo que viu e repita o teste. Só então a pessoa muda para **Real**.

Resposta barrada pela conferência aparece como tarefa "Continuar atendimento no WhatsApp" com o motivo: se a
informação estiver certa, ela entra na base.
