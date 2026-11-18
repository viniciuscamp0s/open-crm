import type { MetadataRoute } from "next";
import { MARCA_PADRAO } from "@/lib/marca";
import { marcaAtual } from "@/server/instalacao";

export const dynamic = "force-dynamic";

// Atalho de tela inicial com o nome e a cor da marca configurada.
export default async function manifest(): Promise<MetadataRoute.Manifest> {
  const marca = await marcaAtual().catch(() => MARCA_PADRAO);
  return {
    name: marca.nome,
    short_name: marca.nome.slice(0, 12),
    start_url: "/painel",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: marca.cor,
    icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml" }],
  };
}
