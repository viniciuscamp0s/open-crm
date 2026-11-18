import Link from "next/link";

export function Paginacao({
  base,
  termo,
  pagina,
  temMais,
}: {
  base: string;
  termo: string;
  pagina: number;
  temMais: boolean;
}) {
  if (pagina === 1 && !temMais) return null;
  const href = (p: number) =>
    `${base}?${new URLSearchParams({ ...(termo ? { q: termo } : {}), pagina: String(p) })}`;
  return (
    <nav className="paginacao" aria-label="Páginas">
      {pagina > 1 ? (
        <Link className="botao secundario pequeno" href={href(pagina - 1)}>
          ← Anterior
        </Link>
      ) : (
        <span />
      )}
      <span className="sutil">Página {pagina}</span>
      {temMais ? (
        <Link className="botao secundario pequeno" href={href(pagina + 1)}>
          Próxima →
        </Link>
      ) : (
        <span />
      )}
    </nav>
  );
}

export function Busca({ base, termo, placeholder }: { base: string; termo: string; placeholder: string }) {
  return (
    <form action={base} className="botoes">
      <input
        name="q"
        defaultValue={termo}
        placeholder={placeholder}
        aria-label="Buscar"
        style={{ maxWidth: 360 }}
      />
      <button type="submit" className="botao secundario">
        Buscar
      </button>
    </form>
  );
}

/** Exclusão em dois passos (abre e confirma): ação destrutiva nunca sai num clique só. */
export function BotaoExcluir({
  tipo,
  id,
  rotulo = "Excluir",
  acao,
}: {
  tipo: string;
  id: string;
  rotulo?: string;
  acao: (d: FormData) => Promise<void>;
}) {
  return (
    <details>
      <summary className="botao perigo pequeno">{rotulo}</summary>
      <form action={acao} className="botoes" style={{ marginTop: 8 }}>
        <input type="hidden" name="tipo" value={tipo} />
        <input type="hidden" name="id" value={id} />
        <span className="sutil">Não dá para desfazer.</span>
        <button type="submit" className="botao perigo pequeno">
          Confirmar exclusão
        </button>
      </form>
    </details>
  );
}
