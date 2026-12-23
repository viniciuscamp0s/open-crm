import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { corDoTextoSobre, MARCA_PADRAO, type Marca } from "@/lib/marca";
import { marcaAtual } from "@/server/instalacao";
import { log } from "@/server/log";
import "./globals.css";
import "./kanban.css";

// A marca vem do banco a cada requisição (muda na tela de configurações, sem rebuild).
export const dynamic = "force-dynamic";

async function marcaSegura(): Promise<Marca> {
  try {
    return await marcaAtual();
  } catch (erro) {
    log.erro("layout", "marca_indisponivel", erro);
    return MARCA_PADRAO;
  }
}

export async function generateMetadata(): Promise<Metadata> {
  const marca = await marcaSegura();
  return {
    title: { default: marca.nome, template: `%s · ${marca.nome}` },
    description: "CRM de código aberto",
    applicationName: marca.nome,
  };
}

export const viewport: Viewport = { width: "device-width", initialScale: 1 };

export default async function RootLayout({ children }: { children: ReactNode }) {
  const marca = await marcaSegura();
  const estilo = { "--marca": marca.cor, "--marca-texto": corDoTextoSobre(marca.cor) } as React.CSSProperties;
  return (
    <html lang="pt-BR" style={estilo}>
      <body>{children}</body>
    </html>
  );
}
