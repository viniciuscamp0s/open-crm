"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

// Recarrega os dados da tela a cada poucos segundos enquanto ela está visível (mensagens novas aparecem
// sem a pessoa apertar F5). Sem aba aberta, não consulta nada.
export function Atualizador({ segundos = 5 }: { segundos?: number }) {
  const router = useRouter();
  useEffect(() => {
    const id = setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, segundos * 1000);
    return () => clearInterval(id);
  }, [router, segundos]);
  return null;
}
