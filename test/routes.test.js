import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, beforeEach, describe, it } from "node:test";

let banco;
let inicializarBanco;
let server;
let baseUrl;
let testDatabaseDirectory;

const resetDatabase = () => {
  banco.exec(`
    DELETE FROM memberships;
    DELETE FROM students;
    DELETE FROM plans;
    DELETE FROM sqlite_sequence WHERE name IN ('memberships', 'students', 'plans');
  `);
};

const apiRequest = async (path, options = {}) => {
  const headers = { ...(options.headers ?? {}) };
  const requestOptions = {
    method: options.method ?? "GET",
    headers,
  };

  if (Object.hasOwn(options, "body")) {
    requestOptions.body = JSON.stringify(options.body);
    requestOptions.headers["content-type"] = "application/json";
  }

  if (Object.hasOwn(options, "rawBody")) {
    requestOptions.body = options.rawBody;
  }

  const response = await fetch(`${baseUrl}${path}`, requestOptions);
  const text = await response.text();

  return {
    status: response.status,
    body: text ? JSON.parse(text) : null,
  };
};

const createPlan = async (overrides = {}) => {
  const response = await apiRequest("/api/plans", {
    method: "POST",
    body: {
      name: "Plano Teste",
      price: 150,
      billingPeriod: "mes",
      description: "Plano usado nos testes.",
      ...overrides,
    },
  });

  assert.equal(response.status, 201);
  return response.body.data;
};

const createStudent = async (overrides = {}) => {
  const response = await apiRequest("/api/students", {
    method: "POST",
    body: {
      name: "Aluno Teste",
      email: "aluno.teste@example.com",
      phone: "(11) 99999-0000",
      password: "1234",
      ...overrides,
    },
  });

  assert.equal(response.status, 201);
  return response.body.data;
};

before(async () => {
  testDatabaseDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "prothai-test-"));
  process.env.SQLITE_DB_PATH = path.join(testDatabaseDirectory, "muaythai.test.db");

  const databaseModule = await import("../backend/database.js");
  const serverModule = await import("../server.js");

  banco = databaseModule.banco;
  inicializarBanco = databaseModule.inicializarBanco;

  await inicializarBanco();
  resetDatabase();
  await inicializarBanco();

  const app = await serverModule.createApp();

  await new Promise((resolve) => {
    server = app.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      baseUrl = `http://127.0.0.1:${port}`;
      resolve();
    });
  });
});

beforeEach(() => {
  resetDatabase();
});

after(async () => {
  if (server) {
    await new Promise((resolve, reject) => {
      server.close((error) => {
        if (error) reject(error);
        else resolve();
      });
    });
  }

  if (banco?.open) {
    banco.close();
  }

  if (testDatabaseDirectory) {
    fs.rmSync(testDatabaseDirectory, { recursive: true, force: true });
  }
});

