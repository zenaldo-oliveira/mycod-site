import { getSupabaseServerClient, supabaseServidorConfigurado } from "@/lib/supabase/server";
import {
  computeQualificationScore,
  classifyQualification,
  isValidQualificationStatus,
  isValidQualificationScore,
  type QualificationStatus,
} from "@/lib/leads/scoring";
import { normalizeWhatsapp } from "@/lib/leads/normalizeWhatsapp";
import {
  LIMITE_BODY_BYTES,
  NOME_CAMPO_ISCA,
  isoAgora,
  montarDadosExtras,
  notificacaoRecente,
  sanitizarTexto,
  validarEmail,
} from "@/lib/leads/captura";
import {
  assuntoDoAviso,
  mensagemDaLinha,
  notificarEquipe,
  registrarResultadoNotificacao,
  marcarNotificacaoIgnorada,
} from "@/lib/leads/registro";

const MAX_FIELD_LENGTH = 200;

// Rate limit em memória, por instância. Protege de rajadas simples, mas não é
// global em serverless: cada instância tem o próprio contador (ver relatório).
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 5;
const requestTimestamps = new Map<string, number[]>();

const ORIGEM_CONTATO = "Portfólio — Formulário de Contato";
const ORIGEM_IA = "Portfólio — MyCod AI";

function getClientIp(req: Request) {
  const forwardedFor = req.headers.get("x-forwarded-for");

  if (forwardedFor) {
    return forwardedFor.split(",")[0].trim();
  }

  return req.headers.get("x-real-ip") ?? "unknown";
}

function isRateLimited(ip: string) {
  const now = Date.now();
  const recent = (requestTimestamps.get(ip) ?? []).filter(
    (timestamp) => now - timestamp < RATE_LIMIT_WINDOW_MS,
  );

  if (recent.length >= RATE_LIMIT_MAX_REQUESTS) {
    requestTimestamps.set(ip, recent);
    return true;
  }

  recent.push(now);
  requestTimestamps.set(ip, recent);
  return false;
}

function optionalString(value: unknown, maxLength = MAX_FIELD_LENGTH) {
  return sanitizarTexto(value, maxLength);
}

type Existente = {
  id: string | number;
  notificado_em: string | null;
  notificacao_tentativas: number | null;
  dados_extras: Record<string, string> | null;
};

// Deduplicação persistente: a mesma pessoa (mesmo WhatsApp normalizado) não gera
// segunda linha. Lança erro se o banco falhar, para o chamador decidir.
async function buscarPorWhatsapp(whatsapp: string): Promise<Existente | null> {
  const { data, error } = await getSupabaseServerClient()
    .from("leads")
    .select("id, notificado_em, notificacao_tentativas, dados_extras")
    .eq("whatsapp", whatsapp)
    .order("criado_em", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) throw error;

  return (data as Existente | null) ?? null;
}

type DadosLead = {
  nome: string;
  whatsapp: string;
  email?: string;
  interesse?: string;
  empresa?: string;
  segmento?: string;
  necessidade?: string;
  origem: string;
  extras: Record<string, string>;
  projetoTipo?: string;
  urgencia?: string;
  orcamento?: string;
  intencao?: string;
  score?: number;
  status?: QualificationStatus;
};

// Todos os campos conhecidos vão para colunas próprias; o restante fica em
// dados_extras. Nenhum campo enviado pelo cliente é descartado.
function colunasDoLead(dados: DadosLead) {
  return {
    nome: dados.nome,
    whatsapp: dados.whatsapp,
    interesse: dados.interesse ?? "",
    email: dados.email ?? null,
    empresa: dados.empresa ?? null,
    segmento: dados.segmento ?? null,
    necessidade: dados.necessidade ?? null,
    origem: dados.origem,
    projeto_tipo: dados.projetoTipo ?? null,
    urgencia: dados.urgencia ?? null,
    orcamento: dados.orcamento ?? null,
    intencao: dados.intencao ?? null,
    score: dados.score ?? null,
    status_qualificacao: dados.status ?? null,
    dados_extras: dados.extras,
  };
}

