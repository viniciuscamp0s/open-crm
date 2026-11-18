// Ponto de entrada do Next no servidor: roda uma vez quando o processo sobe (server/boot.ts).
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { subir } = await import("./server/boot");
  await subir();
}
