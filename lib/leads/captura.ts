// Utilitários puros da captação de leads: sanitização, validação e preservação
// de todos os campos enviados. Sem dependência de Supabase ou de rede, para que
// as regras possam ser testadas isoladamente.

export const LIMITE_BODY_BYTES = 8_000;
export const LIMITE_CAMPO = 1_000;
export const LIMITE_EXTRAS = 30;
export const NOME_CAMPO_ISCA = "website"; // honeypot: campo oculto que humanos não preenchem

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

// Remove caracteres de controle (exceto quebras de linha e tabulação) e limita o tamanho.
export function sanitizarTexto(valor: unknown, max = LIMITE_CAMPO): string | undefined {
  if (typeof valor !== "string") return undefined;

  const limpo = valor
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .trim();

  if (limpo.length === 0) return undefined;

  return limpo.slice(0, max);
}

export function validarEmail(valor: unknown): string | undefined | null {
  // undefined: campo ausente; null: presente porém inválido; string: válido
  const texto = sanitizarTexto(valor, 254);
  if (texto === undefined) return undefined;
  return EMAIL_REGEX.test(texto) ? texto.toLowerCase() : null;
}

export function isoAgora(): string {
  return new Date().toISOString();
}

// Preserva todos os campos enviados pelo cliente que não têm coluna própria.
// Cada valor é texto limitado; campos reservados (honeypot) ficam de fora.
export function montarDadosExtras(
  corpo: Record<string, unknown>,
  camposJaMapeados: string[],
): Record<string, string> {
  const ignorados = new Set([...camposJaMapeados, NOME_CAMPO_ISCA]);
  const extras: Record<string, string> = {};
  let total = 0;

  for (const [chave, valor] of Object.entries(corpo)) {
    if (ignorados.has(chave)) continue;
    if (total >= LIMITE_EXTRAS) break;

    const texto = sanitizarTexto(
      typeof valor === "number" || typeof valor === "boolean" ? String(valor) : valor,
    );

    if (texto === undefined) continue;

    extras[chave.slice(0, 40)] = texto;
    total += 1;
  }

  return extras;
}

// Janela em que um mesmo contato não gera nova notificação à equipe.
export const JANELA_DUPLICIDADE_MS = 10 * 60_000;

export function notificacaoRecente(notificadoEm: string | null | undefined, agora = Date.now()): boolean {
  if (!notificadoEm) return false;
  const quando = Date.parse(notificadoEm);
  if (Number.isNaN(quando)) return false;
  return agora - quando < JANELA_DUPLICIDADE_MS;
}