// Grava ou atualiza o lead, notifica a equipe e registra o resultado do aviso.
async function processarLead(dados: DadosLead) {
  let leadId: string | number;
  let existente: Existente | null = null;

  try {
    existente = await buscarPorWhatsapp(dados.whatsapp);

    if (existente) {
      leadId = existente.id;
      // Retorno do mesmo contato: atualiza só o que veio preenchido, sem apagar
      // dados de envios anteriores. Campos extras são mesclados.
      const preenchidos = Object.fromEntries(
        Object.entries(colunasDoLead(dados)).filter(
          ([chave, valor]) => chave !== "dados_extras" && valor !== null && valor !== "",
        ),
      );
      const { error } = await getSupabaseServerClient()
        .from("leads")
        .update({
          ...preenchidos,
          dados_extras: { ...(existente.dados_extras ?? {}), ...dados.extras },
          ultimo_envio_em: isoAgora(),
        })
        .eq("id", leadId);

      if (error) throw error;
    } else {
      const { data, error } = await getSupabaseServerClient()
        .from("leads")
        .insert([
          {
            ...colunasDoLead(dados),
            notificacao_status: "pendente",
            notificacao_tentativas: 0,
          },
        ])
        .select("id")
        .single();

      if (error) throw error;
      leadId = (data as { id: string | number }).id;
    }
  } catch (error) {
    console.error("Erro ao salvar lead:", error);

    // O contato não pode se perder: a equipe é avisada mesmo sem registro no banco.
    const alerta = await notificarEquipe(
      mensagemDaLinha(
        {
          id: "não gerado",
          nome: dados.nome,
          whatsapp: dados.whatsapp,
          email: dados.email,
          interesse: dados.interesse,
          empresa: dados.empresa,
          segmento: dados.segmento,
          necessidade: dados.necessidade,
          projeto_tipo: dados.projetoTipo,
          urgencia: dados.urgencia,
          orcamento: dados.orcamento,
          score: dados.score,
          status_qualificacao: dados.status,
          origem: dados.origem,
          dados_extras: dados.extras,
        },
        "LEAD NÃO SALVO NO BANCO. Registrar manualmente no CRM.",
      ),
      assuntoDoAviso(dados.nome, "não salvo"),
    );

    if (!alerta.success) {
      // Último recurso sem banco e sem e-mail: deixa rastro mínimo para recuperação manual.
      console.error(
        `LEAD PERDIDO (sem banco e sem aviso): ${dados.nome} / ${dados.whatsapp}. Motivo: ${alerta.error}`,
      );
    }

    return Response.json({ error: "Erro ao salvar lead" }, { status: 500 });
  }

  if (dados.status === "cold") {
    await marcarNotificacaoIgnorada(leadId);
    return Response.json({ success: true, saved: !existente, notified: false, status: dados.status });
  }

  // Mesmo contato notificado há pouco: não repete o aviso.
  if (existente && notificacaoRecente(existente.notificado_em)) {
    return Response.json({ success: true, saved: false, notified: false, motivo: "duplicado-recente" });
  }

  const aviso = existente ? `Retorno: contato já cadastrado (lead ID ${leadId}).` : undefined;
  const resultado = await notificarEquipe(
    mensagemDaLinha(
      {
        id: leadId,
        nome: dados.nome,
        whatsapp: dados.whatsapp,
        email: dados.email,
        interesse: dados.interesse,
        empresa: dados.empresa,
        segmento: dados.segmento,
        necessidade: dados.necessidade,
        projeto_tipo: dados.projetoTipo,
        urgencia: dados.urgencia,
        orcamento: dados.orcamento,
        score: dados.score,
        status_qualificacao: dados.status,
        origem: dados.origem,
        dados_extras: dados.extras,
      },
      aviso,
    ),
    assuntoDoAviso(dados.nome, aviso),
  );

  await registrarResultadoNotificacao(leadId, existente?.notificacao_tentativas ?? 0, resultado);

  return Response.json({
    success: true,
    saved: !existente,
    notified: resultado.success,
    ...(dados.status ? { status: dados.status, score: dados.score } : {}),
  });
}

