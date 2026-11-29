import { createClient, type SupabaseClient } from "@supabase/supabase-js";

// Cliente Supabase exclusivo do servidor (usado só em rotas de API).
// Exige SUPABASE_SERVICE_ROLE_KEY: sem prefixo NEXT_PUBLIC_, nunca enviada ao
// browser. Não há fallback para a chave anon: ela é pública e, com a tabela
// `leads` sem RLS, daria leitura de todos os leads a qualquer visitante.
let client: SupabaseClient | null = null;

// Verifica a configuração sem expor valores. As rotas usam antes de tocar em dados.
export function supabaseServidorConfigurado(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY,
  );
}

export function getSupabaseServerClient(): SupabaseClient {
  if (client) return client;

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !key) {
    throw new Error(
      "Supabase não configurado no servidor: defina NEXT_PUBLIC_SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY.",
    );
  }

  client = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  return client;
}
