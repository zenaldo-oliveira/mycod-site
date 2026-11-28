import nodemailer, { type Transporter } from "nodemailer";
import type { NotificationResult, NotificationService } from "./types";

// Envio de avisos internos por SMTP do Gmail empresarial da MyCod, com senha de
// app. Credenciais existem só no servidor (variáveis sem NEXT_PUBLIC_).
// Custo: zero. Limite de envio do Gmail: aproximadamente 500 mensagens por dia
// em contas comuns e 2.000 em Google Workspace; volume de leads é muito abaixo.
const TIMEOUT_MS = 10_000;

let transporter: Transporter | null = null;

function obterTransporter(): Transporter | null {
  const usuario = process.env.GMAIL_USER;
  const senhaApp = process.env.GMAIL_APP_PASSWORD;

  if (!usuario || !senhaApp) return null;

  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: "smtp.gmail.com",
      port: 465,
      secure: true,
      auth: { user: usuario, pass: senhaApp },
      connectionTimeout: TIMEOUT_MS,
      greetingTimeout: TIMEOUT_MS,
      socketTimeout: TIMEOUT_MS,
    });
  }

  return transporter;
}

export class EmailNotificationService implements NotificationService {
  async send(recipient: string, message: string, subject?: string): Promise<NotificationResult> {
    const transport = obterTransporter();

    if (!transport || !process.env.GMAIL_USER) {
      return {
        success: false,
        channel: "email",
        error: "GMAIL_USER ou GMAIL_APP_PASSWORD não configurados.",
      };
    }

    try {
      await transport.sendMail({
        from: `"MyCod Leads" <${process.env.GMAIL_USER}>`,
        to: recipient,
        subject: subject ?? "Novo lead — MyCod",
        text: message,
      });

      return { success: true, channel: "email" };
    } catch (error) {
      return {
        success: false,
        channel: "email",
        error: error instanceof Error ? error.message : "Falha desconhecida no envio de e-mail.",
      };
    }
  }
}
