import { timingSafeEqual } from "node:crypto";
import { getSupabaseServerClient, supabaseServidorConfigurado } from "@/lib/supabase/server";
import {
  MAX_TENTATIVAS_NOTIFICACAO,
  assuntoDoAviso,
  mensagemDaLinha,
  notificarEquipe,
  registrarResultadoNotificacao,
  type LinhaLead,
} from "@/lib/leads/registro";

// Reenvia avisos de leads cuja notificação falhou (status "falhou" ou "pendente").
// Protegida por segredo de servidor (LEADS_RETRY_SECRET) enviado no cabeçalho
// Authorization: Bearer <segredo>. Sem o segredo configurado, a rota fica desligada.
const LOTE = 20;

function segredoValido(recebido: string | null, esperado: string): boolean {
  if (!recebido) return false;

  const a = Buffer.from(recebido);
  const b = Buffer.from(`Bearer ${esperado}`);

  return a.length === b.length && timingSafeEqual(a, b);
}

export async function POST(req: Request) {
  const esperado = process.env.LEADS_RETRY_SECRET;

  if (!esperado) {
    return Response.json({ error: "Reenvio não configurado" }, { status: 503 });
  }

  if (!supabaseServidorConfigurado()) {
    return Response.json({ error: "Reenvio indisponível: banco não configurado" }, { status: 503 });
  }

  if (!segredoValido(req.headers.get("authorization"), esperado)) {
    return Response.json({ error: "Não autorizado" }, { status: 401 });
  }

  try {
    const { data, error } = await getSupabaseServerClient()
      .from("leads")
      .select("*")
      .in("notificacao_status", ["pendente", "falhou"])
      .lt("notificacao_tentativas", MAX_TENTATIVAS_NOTIFICACAO)
      .order("criado_em", { ascending: true })
      .limit(LOTE);

    if (error) throw error;

    const linhas = (data ?? []) as LinhaLead[];
    let enviados = 0;

    for (const linha of linhas) {
      const resultado = await notificarEquipe(
        mensagemDaLinha(linha, "Reenvio automático de aviso que havia falhado."),
        assuntoDoAviso(linha.nome),
      );

      await registrarResultadoNotificacao(linha.id, linha.notificacao_tentativas ?? 0, resultado);
      if (resultado.success) enviados += 1;
    }

    return Response.json({ processados: linhas.length, enviados, falhas: linhas.length - enviados });
  } catch (error) {
    console.error("Erro no reenvio de avisos:", error);
    return Response.json({ error: "Erro ao reenviar" }, { status: 500 });
  }
}
