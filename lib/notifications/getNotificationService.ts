import { EmailNotificationService } from "./emailNotificationService";
import type { NotificationService } from "./types";

// Canal de aviso à equipe. Hoje: e-mail do Gmail empresarial (aprovado pelo
// fundador). WhatsApp via Z-API continua fora deste fluxo até ser contratado.
let service: NotificationService | null = null;

export function getNotificationService(): NotificationService {
  if (!service) {
    service = new EmailNotificationService();
  }

  return service;
}

// Destinatário dos avisos: variável do servidor. Se ausente, usa o próprio
// Gmail empresarial como destino.
export function destinatarioAvisos(): string {
  return process.env.LEAD_NOTIFICATION_EMAIL ?? process.env.GMAIL_USER ?? "";
}
