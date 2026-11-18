import "server-only";

// Corpo de requisição lido com teto: nunca carrega na memória mais que `teto` bytes, mesmo que o
// cabeçalho content-length minta. null = passou do teto (responda 413).
export async function lerCorpo(request: Request, teto: number): Promise<string | null> {
  if (Number(request.headers.get("content-length")) > teto) return null;
  const leitor = request.body?.getReader();
  if (!leitor) return "";
  const partes: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await leitor.read();
    if (done) break;
    total += value.byteLength;
    if (total > teto) {
      await leitor.cancel();
      return null;
    }
    partes.push(value);
  }
  return Buffer.concat(partes).toString("utf8");
}
