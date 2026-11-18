import type { NextConfig } from "next";

// standalone (só no Dockerfile, NEXT_STANDALONE=1): a imagem leva só o necessário para rodar. Fora do Docker,
// o build normal roda com `npm start`.
// serverExternalPackages: o PGlite carrega WASM em tempo de execução e não pode ser empacotado.
// bodySizeLimit: o maior envio de tela é o PDF da base do SDR (5 MB, server/sdr/config.ts).
const config: NextConfig = {
  output: process.env.NEXT_STANDALONE === "1" ? "standalone" : undefined,
  poweredByHeader: false,
  serverExternalPackages: ["@electric-sql/pglite", "pg", "unpdf"],
  experimental: {
    serverActions: { bodySizeLimit: "6mb" },
  },
  // Nenhuma página pode ser emoldurada por outro site (clickjacking), o navegador não adivinha tipo de arquivo
  // e o endereço (que pode ter token de convite ou de entrada) nunca vai no Referer para outro site.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "no-referrer" },
        ],
      },
    ];
  },
};

export default config;