describe("API ProThai", () => {
  it("retorna health check com banco conectado", async () => {
    const response = await apiRequest("/api/health");

    assert.equal(response.status, 200);
    assert.equal(response.body.status, "ok");
    assert.equal(response.body.database, "connected");
  });

  it("padroniza erro para JSON invalido", async () => {
    const response = await apiRequest("/api/plans", {
      method: "POST",
      headers: { "content-type": "application/json" },
      rawBody: "{ invalid",
    });

    assert.equal(response.status, 400);
    assert.deepEqual(response.body, {
      status: "error",
      code: "INVALID_JSON",
      message: "JSON da requisicao invalido.",
    });
  });

  it("aceita payload JSON mesmo quando enviado como text/plain", async () => {
    const response = await apiRequest("/api/students", {
      method: "POST",
      headers: { "content-type": "text/plain" },
      rawBody: JSON.stringify({
        name: "Aluno Text Plain",
        email: "text.plain@example.com",
        phone: "(11) 96666-1111",
        password: "1234",
      }),
    });

    assert.equal(response.status, 201);
    assert.equal(response.body.status, "success");
    assert.equal(response.body.data.email, "text.plain@example.com");
  });

  it("aceita cadastro de aluno enviado como form-data simples", async () => {
    const boundary = "----prothai-test-boundary";
    const fields = {
      name: "Aluno Form Data",
      email: "form.data@example.com",
      phone: "(11) 96666-2222",
      password: "1234",
    };
    const rawBody = [
      ...Object.entries(fields).flatMap(([name, value]) => [
        `--${boundary}`,
        `Content-Disposition: form-data; name="${name}"`,
        "",
        value,
      ]),
      `--${boundary}--`,
      "",
    ].join("\r\n");

    const response = await apiRequest("/api/students", {
      method: "POST",
      headers: { "content-type": `multipart/form-data; boundary=${boundary}` },
      rawBody,
    });

    assert.equal(response.status, 201);
    assert.equal(response.body.status, "success");
    assert.equal(response.body.data.email, fields.email);
  });

  it("aceita cadastro de aluno enviado por query string quando o body esta vazio", async () => {
    const searchParams = new URLSearchParams({
      name: "Aluno Query",
      email: "query.student@example.com",
      phone: "(11) 96666-3333",
      password: "1234",
    });

    const response = await apiRequest(`/api/students?${searchParams.toString()}`, {
      method: "POST",
    });

    assert.equal(response.status, 201);
    assert.equal(response.body.status, "success");
    assert.equal(response.body.data.email, "query.student@example.com");
  });

  it("valida payload obrigatorio ao criar plano", async () => {
    const response = await apiRequest("/api/plans", {
      method: "POST",
      body: {
        name: "",
        price: -1,
      },
    });

    assert.equal(response.status, 400);
    assert.equal(response.body.status, "error");
    assert.equal(response.body.code, "VALIDATION_ERROR");
  });

  it("rejeita campos nao permitidos em aluno", async () => {
    const response = await apiRequest("/api/students", {
      method: "POST",
      body: {
        name: "Aluno Teste",
        email: "aluno.teste@example.com",
        phone: "(11) 99999-0000",
        password: "1234",
        role: "admin",
      },
    });

    assert.equal(response.status, 400);
    assert.equal(response.body.code, "VALIDATION_ERROR");
    assert.deepEqual(response.body.details, { fields: ["role"] });
  });

  it("cria aluno e permite login sem expor senha", async () => {
    const student = await createStudent();
    const response = await apiRequest("/api/auth/login", {
      method: "POST",
      body: {
        identifier: student.email,
        password: "1234",
      },
    });

    assert.equal(response.status, 200);
    assert.equal(response.body.status, "success");
    assert.equal(response.body.data.email, student.email);
    assert.equal(Object.hasOwn(response.body.data, "password"), false);
  });

  it("retorna validacao no login quando o payload esta vazio", async () => {
    const response = await apiRequest("/api/auth/login", {
      method: "POST",
    });

    assert.equal(response.status, 400);
    assert.deepEqual(response.body, {
      status: "error",
      code: "VALIDATION_ERROR",
      message: "Informe identificador e senha.",
    });
  });

  it("aceita login por query string quando o body esta vazio", async () => {
    const student = await createStudent({
      email: "query.login@example.com",
      phone: "(11) 96666-4444",
      password: "1234",
    });
    const searchParams = new URLSearchParams({
      identifier: student.email,
      password: "1234",
    });

    const response = await apiRequest(
      `/api/auth/login?${searchParams.toString()}`,
      {
        method: "POST",
      },
    );

    assert.equal(response.status, 200);
    assert.equal(response.body.status, "success");
    assert.equal(response.body.data.email, student.email);
    assert.equal(Object.hasOwn(response.body.data, "password"), false);
  });

  it("retorna conflito ao criar aluno com email ou telefone ja cadastrado", async () => {
    await createStudent();
    const response = await apiRequest("/api/students", {
      method: "POST",
      body: {
        name: "Aluno Duplicado",
        email: "aluno.teste@example.com",
        phone: "(11) 99999-0000",
        password: "1234",
      },
    });

    assert.equal(response.status, 409);
    assert.deepEqual(response.body, {
      status: "error",
      code: "CONFLICT",
      message: "Aluno ja cadastrado com este email ou telefone.",
      details: {
        fields: ["email", "phone"],
      },
    });
  });

  it("cria matricula e bloqueia segunda matricula ativa do mesmo aluno", async () => {
    const plan = await createPlan();
    const student = await createStudent();

    const firstMembership = await apiRequest("/api/memberships", {
      method: "POST",
      body: {
        studentId: student.id,
        planId: plan.id,
        status: "ativa",
      },
    });

    assert.equal(firstMembership.status, 201);
    assert.equal(firstMembership.body.data.studentId, student.id);

    const secondMembership = await apiRequest("/api/memberships", {
      method: "POST",
      body: {
        studentId: student.id,
        planId: plan.id,
        status: "ativa",
      },
    });

    assert.equal(secondMembership.status, 409);
    assert.equal(secondMembership.body.code, "CONFLICT");
  });

  it("aceita criar matricula por query string quando o body esta vazio", async () => {
    const plan = await createPlan({ name: "Plano Query", slug: "plano-query" });
    const student = await createStudent({
      email: "membership.query@example.com",
      phone: "(11) 96666-5555",
    });
    const searchParams = new URLSearchParams({
      studentId: String(student.id),
      planId: String(plan.id),
      status: "ativa",
    });

    const response = await apiRequest(`/api/memberships?${searchParams.toString()}`, {
      method: "POST",
    });

    assert.equal(response.status, 201);
    assert.equal(response.body.status, "success");
    assert.equal(response.body.data.studentId, student.id);
    assert.equal(response.body.data.planId, plan.id);
  });

  it("usa 404 padronizado para rota inexistente", async () => {
    const response = await apiRequest("/api/rota-inexistente");

    assert.equal(response.status, 404);
    assert.deepEqual(response.body, {
      status: "error",
      code: "NOT_FOUND",
      message: "Rota nao encontrada.",
    });
  });
});
