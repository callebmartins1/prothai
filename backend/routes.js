import { caminhoBanco, tipoBanco, verificarConexaoBanco } from "./database.js";
import {
  createMembership,
  createPlan,
  createStudent,
  deactivatePlan,
  deleteMembership,
  deleteStudentWithMemberships,
  findExistingStudentContact,
  findStudentCredentialsById,
  listMemberships,
  listPlans,
  listStudentMemberships,
  listStudents,
  updateMembership,
  updatePlan,
  updateStudent,
} from "./repositories.js";
import {
  buildSearchTerm,
  consultarEnderecoViaCEP,
  createHttpError,
  ensureUniqueActiveMembership,
  enviarEmail,
  findMembershipById,
  findPlanById,
  findStudentById,
  findStudentByLogin,
  normalizeMembershipStatus,
  parseBooleanQuery,
  parsePagination,
  parsePositiveInteger,
  processarPagamento,
  toTrimmedString,
  validateMembershipPayload,
  validatePlanPayload,
  validateStudentPayload,
} from "./utils.js";

const getRequestPayload = (request) =>
  request.body && typeof request.body === "object" && Object.keys(request.body).length
    ? request.body
    : request.query;

const sendSuccess = (response, data, status = 200) =>
  response.status(status).json({ status: "success", data });

const sendPaginated = (response, { data, total }, { page, limit }) =>
  response.json({
    status: "success",
    meta: {
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    },
    data,
  });

const sendNotFound = (_request, response) => {
  response.status(404).json({
    status: "error",
    code: "NOT_FOUND",
    message: "Rota nao encontrada.",
  });
};

const sendErrorResponse = (response, status, code, message, details) => {
  response.status(status).json({
    status: "error",
    code,
    message,
    ...(details ? { details } : {}),
  });
};

const handleErrors = (error, _request, response, _next) => {
  if (error instanceof SyntaxError && error.status === 400 && "body" in error) {
    sendErrorResponse(response, 400, "INVALID_JSON", "JSON da requisicao invalido.");
    return;
  }

  if (error.status) {
    sendErrorResponse(
      response,
      error.status,
      error.code ?? "REQUEST_ERROR",
      error.message,
      error.details,
    );
    return;
  }

  if (String(error.code ?? "").startsWith("SQLITE_CONSTRAINT")) {
    sendErrorResponse(response, 409, "CONFLICT", "Ja existe um registro com estes dados unicos.");
    return;
  }

  console.error(error);
  sendErrorResponse(response, 500, "INTERNAL_SERVER_ERROR", "Erro interno no servidor.");
};

const academyData = {
  about:
    "ProThai e uma academia de Muay Thai dedicada a preparar atletas e alunos em um ambiente seguro, moderno e acolhedor.",
  history:
    "Fundada para levar lutas, disciplina e auto-confianca, a ProThai possui uma historia de crescimento gradual e compromisso com a comunidade local.",
  contact: {
    address: "Rua dos Guerreiros, 123 - Centro",
    phone: "(11) 90000-0000",
    email: "contato@prothai.com.br",
  },
  socials: [
    { name: "Instagram", url: "https://instagram.com/prothai" },
    { name: "Facebook", url: "https://facebook.com/prothai" },
    { name: "YouTube", url: "https://youtube.com/prothai" },
  ],
};

const getPlanOrFail = async (planId) => {
  const plan = await findPlanById(planId);

  if (!plan) {
    throw createHttpError(404, "Plano nao encontrado.");
  }

  return plan;
};

const getStudentOrFail = async (studentId) => {
  const student = await findStudentById(studentId);

  if (!student) {
    throw createHttpError(404, "Aluno nao encontrado.");
  }

  return student;
};

const getMembershipOrFail = async (membershipId) => {
  const membership = await findMembershipById(membershipId);

  if (!membership) {
    throw createHttpError(404, "Matricula nao encontrada.");
  }

  return membership;
};

const getOptionalPositiveInteger = (value, fieldName) =>
  value ? parsePositiveInteger(value, fieldName) : undefined;

const mergePlanUpdate = (payload, existingPlan) => ({
  slug: payload.slug ?? existingPlan.slug,
  name: payload.name ?? existingPlan.name,
  price: payload.price ?? existingPlan.price,
  billingPeriod: payload.billingPeriod ?? existingPlan.billingPeriod,
  description: payload.description ?? existingPlan.description,
  isActive: payload.isActive ?? existingPlan.isActive,
});

const mergeStudentUpdate = (payload, existingStudent) => ({
  name: payload.name ?? existingStudent.name,
  email: payload.email ?? existingStudent.email,
  phone: payload.phone ?? existingStudent.phone,
  password: payload.password ?? existingStudent.password,
  role: existingStudent.role,
});

