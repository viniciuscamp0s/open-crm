// CSV puro (RFC 4180): aspas, aspas dobradas, quebra de linha dentro de aspas, BOM e separador ";" ou ",".
// Roda no navegador (pré-visualização da importação) e no servidor (importação de verdade).

export type TabelaCsv = { cabecalho: string[]; linhas: string[][]; separador: ";" | "," };

export function detectarSeparador(texto: string): ";" | "," {
  const primeira = texto.split(/\r?\n/, 1)[0] ?? "";
  let pontoEVirgula = 0;
  let virgula = 0;
  let dentroDeAspas = false;
  for (const c of primeira) {
    if (c === '"') dentroDeAspas = !dentroDeAspas;
    else if (!dentroDeAspas && c === ";") pontoEVirgula++;
    else if (!dentroDeAspas && c === ",") virgula++;
  }
  return pontoEVirgula >= virgula && pontoEVirgula > 0 ? ";" : ",";
}

export function lerCsv(textoBruto: string): TabelaCsv {
  const texto = textoBruto.replace(/^﻿/, "");
  const separador = detectarSeparador(texto);
  const registros: string[][] = [];
  let campo = "";
  let registro: string[] = [];
  let dentroDeAspas = false;
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i];
    if (dentroDeAspas) {
      if (c === '"' && texto[i + 1] === '"') {
        campo += '"';
        i++;
      } else if (c === '"') {
        dentroDeAspas = false;
      } else {
        campo += c;
      }
      continue;
    }
    if (c === '"' && campo === "") dentroDeAspas = true;
    else if (c === separador) {
      registro.push(campo);
      campo = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && texto[i + 1] === "\n") i++;
      registro.push(campo);
      registros.push(registro);
      registro = [];
      campo = "";
    } else {
      campo += c;
    }
  }
  if (campo !== "" || registro.length > 0) {
    registro.push(campo);
    registros.push(registro);
  }
  const naoVazios = registros.filter((r) => r.some((valor) => valor.trim() !== ""));
  const [cabecalho = [], ...linhas] = naoVazios;
  return { cabecalho: cabecalho.map((c) => c.trim()), linhas, separador };
}

// Célula que começa com = + - @ (ou tab/CR) vira fórmula no Excel e no Sheets. Um apóstrofo na frente
// faz a planilha mostrar o texto como texto (proteção contra injeção de fórmula na exportação).
function protegerFormula(valor: string): string {
  return /^[=+\-@\t\r]/.test(valor) ? `'${valor}` : valor;
}

function celula(valor: unknown, separador: string): string {
  if (valor === null || valor === undefined) return "";
  const texto = protegerFormula(valor instanceof Date ? valor.toISOString() : String(valor));
  return /["\r\n]/.test(texto) || texto.includes(separador) ? `"${texto.replace(/"/g, '""')}"` : texto;
}

/** CSV com BOM e ";" (abre certo no Excel em português). */
export function escreverCsv(cabecalho: string[], linhas: unknown[][], separador: ";" | "," = ";"): string {
  const corpo = [cabecalho, ...linhas].map((linha) => linha.map((v) => celula(v, separador)).join(separador));
  return `﻿${corpo.join("\r\n")}\r\n`;
}
