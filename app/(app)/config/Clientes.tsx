"use client";

import { useActionState, useState } from "react";
import type { EstadoForm } from "@/app/_acoes";
import { acaoConvidar } from "./actions";

// Peças de cliente da tela de configurações: logo lida no navegador e link de convite mostrado uma vez.

export function EntradaLogo() {
  const [logo, setLogo] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  return (
    <label>
      Logo (PNG, JPG ou WEBP, até 256 KB)
      <input
        type="file"
        accept="image/png,image/jpeg,image/webp"
        onChange={(e) => {
          const arquivo = e.target.files?.[0];
          setErro(null);
          if (!arquivo) return setLogo("");
          if (arquivo.size > 256 * 1024) return setErro("A imagem passa de 256 KB.");
          const leitor = new FileReader();
          leitor.onload = () => setLogo(String(leitor.result));
          leitor.readAsDataURL(arquivo);
        }}
      />
      <input type="hidden" name="logo" value={logo} />
      {erro && <span className="aviso erro">{erro}</span>}
      {logo && (
        <img src={logo} alt="Prévia da logo" style={{ maxHeight: 40, maxWidth: 160, objectFit: "contain" }} />
      )}
    </label>
  );
}

export function NovoConvite({ base, podeAdmin }: { base: string; podeAdmin: boolean }) {
  const [estado, despachar, pendente] = useActionState(acaoConvidar, {} as EstadoForm);
  const token = (estado.dados as { token?: string } | undefined)?.token;
  return (
    <form action={despachar} className="form">
      <div className="botoes">
        <select name="papel" defaultValue="membro" aria-label="Papel do convidado" style={{ maxWidth: 200 }}>
          <option value="membro">Membro</option>
          {podeAdmin && <option value="admin">Admin</option>}
        </select>
        <button type="submit" className="botao" disabled={pendente}>
          Gerar link de convite
        </button>
      </div>
      {estado.erro && <p className="aviso erro">{estado.erro.message}</p>}
      {token && (
        <div className="aviso ok pilha" style={{ gap: 6 }}>
          <span>Envie este link à pessoa. Ele vale 7 dias, para uma pessoa só, e não aparece de novo:</span>
          <span className="copiavel">{`${base}/convite/${token}`}</span>
        </div>
      )}
    </form>
  );
}
