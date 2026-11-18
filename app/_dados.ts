import "server-only";
import { notFound, redirect } from "next/navigation";
import { FUSO_PADRAO } from "@/lib/agenda";
import type { Resultado } from "@/lib/resultado";

/** Para páginas: devolve o dado, ou 404 / volta para o painel / erro com código (a página de erro mostra). */
export function exigir<T>(r: Resultado<T>): T {
  if (r.ok) return r.data;
  if (r.error.code === "nao_encontrado") notFound();
  if (r.error.code === "sem_permissao") redirect("/painel");
  throw new Error(r.error.code);
}

export function fuso(): string {
  return process.env.OPEN_CRM_FUSO || FUSO_PADRAO;
}

export function texto(valor: string | string[] | undefined): string {
  return typeof valor === "string" ? valor : "";
}