const validateUniqueStudentContact = async (payload) => {
  const existingStudent = await findExistingStudentContact(payload);

  if (!existingStudent) {
    return;
  }

  const fields = [];

  if (existingStudent.email === payload.email) {
    fields.push("email");
  }

  if (existingStudent.phone === payload.phone) {
    fields.push("phone");
  }

  throw createHttpError(
    409,
    "Aluno ja cadastrado com este email ou telefone.",
    "CONFLICT",
    { fields },
  );
};

const registerIntegrationRoutes = (app) => {
  app.get("/api/viacep/:cep", async (request, response) => {
    sendSuccess(response, await consultarEnderecoViaCEP(request.params.cep));
  });

  app.post("/api/pagamento", async (request, response) => {
    sendSuccess(response, await processarPagamento(request.body));
  });

  app.post("/api/email", async (request, response) => {
    sendSuccess(response, await enviarEmail(request.body));
  });
};

const registerSystemRoutes = (app) => {
  app.get("/api/academy", (_request, response) => {
    sendSuccess(response, academyData);
  });

  app.get("/api/health", async (_request, response) => {
    response.json({
      status: "ok",
      server: "online",
      database: (await verificarConexaoBanco()) ? "connected" : "disconnected",
      timestamp: new Date().toISOString(),
    });
  });

  app.get("/api/stack", (_request, response) => {
    response.json({
      language: "JavaScript",
      application: "API backend",
      backend: "Node.js + Express",
      database: tipoBanco === "mysql" ? "MySQL" : "SQLite",
      databasePath: caminhoBanco,
    });
  });

  app.get("/", (_request, response) => {
    response.send("API ProThai online.");
  });
};

const registerAuthRoutes = (app) => {
  app.post("/api/auth/login", async (request, response) => {
    const requestPayload = getRequestPayload(request);
    const identifier = toTrimmedString(requestPayload.identifier);
    const password = String(requestPayload.password ?? "");

    if (!identifier || !password) {
      throw createHttpError(400, "Informe identificador e senha.");
    }

    const student = await findStudentByLogin(identifier);
    if (!student || student.password !== password) {
      throw createHttpError(401, "Credenciais invalidas.");
    }

    const { password: _password, ...filteredStudent } = student;
    sendSuccess(response, filteredStudent);
  });
};

const registerPlanRoutes = (app) => {
  app.get("/api/plans", async (request, response) => {
    const pagination = parsePagination(request.query);
    const result = listPlans({
      search: buildSearchTerm(request.query.search),
      isActive: parseBooleanQuery(request.query.active),
      ...pagination,
    });

    sendPaginated(response, result, pagination);
  });

  app.get("/api/plans/:id", async (request, response) => {
    const planId = parsePositiveInteger(request.params.id, "id do plano");
    sendSuccess(response, await getPlanOrFail(planId));
  });

  app.post("/api/plans", async (request, response) => {
    const payload = validatePlanPayload({ body: getRequestPayload(request), allowPartial: false });
    const planId = createPlan(payload);

    sendSuccess(response, await findPlanById(planId), 201);
  });

  app.put("/api/plans/:id", async (request, response) => {
    const planId = parsePositiveInteger(request.params.id, "id do plano");
    const existingPlan = await getPlanOrFail(planId);
    const payload = validatePlanPayload({ body: getRequestPayload(request), allowPartial: true });

    updatePlan(planId, mergePlanUpdate(payload, existingPlan));
    sendSuccess(response, await findPlanById(planId));
  });

  app.delete("/api/plans/:id", async (request, response) => {
    const planId = parsePositiveInteger(request.params.id, "id do plano");
    await getPlanOrFail(planId);

    deactivatePlan(planId);
    response.json({
      status: "success",
      message: "Plano removido com sucesso.",
    });
  });
};

