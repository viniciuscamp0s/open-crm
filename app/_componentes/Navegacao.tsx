"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export type ItemNav = { href: string; rotulo: string };

export function Navegacao({ itens }: { itens: ItemNav[] }) {
  const caminho = usePathname();
  return (
    <nav className="nav" aria-label="Principal">
      {itens.map((item) => (
        <Link
          key={item.href}
          href={item.href}
          aria-current={caminho.startsWith(item.href) ? "page" : undefined}
        >
          {item.rotulo}
        </Link>
      ))}
    </nav>
  );
}
