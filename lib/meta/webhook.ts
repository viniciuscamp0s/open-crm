export type NotificacaoMeta = { pageId: string; leadgenId: string; formId: string | null; criadoEm: Date };

const ID = /^[0-9]{5,30}$/;
const objeto = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

export function lerNotificacao(json: unknown): NotificacaoMeta[] {
  if (!objeto(json) || json.object !== "page" || !Array.isArray(json.entry)) return [];
  const itens: NotificacaoMeta[] = [];
  for (const entrada of json.entry) {
    if (!objeto(entrada) || !Array.isArray(entrada.changes)) continue;
    for (const mudanca of entrada.changes) {
      if (itens.length >= 100) return itens;
      if (!objeto(mudanca) || mudanca.field !== "leadgen" || !objeto(mudanca.value)) continue;
      const v = mudanca.value;
      const pageId = typeof v.page_id === "string" ? v.page_id : typeof entrada.id === "string" ? entrada.id : "";
      const leadgenId = typeof v.leadgen_id === "string" ? v.leadgen_id : "";
      const formId = typeof v.form_id === "string" && ID.test(v.form_id) ? v.form_id : null;
      const segundos = typeof v.created_time === "number" ? v.created_time : Number(v.created_time);
      if (!ID.test(pageId) || !ID.test(leadgenId) || !Number.isFinite(segundos) || segundos <= 0) continue;
      itens.push({ pageId, leadgenId, formId, criadoEm: new Date(segundos * 1000) });
    }
  }
  return itens;
}