// ===== Caminho legado: formulário de contato (components/contact/ContactForm) =====
async function handleLegacyContactLead(body: Record<string, unknown>) {
  const nome = optionalString(body.nome);
  const whatsappBruto = optionalString(body.whatsapp);

  if (!nome || !whatsappBruto) {
    return Response.json({ error: "Dados inválidos" }, { status: 400 });
  }

  const whatsapp = normalizeWhatsapp(whatsappBruto);

  if (!whatsapp) {
    return Response.json({ error: "WhatsApp inválido" }, { status: 400 });
  }

  const email = validarEmail(body.email);

  if (email === null) {
    return Response.json({ error: "E-mail inválido" }, { status: 400 });
  }

  return processarLead({
    nome,
    whatsapp,
    email,
    interesse: optionalString(body.interesse) ?? "",
    empresa: optionalString(body.empresa),
    segmento: optionalString(body.segmento),
    necessidade: optionalString(body.necessidade),
    origem: ORIGEM_CONTATO,
    extras: montarDadosExtras(body, ["nome", "whatsapp", "email", "interesse", "empresa", "segmento", "necessidade"]),
  });
}

// ===== Caminho novo: lead qualificado pelo MyCod AI (sem caller no branch main) =====
async function handleAiQualifiedLead(body: Record<string, unknown>) {
  const nome = optionalString(body.name);
  const whatsappBruto = optionalString(body.whatsapp);

  if (!nome || !whatsappBruto) {
    return Response.json({ error: "Dados inválidos" }, { status: 400 });
  }

  if (body.score !== undefined && !isValidQualificationScore(body.score)) {
    return Response.json({ error: "Score inválido" }, { status: 400 });
  }

  if (body.status !== undefined && !isValidQualificationStatus(body.status)) {
    return Response.json({ error: "Status inválido" }, { status: 400 });
  }

  const whatsapp = normalizeWhatsapp(whatsappBruto);

  if (!whatsapp) {
    return Response.json({ error: "WhatsApp inválido" }, { status: 400 });
  }

  const email = validarEmail(body.email);

  if (email === null) {
    return Response.json({ error: "E-mail inválido" }, { status: 400 });
  }

  const interesse = optionalString(body.interest);
  const projetoTipo = optionalString(body.projectType);
  const necessidade = optionalString(body.need);
  const urgencia = optionalString(body.urgency);
  const orcamento = optionalString(body.budget);
  const intencao = optionalString(body.intent);

  // A decisão de notificar usa sempre o score recalculado no servidor.
  const score = computeQualificationScore({
    name: nome,
    whatsapp,
    interest: interesse,
    projectType: projetoTipo,
    need: necessidade,
    urgency: urgencia,
    budget: orcamento,
    intent: intencao,
  });
  const status = classifyQualification(score);

  return processarLead({
    nome,
    whatsapp,
    email,
    interesse,
    necessidade,
    origem: ORIGEM_IA,
    projetoTipo,
    urgencia,
    orcamento,
    intencao,
    score,
    status,
    extras: montarDadosExtras(body, [
      "name", "whatsapp", "email", "interest", "projectType", "need", "urgency", "budget", "intent", "score", "status",
    ]),
  });
}

export async function POST(req: Request) {
  // Falha segura: sem a chave de serviço nada é lido, gravado ou enviado.
  if (!supabaseServidorConfigurado()) {
    console.error("Captação indisponível: SUPABASE_SERVICE_ROLE_KEY ausente no servidor.");
    return Response.json({ error: "Captação indisponível no momento." }, { status: 503 });
  }

  try {
    const ip = getClientIp(req);

    if (isRateLimited(ip)) {
      return Response.json(
        { error: "Muitas solicitações. Tente novamente em instantes." },
        { status: 429 },
      );
    }

    const texto = await req.text();

    if (texto.length > LIMITE_BODY_BYTES) {
      return Response.json({ error: "Dados muito grandes" }, { status: 413 });
    }

    const body = (() => {
      try {
        return JSON.parse(texto) as unknown;
      } catch {
        return null;
      }
    })();

    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return Response.json({ error: "Dados inválidos" }, { status: 400 });
    }

    const record = body as Record<string, unknown>;

    // Honeypot: campo oculto que só robôs preenchem. Responde como sucesso, sem salvar.
    if (typeof record[NOME_CAMPO_ISCA] === "string" && record[NOME_CAMPO_ISCA].trim() !== "") {
      console.warn("Lead descartado pelo honeypot.");
      return Response.json({ success: true, saved: false, notified: false });
    }

    if (optionalString(record.nome)) {
      return await handleLegacyContactLead(record);
    }

    return await handleAiQualifiedLead(record);
  } catch (error) {
    console.error("Erro ao processar lead:", error);

    return Response.json({ error: "Erro ao salvar lead" }, { status: 500 });
  }
}
