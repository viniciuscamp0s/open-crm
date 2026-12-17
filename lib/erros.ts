// Códigos de erro estáveis: o que a tela, a API e o log usam. Lista fechada; cada código tem linha em
// docs/erros.md (tests/unidade/documentacao.test.ts confere). Código novo entra aqui e no doc juntos.
// A mensagem é para a pessoa que usa o CRM: curta, sem termo técnico e sem dado do banco.

export const MENSAGENS = {
  nao_autenticado: "Sua sessão terminou. Entre de novo.",
  login_invalido: "E-mail ou senha incorretos.",
  muitas_tentativas: "Muitas tentativas de entrar. Espere alguns minutos e tente de novo.",
  sem_permissao: "Seu papel neste espaço não permite essa ação.",
  sem_espaco: "Você ainda não participa de nenhum espaço de trabalho.",
  dados_invalidos: "Alguns campos estão inválidos. Confira e tente de novo.",
  nao_encontrado: "Não encontramos esse registro. Ele pode ter sido apagado.",
  conflito: "Já existe um registro com esses dados.",
  telefone_em_uso: "Já existe um contato com esse telefone.",
  telefone_invalido: "Telefone inválido. Use DDD e número, por exemplo (11) 98888-7777.",
  campos_obrigatorios: "Preencha os campos obrigatórios desta etapa antes de continuar.",
  motivo_obrigatorio: "Diga o motivo da perda.",
  negocio_fechado: "Este negócio já está fechado. Reabra antes de mudar a etapa.",
  etapa_com_negocios: "Esta etapa ainda tem negócios. Escolha para onde eles vão antes de excluir.",
  ultima_etapa: "O funil precisa de pelo menos uma etapa.",
  funil_padrao: "O funil padrão não pode ser excluído. Marque outro como padrão antes.",
  funil_com_negocios: "Este funil ainda tem negócios. Mova-os antes de excluir.",
  campo_chave_em_uso: "Já existe um campo com essa chave.",
  convite_invalido: "Este convite não vale mais. Peça um novo link a quem convidou.",
  email_em_uso: "Já existe uma conta com esse e-mail. Entre com ela e abra o convite de novo.",
  primeiro_acesso_fechado: "O primeiro acesso já foi feito nesta instalação. Entre com sua conta.",
  chave_primeiro_acesso_invalida: "Chave do primeiro acesso incorreta. Ela aparece no log do servidor.",
  dono_unico: "O espaço precisa de um dono. Passe o papel de dono a outra pessoa antes.",
  importacao_vazia: "A planilha não tem linhas para importar.",
  importacao_grande: "A planilha passa do limite de linhas. Divida em arquivos menores.",
  arquivo_grande: "O arquivo passa do tamanho permitido.",
  logo_invalida: "Use uma imagem PNG, JPG ou WEBP de até 256 KB.",
  whatsapp_nao_configurado: "O WhatsApp não está configurado nesta instalação. Veja docs/canais.md.",
  whatsapp_desconectado: "O WhatsApp deste espaço não está conectado. Conecte em Configurações > WhatsApp.",
  whatsapp_indisponivel: "O WhatsApp não respondeu agora. Tente de novo em instantes.",
  destino_invalido: "Este endereço não recebe mensagens do CRM (grupo, lista ou canal).",
  conversa_encerrada: "Este contato pediu para não receber mais mensagens.",
  mensagem_vazia: "Escreva a mensagem antes de enviar.",
  pdf_invalido: "Não conseguimos ler o texto deste PDF. Use um PDF com texto (não digitalizado) de até 5 MB.",
  passos_invalidos: "Confira os passos: cada espera vai de 5 minutos a 30 dias e cada texto tem até 1.000 caracteres.",
  automacao_invalida: "A automação aponta para uma etapa, pessoa ou webhook que não existe neste espaço.",
  muitas_requisicoes: "Muitas requisições em pouco tempo. Espere um minuto e tente de novo.",
  url_webhook_invalida: "Use um endereço https público. Endereço interno só com OPEN_CRM_WEBHOOK_REDE_INTERNA=1.",
  lead_sem_contato: "Mande pelo menos um telefone ou um e-mail válido.",
  meta_token_invalido: "O token da página da Meta não é válido.",
  meta_pagina_em_uso: "Esta página da Meta já pertence a outro espaço.",
  meta_frases_invalidas: "Use de uma a três frases válidas para abrir a conversa.",
  meta_nao_configurada: "O cadastro da Meta não está configurado nesta instalação.",
  falha_interna: "Algo deu errado do nosso lado. Tente de novo; se repetir, veja o log do servidor.",
} as const;

export type CodigoErro = keyof typeof MENSAGENS;

export const CODIGOS_DE_ERRO = Object.keys(MENSAGENS) as CodigoErro[];

export function mensagemDe(codigo: string): string {
  return codigo in MENSAGENS ? MENSAGENS[codigo as CodigoErro] : MENSAGENS.falha_interna;
}
