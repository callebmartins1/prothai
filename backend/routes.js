import { banco, caminhoBanco, tipoBanco, verificarConexaoBanco } from "./database.js";
import {
  buildSearchTerm,
  createHttpError,
  parsePositiveInteger,
  ensureUniqueActiveMembership,
  findMembershipById,
  findPlanById,
  findStudentById,
  findStudentByLogin,
  mapMembership,
  mapPlan,
  mapStudent,
  normalizeMembershipStatus,
  parseBooleanQuery,
  parsePagination,
  toTrimmedString,
  validateMembershipPayload,
  validatePlanPayload,
  validateStudentPayload,
  consultarEnderecoViaCEP,
  processarPagamento,
  enviarEmail,
} from "./utils.js";

const getRequestPayload = (request) =>
  request.body && typeof request.body === "object" && Object.keys(request.body).length
    ? request.body
    : request.query;

const registerRoutes = (app) => {
  // Exemplo: rota para consultar endereço viaCEP
  app.get("/api/viacep/:cep", async (request, response) => {
    const { cep } = request.params;
    const endereco = await consultarEnderecoViaCEP(cep);
    response.json({ status: "success", data: endereco });
  });

  // Exemplo: rota para processar pagamento
  app.post("/api/pagamento", async (request, response) => {
    const resultado = await processarPagamento(request.body);
    response.json({ status: "success", data: resultado });
  });

  // Exemplo: rota para envio de e-mail
  app.post("/api/email", async (request, response) => {
    const resultado = await enviarEmail(request.body);
    response.json({ status: "success", data: resultado });
  });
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

    const { password: _, ...filteredStudent } = student;

    response.json({
      status: "success",
      data: filteredStudent,
    });
  });

  app.get("/api/academy", (_request, response) => {
    response.json({
      status: "success",
      data: {
        about:
          "ProThai e uma academia de Muay Thai dedicada a preparar atletas e alunos em um ambiente seguro, moderno e acolhedor.",
        history:
          "Fundada para levar lutas, disciplina e auto-confiança, a ProThai possui uma historia de crescimento gradual e compromisso com a comunidade local.",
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
      },
    });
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

  app.get("/api/plans", async (request, response) => {
    const search = buildSearchTerm(request.query.search);
    const isActive = parseBooleanQuery(request.query.active);
    const { limit, page, offset } = parsePagination(request.query);

    const whereClauses = [];
    const params = { limit, offset };

    if (search) {
      whereClauses.push(
        `(LOWER(name) LIKE @search OR LOWER(slug) LIKE @search OR LOWER(description) LIKE @search)`,
      );
      params.search = search;
    }

    if (isActive !== undefined) {
      whereClauses.push("is_active = @isActive");
      params.isActive = isActive ? 1 : 0;
    }

    const whereSql = whereClauses.length ? `WHERE ${whereClauses.join(" AND ")}` : "";
    const totalRow = await banco
      .prepare(`SELECT COUNT(*) AS count FROM plans ${whereSql}`)
      .get(params);
    const total = totalRow.count;

    const plans = (await banco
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
        ${whereSql}
        ORDER BY id ASC
        LIMIT @limit OFFSET @offset
      `)
      .all(params)).map(mapPlan);

    response.json({
      status: "success",
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
      data: plans,
    });
  });

  app.get("/api/plans/:id", async (request, response) => {
    const planId = parsePositiveInteger(request.params.id, "id do plano");
    const plan = await findPlanById(planId);

    if (!plan) {
      throw createHttpError(404, "Plano nao encontrado.");
    }

    response.json({
      status: "success",
      data: plan,
    });
  });

  app.post("/api/plans", async (request, response) => {
    const payload = validatePlanPayload({ body: getRequestPayload(request), allowPartial: false });

    const result = await banco.prepare(`
      INSERT INTO plans (
        slug,
        name,
        price,
        billing_period,
        description,
        is_active,
        updated_at
      )
      VALUES (
        @slug,
        @name,
        @price,
        @billingPeriod,
        @description,
        @isActive,
        CURRENT_TIMESTAMP
      )
    `).run({
      ...payload,
      isActive: (payload.isActive ?? true) ? 1 : 0,
    });

    const plan = await findPlanById(result.lastInsertRowid);

    response.status(201).json({
      status: "success",
      data: plan,
    });
  });

  app.put("/api/plans/:id", async (request, response) => {
    const planId = parsePositiveInteger(request.params.id, "id do plano");
    const existingPlan = await findPlanById(planId);

    if (!existingPlan) {
      throw createHttpError(404, "Plano nao encontrado.");
    }

    const payload = validatePlanPayload({ body: getRequestPayload(request), allowPartial: true });

    const nextPlan = {
      slug: payload.slug ?? existingPlan.slug,
      name: payload.name ?? existingPlan.name,
      price: payload.price ?? existingPlan.price,
      billingPeriod: payload.billingPeriod ?? existingPlan.billingPeriod,
      description: payload.description ?? existingPlan.description,
      isActive: payload.isActive ?? existingPlan.isActive,
    };

    await banco.prepare(`
      UPDATE plans
      SET slug = @slug,
          name = @name,
          price = @price,
          billing_period = @billingPeriod,
          description = @description,
          is_active = @isActive,
          updated_at = CURRENT_TIMESTAMP
      WHERE id = @id
    `).run({
      id: planId,
      ...nextPlan,
      isActive: nextPlan.isActive ? 1 : 0,
    });

    response.json({
      status: "success",
      data: await findPlanById(planId),
    });
  });

  app.delete("/api/plans/:id", async (request, response) => {
    const planId = parsePositiveInteger(request.params.id, "id do plano");
    const existingPlan = await findPlanById(planId);

    if (!existingPlan) {
      throw createHttpError(404, "Plano nao encontrado.");
    }

    await banco.prepare(`
      UPDATE plans
      SET is_active = 0,
          updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(planId);

    response.json({
      status: "success",
      message: "Plano removido com sucesso.",
    });
  });

  app.get("/api/students", async (request, response) => {
    const search = buildSearchTerm(request.query.search);
    const role = toTrimmedString(request.query.role);
    const { limit, page, offset } = parsePagination(request.query);

    const whereClauses = [];
    const params = { limit, offset };

    if (search) {
      whereClauses.push(
        `(LOWER(name) LIKE @search OR LOWER(email) LIKE @search OR phone LIKE @search)`,
      );
      params.search = search;
    }

    if (role) {
      whereClauses.push("LOWER(role) = @role");
      params.role = role.toLowerCase();
    }

    const whereSql = whereClauses.length ? `WHERE ${whereClauses.join(" AND ")}` : "";
    const totalRow = await banco
      .prepare(`SELECT COUNT(*) AS count FROM students ${whereSql}`)
      .get(params);
    const total = totalRow.count;

    const students = (await banco
      .prepare(`
        SELECT
          id,
          name,
          email,
          phone,
          created_at AS createdAt,
          updated_at AS updatedAt
        FROM students
        ${whereSql}
        ORDER BY id ASC
        LIMIT @limit OFFSET @offset
      `)
      .all(params)).map(mapStudent);

    response.json({
      status: "success",
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
      data: students,
    });
  });

  app.get("/api/students/:id", async (request, response) => {
    const studentId = parsePositiveInteger(request.params.id, "id do aluno");
    const student = await findStudentById(studentId);

    if (!student) {
      throw createHttpError(404, "Aluno nao encontrado.");
    }

    response.json({
      status: "success",
      data: student,
    });
  });

  app.get("/api/students/:id/memberships", async (request, response) => {
    const studentId = parsePositiveInteger(request.params.id, "id do aluno");
    const student = await findStudentById(studentId);
    if (!student) {
      throw createHttpError(404, "Aluno nao encontrado.");
    }

    const memberships = (await banco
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
        WHERE m.student_id = @studentId
        ORDER BY m.id DESC
      `)
      .all({ studentId })).map(mapMembership);

    response.json({
      status: "success",
      data: memberships,
    });
  });

  app.post("/api/students", async (request, response) => {
    const payload = validateStudentPayload({ body: getRequestPayload(request) });
    const existingStudent = await banco
      .prepare(`
        SELECT email, phone
        FROM students
        WHERE LOWER(email) = @email
          OR phone = @phone
        LIMIT 1
      `)
      .get({
        email: payload.email,
        phone: payload.phone,
      });

    if (existingStudent) {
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
    }

    const result = await banco.prepare(`
      INSERT INTO students (name, email, phone, password, role, updated_at)
      VALUES (@name, @email, @phone, @password, 'student', CURRENT_TIMESTAMP)
    `).run(payload);

    response.status(201).json({
      status: "success",
      data: await findStudentById(result.lastInsertRowid),
    });
  });

  app.put("/api/students/:id", async (request, response) => {
    const studentId = parsePositiveInteger(request.params.id, "id do aluno");
    const existingStudent = await banco
      .prepare(`
        SELECT *
        FROM students
        WHERE id = ?
      `)
      .get(studentId);

    if (!existingStudent) {
      throw createHttpError(404, "Aluno nao encontrado.");
    }

    const payload = validateStudentPayload({ body: getRequestPayload(request), allowPartial: true });

    await banco.prepare(`
      UPDATE students
      SET name = @name,
          email = @email,
          phone = @phone,
          password = @password,
          role = @role,
          updated_at = CURRENT_TIMESTAMP
      WHERE id = @id
    `).run({
      id: studentId,
      name: payload.name ?? existingStudent.name,
      email: payload.email ?? existingStudent.email,
      phone: payload.phone ?? existingStudent.phone,
      password: payload.password ?? existingStudent.password,
      role: existingStudent.role,
    });

    response.json({
      status: "success",
      data: await findStudentById(studentId),
    });
  });

  app.delete("/api/students/:id", async (request, response) => {
    const studentId = parsePositiveInteger(request.params.id, "id do aluno");
    const existingStudent = await findStudentById(studentId);

    if (!existingStudent) {
      throw createHttpError(404, "Aluno nao encontrado.");
    }

    try {
      banco.exec("BEGIN");
      await banco.prepare("DELETE FROM memberships WHERE student_id = ?").run(studentId);
      await banco.prepare("DELETE FROM students WHERE id = ?").run(studentId);
      banco.exec("COMMIT");
    } catch (error) {
      banco.exec("ROLLBACK");
      throw error;
    }

    response.status(204).send();
  });

  app.get("/api/memberships", async (request, response) => {
    const search = buildSearchTerm(request.query.search);
    const status = toTrimmedString(request.query.status);
    const studentId = request.query.studentId
      ? parsePositiveInteger(request.query.studentId, "studentId")
      : undefined;
    const planId = request.query.planId
      ? parsePositiveInteger(request.query.planId, "planId")
      : undefined;
    const { limit, page, offset } = parsePagination(request.query);

    const whereClauses = [];
    const params = { limit, offset };

    if (search) {
      whereClauses.push(
        `(LOWER(s.name) LIKE @search OR LOWER(s.email) LIKE @search OR LOWER(p.name) LIKE @search OR LOWER(p.slug) LIKE @search)`,
      );
      params.search = search;
    }

    if (status) {
      params.status = normalizeMembershipStatus(status);
      whereClauses.push("m.status = @status");
    }

    if (studentId) {
      whereClauses.push("m.student_id = @studentId");
      params.studentId = studentId;
    }

    if (planId) {
      whereClauses.push("m.plan_id = @planId");
      params.planId = planId;
    }

    const whereSql = whereClauses.length ? `WHERE ${whereClauses.join(" AND ")}` : "";
    const totalRow = await banco
      .prepare(`
        SELECT COUNT(*) AS count
        FROM memberships m
        INNER JOIN students s ON s.id = m.student_id
        INNER JOIN plans p ON p.id = m.plan_id
        ${whereSql}
      `)
      .get(params);
    const total = totalRow.count;

    const memberships = (await banco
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
        ${whereSql}
        ORDER BY m.id DESC
        LIMIT @limit OFFSET @offset
      `)
      .all(params)).map(mapMembership);

    response.json({
      status: "success",
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
      data: memberships,
    });
  });

  app.get("/api/memberships/:id", async (request, response) => {
    const membershipId = parsePositiveInteger(request.params.id, "id da matricula");
    const membership = await findMembershipById(membershipId);

    if (!membership) {
      throw createHttpError(404, "Matricula nao encontrada.");
    }

    response.json({
      status: "success",
      data: membership,
    });
  });

  app.post("/api/memberships", async (request, response) => {
    const payload = validateMembershipPayload({
      body: getRequestPayload(request),
      allowPartial: false,
    });

    if (!payload.studentId) {
      throw createHttpError(400, "studentId e obrigatorio.");
    }

    const student = await findStudentById(payload.studentId);
    if (!student) {
      throw createHttpError(404, "Aluno nao encontrado.");
    }

    const plan = await findPlanById(payload.planId);
    if (!plan) {
      throw createHttpError(404, "Plano nao encontrado.");
    }

    if (!plan.isActive) {
      throw createHttpError(400, "Plano inativo nao pode ser contratado.");
    }

    await ensureUniqueActiveMembership({
      studentId: payload.studentId,
      status: payload.status ?? "ativa",
    });

    const startedAt = payload.startedAt ?? new Date().toISOString();
    const result = await banco.prepare(`
      INSERT INTO memberships (
        student_id,
        plan_id,
        status,
        started_at,
        updated_at,
        end_reason
      )
      VALUES (
        @studentId,
        @planId,
        @status,
        @startedAt,
        CURRENT_TIMESTAMP,
        @endReason
      )
    `).run({
      studentId: payload.studentId,
      planId: payload.planId,
      status: payload.status ?? "ativa",
      startedAt,
      endReason: payload.endReason ?? "",
    });

    response.status(201).json({
      status: "success",
      data: await findMembershipById(result.lastInsertRowid),
    });
  });

  app.put("/api/memberships/:id", async (request, response) => {
    const membershipId = parsePositiveInteger(request.params.id, "id da matricula");
    const existingMembership = await findMembershipById(membershipId);

    if (!existingMembership) {
      throw createHttpError(404, "Matricula nao encontrada.");
    }

    const payload = validateMembershipPayload({
      body: getRequestPayload(request),
      allowPartial: true,
    });
    const nextStudentId = payload.studentId ?? existingMembership.studentId;

    const student = await findStudentById(nextStudentId);
    if (!student) {
      throw createHttpError(404, "Aluno nao encontrado.");
    }

    const nextPlanId = payload.planId ?? existingMembership.planId;
    const plan = await findPlanById(nextPlanId);
    if (!plan) {
      throw createHttpError(404, "Plano nao encontrado.");
    }

    if (!plan.isActive) {
      throw createHttpError(400, "Plano inativo nao pode ser associado.");
    }

    const nextStatus = payload.status ?? existingMembership.status;
    await ensureUniqueActiveMembership({
      studentId: nextStudentId,
      status: nextStatus,
      membershipId,
    });

    await banco.prepare(`
      UPDATE memberships
      SET student_id = @studentId,
          plan_id = @planId,
          status = @status,
          started_at = @startedAt,
          updated_at = CURRENT_TIMESTAMP,
          end_reason = @endReason
      WHERE id = @id
    `).run({
      id: membershipId,
      studentId: nextStudentId,
      planId: nextPlanId,
      status: nextStatus,
      startedAt: payload.startedAt ?? existingMembership.startedAt,
      endReason: payload.endReason ?? existingMembership.endReason,
    });

    response.json({
      status: "success",
      data: await findMembershipById(membershipId),
    });
  });

  app.delete("/api/memberships/:id", async (request, response) => {
    const membershipId = parsePositiveInteger(request.params.id, "id da matricula");
    const membership = await findMembershipById(membershipId);

    if (!membership) {
      throw createHttpError(404, "Matricula nao encontrada.");
    }

    await banco.prepare("DELETE FROM memberships WHERE id = ?").run(membershipId);

    response.status(204).send();
  });

  app.get("/", (_request, response) => {
    response.send("API ProThai online.");
  });

  app.use((_request, response) => {
    response.status(404).json({
      status: "error",
      code: "NOT_FOUND",
      message: "Rota nao encontrada.",
    });
  });

  app.use((error, _request, response, _next) => {
    const sendError = (status, code, message, details) => {
      response.status(status).json({
        status: "error",
        code,
        message,
        ...(details ? { details } : {}),
      });
    };

    if (error instanceof SyntaxError && error.status === 400 && "body" in error) {
      sendError(400, "INVALID_JSON", "JSON da requisicao invalido.");
      return;
    }

    if (error.status) {
      sendError(error.status, error.code ?? "REQUEST_ERROR", error.message, error.details);
      return;
    }

    if (String(error.code ?? "").startsWith("SQLITE_CONSTRAINT")) {
      sendError(409, "CONFLICT", "Ja existe um registro com estes dados unicos.");
      return;
    }

    console.error(error);
    sendError(500, "INTERNAL_SERVER_ERROR", "Erro interno no servidor.");
  });
};

export { registerRoutes };
