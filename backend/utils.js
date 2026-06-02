import { banco } from "./database.js";

const defaultErrorCodeByStatus = (status) => {
  if (status === 400) return "VALIDATION_ERROR";
  if (status === 401) return "UNAUTHORIZED";
  if (status === 403) return "FORBIDDEN";
  if (status === 404) return "NOT_FOUND";
  if (status === 409) return "CONFLICT";
  if (status >= 500) return "INTERNAL_SERVER_ERROR";
  return "REQUEST_ERROR";
};

const createHttpError = (status, message, code = defaultErrorCodeByStatus(status), details) => {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  error.details = details;
  return error;
};

const hasOwn = (object, key) => Object.hasOwn(object ?? {}, key);

const ensureAllowedFields = (body, allowedFields) => {
  const unexpectedFields = Object.keys(body).filter((field) => !allowedFields.includes(field));

  if (unexpectedFields.length) {
    throw createHttpError(400, "Payload possui campos nao permitidos.", "VALIDATION_ERROR", {
      fields: unexpectedFields,
    });
  }
};

const ensurePartialPayloadHasFields = (body) => {
  if (!Object.keys(body).length) {
    throw createHttpError(
      400,
      "Informe ao menos um campo para atualizar.",
      "VALIDATION_ERROR",
    );
  }
};

const assertObjectPayload = (body, fieldName = "payload") => {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw createHttpError(400, `${fieldName} deve ser um objeto JSON valido.`, "INVALID_PAYLOAD");
  }

  return body;
};

async function consultarEnderecoViaCEP(cep) {
  const normalizedCep = String(cep ?? "").replace(/\D+/g, "");

  if (normalizedCep.length !== 8) {
    throw createHttpError(400, "CEP invalido.", "VALIDATION_ERROR");
  }

  const url = `https://viacep.com.br/ws/${normalizedCep}/json/`;
  const response = await fetch(url);

  if (!response.ok) {
    throw createHttpError(502, "Erro ao consultar viaCEP", "UPSTREAM_ERROR");
  }

  const data = await response.json();

  if (data.erro) {
    throw createHttpError(404, "CEP nao encontrado", "NOT_FOUND");
  }

  return data;
}

async function processarPagamento(body) {
  const { valor, metodo } = assertObjectPayload(body);
  const parsedValor = Number(valor);
  const parsedMetodo = toTrimmedString(metodo);

  if (!Number.isFinite(parsedValor) || parsedValor <= 0 || !parsedMetodo) {
    throw createHttpError(400, "Dados de pagamento invalidos.", "VALIDATION_ERROR");
  }

  return {
    status: "sucesso",
    transacaoId: Date.now().toString(),
    valor: parsedValor,
    metodo: parsedMetodo,
  };
}

async function enviarEmail(payload) {
  const { to, subject, body } = assertObjectPayload(payload);
  const email = toTrimmedString(to).toLowerCase();
  const parsedSubject = toTrimmedString(subject);
  const parsedBody = toTrimmedString(body);

  if (!isValidEmail(email) || !parsedSubject || !parsedBody) {
    throw createHttpError(400, "Dados de email invalidos.", "VALIDATION_ERROR");
  }

  return {
    status: "enviado",
    to: email,
    subject: parsedSubject,
  };
}

const parsePositiveInteger = (value, fieldName) => {
  const parsedValue = Number(value);

  if (!Number.isInteger(parsedValue) || parsedValue <= 0) {
    throw createHttpError(400, `${fieldName} invalido.`);
  }

  return parsedValue;
};

const toTrimmedString = (value) => (typeof value === "string" ? value.trim() : "");

const isValidEmail = (email) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

const slugify = (value) => {
  if (typeof value !== "string") {
    return "";
  }

  let text = value.trim().toLowerCase();
  text = text.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  text = text.replace(/[^a-z0-9]+/g, "-");

  if (text.startsWith("-")) {
    text = text.slice(1);
  }

  if (text.endsWith("-")) {
    text = text.slice(0, -1);
  }

  return text;
};