const registerStudentRoutes = (app) => {
  app.get("/api/students", async (request, response) => {
    const pagination = parsePagination(request.query);
    const result = listStudents({
      search: buildSearchTerm(request.query.search),
      role: toTrimmedString(request.query.role),
      ...pagination,
    });

    sendPaginated(response, result, pagination);
  });

  app.get("/api/students/:id", async (request, response) => {
    const studentId = parsePositiveInteger(request.params.id, "id do aluno");
    sendSuccess(response, await getStudentOrFail(studentId));
  });

  app.get("/api/students/:id/memberships", async (request, response) => {
    const studentId = parsePositiveInteger(request.params.id, "id do aluno");
    await getStudentOrFail(studentId);

    sendSuccess(response, listStudentMemberships(studentId));
  });

  app.post("/api/students", async (request, response) => {
    const payload = validateStudentPayload({ body: getRequestPayload(request) });
    await validateUniqueStudentContact(payload);

    const studentId = createStudent(payload);
    sendSuccess(response, await findStudentById(studentId), 201);
  });

  app.put("/api/students/:id", async (request, response) => {
    const studentId = parsePositiveInteger(request.params.id, "id do aluno");
    const existingStudent = findStudentCredentialsById(studentId);

    if (!existingStudent) {
      throw createHttpError(404, "Aluno nao encontrado.");
    }

    const payload = validateStudentPayload({ body: getRequestPayload(request), allowPartial: true });

    updateStudent(studentId, mergeStudentUpdate(payload, existingStudent));
    sendSuccess(response, await findStudentById(studentId));
  });

  app.delete("/api/students/:id", async (request, response) => {
    const studentId = parsePositiveInteger(request.params.id, "id do aluno");
    await getStudentOrFail(studentId);

    deleteStudentWithMemberships(studentId);
    response.status(204).send();
  });
};

const registerMembershipRoutes = (app) => {
  app.get("/api/memberships", async (request, response) => {
    const pagination = parsePagination(request.query);
    const status = toTrimmedString(request.query.status);
    const result = listMemberships({
      search: buildSearchTerm(request.query.search),
      status: status ? normalizeMembershipStatus(status) : undefined,
      studentId: getOptionalPositiveInteger(request.query.studentId, "studentId"),
      planId: getOptionalPositiveInteger(request.query.planId, "planId"),
      ...pagination,
    });

    sendPaginated(response, result, pagination);
  });

  app.get("/api/memberships/:id", async (request, response) => {
    const membershipId = parsePositiveInteger(request.params.id, "id da matricula");
    sendSuccess(response, await getMembershipOrFail(membershipId));
  });

  app.post("/api/memberships", async (request, response) => {
    const payload = validateMembershipPayload({
      body: getRequestPayload(request),
      allowPartial: false,
    });

    if (!payload.studentId) {
      throw createHttpError(400, "studentId e obrigatorio.");
    }

    await validateMembershipRelations(payload.studentId, payload.planId);
    await ensureUniqueActiveMembership({
      studentId: payload.studentId,
      status: payload.status ?? "ativa",
    });

    const membershipId = createMembership({
      studentId: payload.studentId,
      planId: payload.planId,
      status: payload.status ?? "ativa",
      startedAt: payload.startedAt ?? new Date().toISOString(),
      endReason: payload.endReason ?? "",
    });

    sendSuccess(response, await findMembershipById(membershipId), 201);
  });

  app.put("/api/memberships/:id", async (request, response) => {
    const membershipId = parsePositiveInteger(request.params.id, "id da matricula");
    const existingMembership = await getMembershipOrFail(membershipId);
    const payload = validateMembershipPayload({
      body: getRequestPayload(request),
      allowPartial: true,
    });

    const nextMembership = {
      studentId: payload.studentId ?? existingMembership.studentId,
      planId: payload.planId ?? existingMembership.planId,
      status: payload.status ?? existingMembership.status,
      startedAt: payload.startedAt ?? existingMembership.startedAt,
      endReason: payload.endReason ?? existingMembership.endReason,
    };

    await validateMembershipRelations(nextMembership.studentId, nextMembership.planId, {
      inactivePlanMessage: "Plano inativo nao pode ser associado.",
    });
    await ensureUniqueActiveMembership({
      studentId: nextMembership.studentId,
      status: nextMembership.status,
      membershipId,
    });

    updateMembership(membershipId, nextMembership);
    sendSuccess(response, await findMembershipById(membershipId));
  });

  app.delete("/api/memberships/:id", async (request, response) => {
    const membershipId = parsePositiveInteger(request.params.id, "id da matricula");
    await getMembershipOrFail(membershipId);

    deleteMembership(membershipId);
    response.status(204).send();
  });
};

const validateMembershipRelations = async (
  studentId,
  planId,
  { inactivePlanMessage = "Plano inativo nao pode ser contratado." } = {},
) => {
  await getStudentOrFail(studentId);

  const plan = await getPlanOrFail(planId);
  if (!plan.isActive) {
    throw createHttpError(400, inactivePlanMessage);
  }
};

const registerRoutes = (app) => {
  registerIntegrationRoutes(app);
  registerSystemRoutes(app);
  registerAuthRoutes(app);
  registerPlanRoutes(app);
  registerStudentRoutes(app);
  registerMembershipRoutes(app);

  app.use(sendNotFound);
  app.use(handleErrors);
};

export { registerRoutes };
