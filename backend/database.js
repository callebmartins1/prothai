import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const raizProjeto = path.resolve(__dirname, "..");

const usarMySQL = false;
const caminhoSqliteConfigurado = process.env.SQLITE_DB_PATH;
const caminhoSqlite = caminhoSqliteConfigurado
  ? path.resolve(raizProjeto, caminhoSqliteConfigurado)
  : path.resolve(raizProjeto, "./backend/data/muaythai.db");
const caminhoBanco = caminhoSqlite;
const tipoBanco = "sqlite";

let banco;

const criarBancoSqlite = () => {
  fs.mkdirSync(path.dirname(caminhoSqlite), { recursive: true });
  return new Database(caminhoSqlite);
};

banco = criarBancoSqlite();

const temColuna = (nomeTabela, nomeColuna) =>
  banco
    .prepare(`PRAGMA table_info(${nomeTabela})`)
    .all()
    .some((coluna) => coluna.name === nomeColuna);

const garantirColuna = (nomeTabela, nomeColuna, instrucao) => {
  if (!temColuna(nomeTabela, nomeColuna)) {
    banco.exec(instrucao);
  }
};

const criarEsquema = async () => {
  await banco.exec(`
    CREATE TABLE IF NOT EXISTS students (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      phone TEXT NOT NULL UNIQUE,
      password TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'student',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS plans (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      price REAL NOT NULL,
      billing_period TEXT NOT NULL,
      description TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS memberships (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id INTEGER NOT NULL,
      plan_id INTEGER NOT NULL,
      status TEXT NOT NULL,
      started_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      end_reason TEXT NOT NULL DEFAULT '',
      FOREIGN KEY (student_id) REFERENCES students (id),
      FOREIGN KEY (plan_id) REFERENCES plans (id)
    );

    CREATE UNIQUE INDEX IF NOT EXISTS idx_students_email ON students(email);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_students_phone ON students(phone);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_plans_slug ON plans(slug);
    CREATE INDEX IF NOT EXISTS idx_memberships_student_id ON memberships(student_id);
    CREATE INDEX IF NOT EXISTS idx_memberships_plan_id ON memberships(plan_id);
    CREATE INDEX IF NOT EXISTS idx_memberships_status ON memberships(status);
  `);
};

const normalizarEsquemaLegado = async () => {
  if (usarMySQL) {
    return;
  }

  garantirColuna(
    "students",
    "role",
    "ALTER TABLE students ADD COLUMN role TEXT NOT NULL DEFAULT 'student';",
  );
  garantirColuna(
    "students",
    "updated_at",
    "ALTER TABLE students ADD COLUMN updated_at TEXT;",
  );
  garantirColuna(
    "plans",
    "is_active",
    "ALTER TABLE plans ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1;",
  );
  garantirColuna(
    "plans",
    "updated_at",
    "ALTER TABLE plans ADD COLUMN updated_at TEXT;",
  );
  garantirColuna(
    "memberships",
    "end_reason",
    "ALTER TABLE memberships ADD COLUMN end_reason TEXT NOT NULL DEFAULT '';",
  );
};

const planosPadrao = [
  {
    slug: "starter",
    name: "Starter",
    price: 129.9,
    billingPeriod: "mes",
    description: "Plano de entrada com duas aulas por semana.",
  },
  {
    slug: "fighter",
    name: "Fighter",
    price: 189.9,
    billingPeriod: "mes",
    description: "Plano mais escolhido com aulas ilimitadas.",
  },
  {
    slug: "champion",
    name: "Champion",
    price: 279.9,
    billingPeriod: "mes",
    description: "Plano premium com foco em performance.",
  },
];

const usuariosPadrao = [
  {
    name: "Administrador ProThai",
    email: "admin@prothai.com.br",
    phone: "(11) 90000-0000",
    password: "admin123",
    role: "admin",
  },
  {
    name: "Kaique Demo",
    email: "demo@warriorsclub.com.br",
    phone: "(11) 97777-8844",
    password: "1234",
    role: "student",
  },
];

const inserirPlanosPadrao = async () => {
  const sqlInsercao = usarMySQL
    ? `INSERT IGNORE INTO plans (slug, name, price, billing_period, description) VALUES (@slug, @name, @price, @billingPeriod, @description)`
    : `INSERT OR IGNORE INTO plans (slug, name, price, billing_period, description) VALUES (@slug, @name, @price, @billingPeriod, @description)`;

  const inserirPlano = banco.prepare(sqlInsercao);

  for (const plano of planosPadrao) {
    await inserirPlano.run(plano);
  }
};

const inserirUsuariosPadrao = async () => {
  const buscarAlunoPorEmail = banco.prepare(`
    SELECT id, password, role
    FROM students
    WHERE email = ?
  `);

  const inserirAluno = banco.prepare(`
    INSERT INTO students (name, email, phone, password, role, updated_at)
    VALUES (@name, @email, @phone, @password, @role, CURRENT_TIMESTAMP)
  `);

  const atualizarSenhaERole = banco.prepare(`
    UPDATE students
    SET password = @password,
        role = @role,
        updated_at = CURRENT_TIMESTAMP
    WHERE id = @id
  `);

  for (const usuario of usuariosPadrao) {
    const usuarioExistente = await buscarAlunoPorEmail.get(usuario.email);

    if (!usuarioExistente) {
      await inserirAluno.run(usuario);
      continue;
    }

    if (!usuarioExistente.role || String(usuarioExistente.password ?? "").startsWith("scrypt$")) {
      await atualizarSenhaERole.run({
        id: usuarioExistente.id,
        password: usuario.password,
        role: usuario.role,
      });
      continue;
    }
  }
};

const normalizarTimestamps = async () => {
  await banco.exec(`
    UPDATE students
    SET role = COALESCE(NULLIF(role, ''), 'student'),
        updated_at = COALESCE(NULLIF(updated_at, ''), created_at, CURRENT_TIMESTAMP);

    UPDATE plans
    SET is_active = COALESCE(is_active, 1),
        updated_at = COALESCE(NULLIF(updated_at, ''), created_at, CURRENT_TIMESTAMP);

    UPDATE memberships
    SET end_reason = COALESCE(end_reason, '');
  `);
};

const inicializarBanco = async () => {
  if (!usarMySQL) {
    banco.pragma("journal_mode = WAL");
    banco.pragma("foreign_keys = ON");
  }

  await criarEsquema();
  await normalizarEsquemaLegado();
  await inserirPlanosPadrao();
  await inserirUsuariosPadrao();
  await normalizarTimestamps();
};

const verificarConexaoBanco = async () => {
  const linha = await banco.prepare("SELECT 1 AS ok").get();
  return linha?.ok === 1;
};

export { banco, caminhoBanco, inicializarBanco, tipoBanco, verificarConexaoBanco };