const normalizeMembershipStatus = (value, fallback = "ativa") => {
  const normalizedValue = toTrimmedString(value).toLowerCase() || fallback;
  const validStatuses = new Set(["ativa", "cancelada", "finalizada"]);

  if (!validStatuses.has(normalizedValue)) {
    throw createHttpError(400, "Status de matricula invalido.");
  }

  return normalizedValue;
};

const parseBooleanFlag = (value, fallback = true) => {
  if (value === undefined) {
    return fallback;
  }

  if (typeof value === "boolean") {
    return value;
  }

  const normalizedValue = String(value).trim().toLowerCase();

  if (["true", "1", "yes", "sim"].includes(normalizedValue)) {
    return true;
  }

  if (["false", "0", "no", "nao"].includes(normalizedValue)) {
    return false;
  }

  throw createHttpError(400, "Valor booleano invalido.");
};

const parseBooleanQuery = (value) => {
  if (value === undefined) {
    return undefined;
  }

  return parseBooleanFlag(value);
};

const buildSearchTerm = (value) => {
  const term = toTrimmedString(value).toLowerCase();

  if (!term) {
    return null;
  }

  return `%${term.replace(/%/g, "\\%").replace(/_/g, "\\_")}%`;
};

const parsePagination = (query) => {
  const limit = parsePositiveInteger(query.limit ?? 10, "limit");
  const page = parsePositiveInteger(query.page ?? 1, "page");

  if (limit > 100) {
    throw createHttpError(400, "Limit deve ser no maximo 100.");
  }

  return {
    limit,
    page,
    offset: (page - 1) * limit,
  };
};

const mapStudent = (row) => {
  if (!row) {
    return null;
  }

  return {
    id: row.id,
    name: row.name,
    email: row.email,
    phone: row.phone,
    createdAt: row.createdAt ?? row.created_at,
    updatedAt: row.updatedAt ?? row.updated_at,
  };
};

const mapPlan = (row) => {
  if (!row) {
    return null;
  }

  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    price: row.price,
    billingPeriod: row.billingPeriod ?? row.billing_period,
    description: row.description,
    isActive: Boolean(row.isActive ?? row.is_active),
    createdAt: row.createdAt ?? row.created_at,
    updatedAt: row.updatedAt ?? row.updated_at,
  };
};

const mapMembership = (row) => {
  if (!row) {
    return null;
  }

  return {
    id: row.id,
    status: row.status,
    startedAt: row.startedAt ?? row.started_at,
    updatedAt: row.updatedAt ?? row.updated_at,
    endReason: row.endReason ?? row.end_reason,
    studentId: row.studentId ?? row.student_id,
    planId: row.planId ?? row.plan_id,
    student: row.studentName
      ? {
          id: row.studentId ?? row.student_id,
          name: row.studentName,
          email: row.studentEmail,
          phone: row.studentPhone,
        }
      : undefined,
    plan: row.planName
      ? {
          id: row.planId ?? row.plan_id,
          slug: row.planSlug,
          name: row.planName,
          price: row.planPrice,
          billingPeriod: row.planBillingPeriod,
          isActive: Boolean(row.planIsActive),
        }
      : undefined,
  };
};

const findStudentById = async (studentId) =>
  mapStudent(
    await banco
      .prepare(`
        SELECT
          id,
          name,
          email,
          phone,
          created_at AS createdAt,
          updated_at AS updatedAt
        FROM students
        WHERE id = ?
      `)
      .get(studentId),
  );

const findPlanById = async (planId) =>
  mapPlan(
    await banco
      .prepare(`
        SELECT
          id,
          slug,
          name,
          price,
          billing_period AS billingPeriod,
          description,
          is_active AS isActive,
          created_at AS createdAt,
          updated_at AS updatedAt
        FROM plans
        WHERE id = ?
      `)
      .get(planId),
  );

