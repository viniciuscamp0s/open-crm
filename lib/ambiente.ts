// Toda variável de ambiente que o código lê. Uma lista só: o .env.example, o docs/deploy.md e a conferência
// do boot (server/ambiente.ts) partem daqui, e tests/unidade/ambiente.test.ts reprova variável lida no
// código que não está aqui, ou que está aqui e falta no .env.example.

export type Variavel = { nome: string; producao: "obrigatoria" | "opcional"; descricao: string };

export const VARIAVEIS: Variavel[] = [
  {
    nome: "DATABASE_URL",
    producao: "obrigatoria",
    descricao:
      "Postgres 17 (postgres://usuario:senha@host:5432/banco). Vazio em desenvolvimento usa PGlite em .data/",
  },
  {
    nome: "DATABASE_POOL_MAX",
    producao: "opcional",
    descricao: "Conexões máximas por instância (padrão 10)",
  },
  {
    nome: "BETTER_AUTH_SECRET",
    producao: "obrigatoria",
    descricao: "Segredo do login, 32+ caracteres aleatórios. Também gera a chave do primeiro acesso",
  },
  {
    nome: "APP_URL",
    producao: "obrigatoria",
    descricao: "Endereço público do CRM, sem barra no fim (https://crm.suaempresa.com.br)",
  },
  {
    nome: "OPEN_CRM_SEGREDO_INTERNO",
    producao: "obrigatoria",
    descricao:
      "Segredo do cron externo (/api/interno/tick) e dos detalhes do /api/health/deep. 32+ caracteres",
  },
  {
    nome: "OPEN_CRM_CHAVE_CIFRA",
    producao: "obrigatoria",
    descricao:
      "Chave que cifra segredos de integração guardados no banco. 32+ caracteres. Trocar invalida os já guardados",
  },
  {
    nome: "OPEN_CRM_FUSO",
    producao: "opcional",
    descricao: "Fuso das agendas e dos horários (padrão America/Sao_Paulo)",
  },
  {
    nome: "OPEN_CRM_RELOGIO",
    producao: "opcional",
    descricao: "0 desliga o relógio interno que roda a fila a cada 30 s (use se tiver cron externo)",
  },
  {
    nome: "OPEN_CRM_MIGRAR_NO_BOOT",
    producao: "opcional",
    descricao: "0 desliga a migração automática ao subir (aí rode npm run db:migrar antes)",
  },
  {
    nome: "OPEN_CRM_PROXIES",
    producao: "opcional",
    descricao:
      "IPs ou faixas de proxy reverso confiável, separados por vírgula, para ler o IP real do visitante",
  },
  {
    nome: "OPEN_CRM_PGLITE",
    producao: "opcional",
    descricao: "1 permite rodar em produção sem DATABASE_URL, com PGlite em disco (só para teste)",
  },
  {
    nome: "PGLITE_DIR",
    producao: "opcional",
    descricao: "Pasta do PGlite em desenvolvimento (padrão .data/pglite)",
  },
  {
    nome: "EVOLUTION_URL",
    producao: "opcional",
    descricao:
      "Endereço da Evolution API que conecta o WhatsApp (http://evolution:8080 no docker-compose). Vazio desliga o WhatsApp",
  },
  {
    nome: "EVOLUTION_API_KEY",
    producao: "opcional",
    descricao: "Chave global da Evolution API (AUTHENTICATION_API_KEY dela). Obrigatória quando EVOLUTION_URL existe",
  },
  {
    nome: "OPEN_CRM_WEBHOOK_URL",
    producao: "opcional",
    descricao:
      "Endereço que a Evolution usa para avisar o CRM (padrão APP_URL). Use http://app:3000 quando os dois rodam no mesmo docker-compose",
  },
  {
    nome: "OPEN_CRM_WEBHOOK_REDE_INTERNA",
    producao: "opcional",
    descricao:
      "1 libera webhook de saída para http e endereço interno (n8n na mesma máquina ou rede). Deixe vazio se o destino é público",
  },
  {
    nome: "META_APP_SECRET",
    producao: "opcional",
    descricao: "Segredo do app da Meta. Obrigatório para receber cadastros e conferir a assinatura do webhook",
  },
  {
    nome: "META_VERIFY_TOKEN",
    producao: "opcional",
    descricao: "Token de verificação do webhook da Meta, com pelo menos 16 caracteres",
  },
  {
    nome: "META_GRAPH_VERSAO",
    producao: "opcional",
    descricao: "Versão da Graph API usada no cadastro da Meta (padrão v24.0)",
  },
  { nome: "LOG_NIVEL", producao: "opcional", descricao: "debug, info, aviso ou erro (padrão info)" },
];

