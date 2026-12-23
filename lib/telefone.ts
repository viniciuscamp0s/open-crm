// Telefone guardado só com dígitos e o código do país, na forma que o WhatsApp usa. Assim
// "(11) 98888-7777", "11 8888-7777" e "+55 11 98888-7777" são o mesmo contato.
// Número brasileiro: o 55 entra quando falta e o celular antigo de 8 dígitos ganha o 9.
// Número de outro país só é aceito com "+" (ou "00") na frente e fica como veio.

const BRASIL = "55";

export function normalizarTelefone(entrada: string): string | null {
  const bruto = entrada.trim();
  let digitos = bruto.replace(/\D/g, "");
  let internacional = bruto.startsWith("+");
  if (digitos.startsWith("00")) {
    digitos = digitos.slice(2);
    internacional = true;
  }
  if (digitos.length < 10 || digitos.length > 15) return null;
  if (internacional && !digitos.startsWith(BRASIL)) return digitos;

  let nacional: string;
  if (digitos.startsWith(BRASIL) && (digitos.length === 12 || digitos.length === 13)) {
    nacional = digitos.slice(BRASIL.length);
  } else if (digitos.length === 10 || digitos.length === 11) {
    nacional = digitos;
  } else {
    return null;
  }
  const ddd = nacional.slice(0, 2);
  let assinante = nacional.slice(2);
  if (!/^[1-9][1-9]$/.test(ddd)) return null;
  if (!/^[2-9]/.test(assinante)) return null;
  if (assinante.length === 9 && !assinante.startsWith("9")) return null;
  if (assinante.length === 8 && /^[6-9]/.test(assinante)) assinante = `9${assinante}`;
  return `${BRASIL}${ddd}${assinante}`;
}

/** Para a tela: "5511988887777" → "+55 (11) 98888-7777". Outros países: "+" e os dígitos. */
export function formatarTelefone(digitos: string | null | undefined): string {
  if (!digitos) return "";
  const br = /^55(\d{2})(\d{4,5})(\d{4})$/.exec(digitos);
  if (br) return `+55 (${br[1]}) ${br[2]}-${br[3]}`;
  return `+${digitos}`;
}

/**
 * Números que um termo de busca pode significar, para procurar como pedaço ("4321", "(11) 8888-7777").
 * Só quando o termo é um número (letra no meio não é telefone) com 3 dígitos ou mais. O celular pode estar
 * guardado com ou sem o 9 (o WhatsApp ainda usa endereços antigos): os dois formatos entram.
 */
export function numerosDaBusca(termo: string): string[] {
  if (!/^[\d\s()+.-]+$/.test(termo)) return [];
  const digitos = termo.replace(/\D/g, "");
  if (digitos.length < 3) return [];
  const numeros = new Set([digitos]);
  const completo = normalizarTelefone(termo);
  if (completo) {
    numeros.add(completo);
    const celular = /^(55\d{2})9(\d{8})$/.exec(completo);
    if (celular) numeros.add(`${celular[1]}${celular[2]}`);
  }
  return [...numeros];
}