const findMembershipById = async (membershipId) =>
  mapMembership(
    await banco
      .prepare(`
        SELECT
          m.id,
          m.student_id AS studentId,
          m.plan_id AS planId,
          m.status,
          m.started_at AS startedAt,
          m.updated_at AS updatedAt,
          m.end_reason AS endReason,
          s.name AS studentName,
          s.email AS studentEmail,
          s.phone AS studentPhone,
          p.slug AS planSlug,
          p.name AS planName,
          p.price AS planPrice,
          p.billing_period AS planBillingPeriod,
          p.is_active AS planIsActive
        FROM memberships m
        INNER JOIN students s ON s.id = m.student_id
        INNER JOIN plans p ON p.id = m.plan_id
        WHERE m.id = ?
      `)
      .get(membershipId),
  );

function calcularFrete(cepOrigem, cepDestino, peso) {
  const valorBase = 10;
  const fatorPeso = 2;

  if (!cepOrigem || !cepDestino || peso <= 0) {
    throw createHttpError(400, "Dados de frete invalidos.");
  }

  return valorBase + peso * fatorPeso;
}

function aprovarEntidade(entidade) {
  if (!entidade || entidade.status !== "pendente") {
    throw createHttpError(400, "Entidade nao esta pendente para aprovacao.");
  }

  entidade.status = "aprovada";
  entidade.dataAprovacao = new Date();
  return entidade;
}

function bloquearEstoque(item, quantidade) {
  if (!item || typeof item.estoque !== "number" || quantidade <= 0) {
    throw createHttpError(400, "Dados de estoque invalidos.");
  }

  if (item.estoque < quantidade) {
    throw createHttpError(400, "Estoque insuficiente.");
  }

  item.estoque -= quantidade;
  return item;
}

const normalizePhoneDigits = (value) => String(value ?? "").replace(/\D+/g, "");

const findStudentByLogin = async (identifier) => {
  const trimmedIdentifier = toTrimmedString(identifier);

  if (!trimmedIdentifier) {
    return null;
  }

  const lowered = trimmedIdentifier.toLowerCase();
  const digits = normalizePhoneDigits(trimmedIdentifier);

  return await banco
    .prepare(`
      SELECT
        id,
        name,
        email,
        phone,
        password,
        role,
        created_at AS createdAt,
        updated_at AS updatedAt
      FROM students
      WHERE LOWER(email) = @lowered
        OR LOWER(name) = @lowered
        OR REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(phone, ' ', ''), '-', ''), '(', ''), ')', ''), '.', '') = @digits
      LIMIT 1
    `)
    .get({ lowered, digits });
};

const validateStudentPayload = ({ body, allowPartial = false }) => {
  assertObjectPayload(body);
  ensureAllowedFields(body, ["name", "email", "phone", "password"]);

  if (allowPartial) {
    ensurePartialPayloadHasFields(body);
  }

  const payload = {};

  if (!allowPartial || hasOwn(body, "name")) {
    const name = toTrimmedString(body.name);

    if (!name) {
      throw createHttpError(400, "Nome do aluno e obrigatorio.");
    }

    payload.name = name;
  }

  if (!allowPartial || hasOwn(body, "email")) {
    const email = toTrimmedString(body.email).toLowerCase();

    if (!isValidEmail(email)) {
      throw createHttpError(400, "Informe um email valido.", "VALIDATION_ERROR");
    }

    payload.email = email;
  }

  if (!allowPartial || hasOwn(body, "phone")) {
    const phone = toTrimmedString(body.phone);

    if (!phone) {
      throw createHttpError(400, "Telefone e obrigatorio.");
    }

    payload.phone = phone;
  }

  if (!allowPartial || hasOwn(body, "password")) {
    const password = String(body.password ?? "");

    if (password.length < 4) {
      throw createHttpError(400, "A senha deve ter pelo menos 4 caracteres.");
    }

    payload.password = password;
  }

  return payload;
};

