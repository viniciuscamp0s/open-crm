import type { SVGProps } from "react";

type Props = SVGProps<SVGSVGElement>;

function Icone({ children, ...props }: Props & { children: React.ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="20"
      height="20"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      aria-hidden="true"
      {...props}
    >
      {children}
    </svg>
  );
}

export function IconeChat(props: Props) {
  return (
    <Icone {...props}>
      <path d="M4 5h16v11H9l-5 4V5Z" />
      <path d="M8 9h8M8 12h5" />
    </Icone>
  );
}

export function IconeFunil(props: Props) {
  return (
    <Icone {...props}>
      <path d="M3 5h18l-7 8v5l-4 2v-7L3 5Z" />
    </Icone>
  );
}

export function IconeEtiqueta(props: Props) {
  return (
    <Icone {...props}>
      <path d="M3 12V5h7l10 10-7 7L3 12Z" />
      <circle cx="7.5" cy="8.5" r="1" />
    </Icone>
  );
}

export function IconeFechar(props: Props) {
  return (
    <Icone {...props}>
      <path d="m6 6 12 12M18 6 6 18" />
    </Icone>
  );
}

export function IconeAnterior(props: Props) {
  return (
    <Icone {...props}>
      <path d="m15 18-6-6 6-6" />
    </Icone>
  );
}

export function IconeProximo(props: Props) {
  return (
    <Icone {...props}>
      <path d="m9 18 6-6-6-6" />
    </Icone>
  );
}

export function IconeFiltros(props: Props) {
  return (
    <Icone {...props}>
      <path d="M4 6h16M7 12h10M10 18h4" />
    </Icone>
  );
}
