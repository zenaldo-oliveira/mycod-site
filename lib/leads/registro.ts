import { getSupabaseServerClient } from "@/lib/supabase/server";
import { destinatarioAvisos, getNotificationService } from "@/lib/notifications/getNotificationService";
import type { NotificationResult } from "@/lib/notifications/types";
import {
  buildLeadNotificationMessage,
  type LeadNotificationData,
} from "@/lib/whatsapp/buildLeadNotificationMessage";
import { isValidQualificationStatus, type QualificationStatus } from "@/lib/leads/scoring";
import { isoAgora } from "@/lib/leads/captura";

// Número máximo de reenvios automáticos ou manuais de um aviso que falhou.
export const MAX_TENTATIVAS_NOTIFICACAO = 5;

export type StatusNotificacao = "pendente" | "enviado" | "falhou" | "ignorado";

export type LinhaLead = {
  id: string | number;
  nome: string;
  whatsapp: string;
  email?: string | null;
  interesse?: string | null;
  empresa?: string | null;
  segmento?: string | null;
  necessidade?: string | null;
  projeto_tipo?: string | null;
  urgencia?: string | null;
  orcamento?: string | null;
  score?: number | null;
  status_qualificacao?: string | null;
  origem?: string | null;
  dados_extras?: Record<string, string> | null;
  notificacao_tentativas?: number | null;
  notificado_em?: string | null;
};

export function assuntoDoAviso(nome: string, aviso?: string): string {
  return aviso ? `[ATENÇÃO] Lead: ${nome}` : `Novo lead: ${nome}`;
}

// Monta o texto do aviso a partir de uma linha já salva (usado também no reenvio).
export function mensagemDaLinha(linha: LinhaLead, aviso?: string): string {
  const status = isValidQualificationStatus(linha.status_qualificacao)
    ? (linha.status_qualificacao as QualificationStatus)
    : undefined;

  const dados: LeadNotificationData = {
    nome: linha.nome,
    whatsapp: linha.whatsapp,
    email: linha.email ?? undefined,
    empresa: linha.empresa ?? undefined,
    segmento: linha.segmento ?? undefined,
    interesse: linha.interesse ?? undefined,
    necessidade: linha.necessidade ?? undefined,
    projectType: linha.projeto_tipo ?? undefined,
    urgency: linha.urgencia ?? undefined,
    budget: linha.orcamento ?? undefined,
    score: typeof linha.score === "number" ? linha.score : undefined,
    status,
    origin: linha.origem ?? "Portfólio",
    leadId: linha.id,
    extras: linha.dados_extras ?? undefined,
    aviso,
  };

  return buildLeadNotificationMessage(dados);
}

export async function notificarEquipe(mensagem: string, assunto: string): Promise<NotificationResult> {
  const destino = destinatarioAvisos();

  if (!destino) {
    return {
      success: false,
      channel: "email",
      error: "LEAD_NOTIFICATION_EMAIL e GMAIL_USER não configurados.",
    };
  }

  try {
    return await getNotificationService().send(destino, mensagem, assunto);
  } catch (error) {
    return {
      success: false,
      channel: "email",
      error: error instanceof Error ? error.message : "Erro inesperado no envio.",
    };
  }
}

// Grava o resultado do aviso na linha do lead. Nunca lança: falha aqui só é
// registrada no log, porque o lead já está salvo.
export async function registrarResultadoNotificacao(
  leadId: string | number,
  tentativasAnteriores: number,
  resultado: NotificationResult,
): Promise<void> {
  try {
    const { error } = await getSupabaseServerClient()
      .from("leads")
      .update({
        notificacao_status: resultado.success ? "enviado" : "falhou",
        notificacao_erro: resultado.success ? null : (resultado.error ?? "Erro desconhecido").slice(0, 500),
        notificacao_tentativas: tentativasAnteriores + 1,
        notificado_em: resultado.success ? isoAgora() : null,
      })
      .eq("id", leadId);

    if (error) {
      console.error("Não foi possível registrar o resultado da notificação:", error);
    }
  } catch (error) {
    console.error("Erro ao registrar resultado da notificação:", error);
  }
}

export async function marcarNotificacaoIgnorada(leadId: string | number): Promise<void> {
  try {
    await getSupabaseServerClient()
      .from("leads")
      .update({ notificacao_status: "ignorado" as StatusNotificacao })
      .eq("id", leadId);
  } catch (error) {
    console.error("Não foi possível marcar a notificação como ignorada:", error);
  }
}