const validatePlanPayload = ({ body, allowPartial = false }) => {
  assertObjectPayload(body);
  ensureAllowedFields(body, [
    "name",
    "slug",
    "price",
    "billingPeriod",
    "description",
    "isActive",
  ]);

  if (allowPartial) {
    ensurePartialPayloadHasFields(body);
  }

  const payload = {};

  if (!allowPartial || hasOwn(body, "name")) {
    const name = toTrimmedString(body.name);

    if (!name) {
      throw createHttpError(400, "Nome do plano e obrigatorio.");
    }

    payload.name = name;
  }

  if (!allowPartial || hasOwn(body, "slug")) {
    const rawSlug = toTrimmedString(body.slug || body.name);
    const slug = slugify(rawSlug);

    if (!slug) {
      throw createHttpError(400, "Slug do plano invalido.");
    }

    payload.slug = slug;
  }

  if (!allowPartial || hasOwn(body, "price")) {
    const price = Number(body.price);

    if (!Number.isFinite(price) || price < 0) {
      throw createHttpError(400, "Preco do plano invalido.");
    }

    payload.price = price;
  }

  if (!allowPartial || hasOwn(body, "billingPeriod")) {
    const billingPeriod = toTrimmedString(body.billingPeriod);

    if (!billingPeriod) {
      throw createHttpError(400, "Periodo de cobranca e obrigatorio.");
    }

    payload.billingPeriod = billingPeriod;
  }

  if (!allowPartial || hasOwn(body, "description")) {
    const description = toTrimmedString(body.description);

    if (!description) {
      throw createHttpError(400, "Descricao do plano e obrigatoria.");
    }

    payload.description = description;
  }

  if (hasOwn(body, "isActive")) {
    payload.isActive = parseBooleanFlag(body.isActive);
  }

  return payload;
};

const validateMembershipPayload = ({ body, allowPartial = false }) => {
  assertObjectPayload(body);
  ensureAllowedFields(body, ["studentId", "planId", "status", "startedAt", "endReason"]);

  if (allowPartial) {
    ensurePartialPayloadHasFields(body);
  }

  const payload = {};

  if (!allowPartial || hasOwn(body, "studentId")) {
    if (body.studentId !== undefined) {
      payload.studentId = parsePositiveInteger(body.studentId, "studentId");
    }
  }

  if (!allowPartial || hasOwn(body, "planId")) {
    payload.planId = parsePositiveInteger(body.planId, "planId");
  }

  if (!allowPartial || hasOwn(body, "status")) {
    payload.status = normalizeMembershipStatus(body.status);
  }

  if (hasOwn(body, "startedAt")) {
    const startedAt = new Date(body.startedAt);

    if (Number.isNaN(startedAt.getTime())) {
      throw createHttpError(400, "Data de inicio invalida.");
    }

    payload.startedAt = startedAt.toISOString();
  }

  if (hasOwn(body, "endReason")) {
    payload.endReason = toTrimmedString(body.endReason);
  }

  return payload;
};

const ensureUniqueActiveMembership = async ({ studentId, status, membershipId }) => {
  if (status !== "ativa") {
    return;
  }

  const activeMembership = await banco
    .prepare(`
      SELECT id
      FROM memberships
      WHERE student_id = @studentId
        AND status = 'ativa'
        AND id != COALESCE(@membershipId, -1)
      LIMIT 1
    `)
    .get({
      studentId,
      membershipId: membershipId ?? null,
    });

  if (activeMembership) {
    throw createHttpError(409, "O aluno ja possui uma matricula ativa.");
  }
};

export {
  aprovarEntidade,
  assertObjectPayload,
  bloquearEstoque,
  buildSearchTerm,
  calcularFrete,
  consultarEnderecoViaCEP,
  createHttpError,
  ensureUniqueActiveMembership,
  enviarEmail,
  findMembershipById,
  findPlanById,
  findStudentById,
  findStudentByLogin,
  hasOwn,
  mapMembership,
  mapPlan,
  mapStudent,
  normalizeMembershipStatus,
  parseBooleanFlag,
  parseBooleanQuery,
  parsePagination,
  parsePositiveInteger,
  processarPagamento,
  slugify,
  toTrimmedString,
  validateMembershipPayload,
  validatePlanPayload,
  validateStudentPayload,
};
