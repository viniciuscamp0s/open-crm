import type { NextConfig } from "next";

// standalone (só no Dockerfile, NEXT_STANDALONE=1): a imagem leva só o necessário para rodar. Fora do Docker,
// o build normal roda com `npm start`.
// serverExternalPackages: o PGlite carrega WASM em tempo de execução e não pode ser empacotado.
const config: NextConfig = {
  output: process.env.NEXT_STANDALONE === "1" ? "standalone" : undefined,
  poweredByHeader: false,
  serverExternalPackages: ["@electric-sql/pglite", "pg"],
  experimental: {
    serverActions: { bodySizeLimit: "3mb" },
  },
};

export default config;