/** Variáveis que o código lê mas que são do ambiente de execução, não de quem instala. */
export const VARIAVEIS_DO_AMBIENTE = [
  "NODE_ENV",
  "NEXT_STANDALONE",
  "VITEST",
  "NEXT_RUNTIME",
  "VITEST_MAX_WORKERS",
  "VITEST_TIMEOUT_MS",
];

/** Variáveis do .env.example que só o docker-compose.yml lê (o código do app não). */
export const VARIAVEIS_DO_DOCKER = ["POSTGRES_PASSWORD"];

export type Problema = { variavel: string; causa: string; solucao: string };

/** Confere o ambiente de produção. Puro: recebe o objeto de variáveis. */
export function conferirAmbiente(env: Record<string, string | undefined>): Problema[] {
  const problemas: Problema[] = [];
  const longo = (nome: string, minimo = 32) => {
    const v = env[nome];
    if (!v)
      problemas.push({
        variavel: nome,
        causa: "vazia",
        solucao: `Defina ${nome} no .env (gere com: openssl rand -base64 48)`,
      });
    else if (v.length < minimo)
      problemas.push({
        variavel: nome,
        causa: `tem menos de ${minimo} caracteres`,
        solucao: "Gere um valor maior: openssl rand -base64 48",
      });
  };
  if (!env.DATABASE_URL && env.OPEN_CRM_PGLITE !== "1") {
    problemas.push({
      variavel: "DATABASE_URL",
      causa: "vazia",
      solucao: "Aponte para o Postgres: postgres://usuario:senha@host:5432/banco",
    });
  } else if (env.DATABASE_URL && !/^postgres(ql)?:\/\//.test(env.DATABASE_URL)) {
    problemas.push({
      variavel: "DATABASE_URL",
      causa: "não começa com postgres://",
      solucao: "Copie a string de conexão do seu Postgres (formato URI)",
    });
  } else if (env.DATABASE_URL?.includes("[YOUR-PASSWORD]")) {
    problemas.push({
      variavel: "DATABASE_URL",
      causa: "ainda tem o texto [YOUR-PASSWORD]",
      solucao: "Troque pelo valor real da senha do banco",
    });
  }
  longo("BETTER_AUTH_SECRET");
  longo("OPEN_CRM_SEGREDO_INTERNO");
  longo("OPEN_CRM_CHAVE_CIFRA");
  if (!env.APP_URL)
    problemas.push({
      variavel: "APP_URL",
      causa: "vazia",
      solucao: "Defina o endereço público, ex.: https://crm.suaempresa.com.br",
    });
  else if (!/^https?:\/\/[^/]+$/.test(env.APP_URL))
    problemas.push({
      variavel: "APP_URL",
      causa: "formato inválido",
      solucao: "Use só protocolo e domínio, sem barra no fim",
    });
  if (env.EVOLUTION_URL && !/^https?:\/\/[^/]+/.test(env.EVOLUTION_URL))
    problemas.push({
      variavel: "EVOLUTION_URL",
      causa: "formato inválido",
      solucao: "Use o endereço completo, ex.: http://evolution:8080",
    });
  if (env.EVOLUTION_URL && !env.EVOLUTION_API_KEY)
    problemas.push({
      variavel: "EVOLUTION_API_KEY",
      causa: "vazia com EVOLUTION_URL definida",
      solucao: "Copie a AUTHENTICATION_API_KEY da Evolution para EVOLUTION_API_KEY",
    });
  if (env.META_VERIFY_TOKEN && env.META_VERIFY_TOKEN.length < 16)
    problemas.push({
      variavel: "META_VERIFY_TOKEN",
      causa: "tem menos de 16 caracteres",
      solucao: "Gere um valor aleatório com pelo menos 16 caracteres",
    });
  if (env.META_GRAPH_VERSAO && !/^v\d+\.\d+$/.test(env.META_GRAPH_VERSAO))
    problemas.push({
      variavel: "META_GRAPH_VERSAO",
      causa: "formato inválido",
      solucao: "Use o formato v24.0",
    });
  const iguais = ["BETTER_AUTH_SECRET", "OPEN_CRM_SEGREDO_INTERNO", "OPEN_CRM_CHAVE_CIFRA"].filter(
    (n, i, l) => env[n] && l.some((o, j) => j !== i && env[o] === env[n]),
  );
  if (iguais.length)
    problemas.push({
      variavel: iguais.join(", "),
      causa: "valores repetidos",
      solucao: "Cada segredo precisa de um valor diferente",
    });
  return problemas;
}
