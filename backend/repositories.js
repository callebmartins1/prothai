import { banco } from "./database.js";
import { mapMembership, mapPlan, mapStudent } from "./utils.js";

const buildWhereSql = (whereClauses) =>
  whereClauses.length ? `WHERE ${whereClauses.join(" AND ")}` : "";

const planSelectFields = `
  id,
  slug,
  name,
  price,
  billing_period AS billingPeriod,
  description,
  is_active AS isActive,
  created_at AS createdAt,
  updated_at AS updatedAt
`;

const studentSelectFields = `
  id,
  name,
  email,
  phone,
  created_at AS createdAt,
  updated_at AS updatedAt
`;

const membershipSelectFields = `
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
`;

const countRows = (sql, params) => banco.prepare(sql).get(params).count;

const listPlans = ({ search, isActive, limit, offset }) => {
  const whereClauses = [];
  const params = { limit, offset };

  if (search) {
    whereClauses.push(
      "(LOWER(name) LIKE @search OR LOWER(slug) LIKE @search OR LOWER(description) LIKE @search)",
    );
    params.search = search;
  }

  if (isActive !== undefined) {
    whereClauses.push("is_active = @isActive");
    params.isActive = isActive ? 1 : 0;
  }

  const whereSql = buildWhereSql(whereClauses);
  const total = countRows(`SELECT COUNT(*) AS count FROM plans ${whereSql}`, params);
  const data = banco
    .prepare(`
      SELECT ${planSelectFields}
      FROM plans
      ${whereSql}
      ORDER BY id ASC
      LIMIT @limit OFFSET @offset
    `)
    .all(params)
    .map(mapPlan);

  return { data, total };
};

const createPlan = (payload) => {
  const result = banco
    .prepare(`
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
    `)
    .run({
      ...payload,
      isActive: (payload.isActive ?? true) ? 1 : 0,
    });

  return result.lastInsertRowid;
};

const updatePlan = (planId, plan) =>
  banco
    .prepare(`
      UPDATE plans
      SET slug = @slug,
          name = @name,
          price = @price,
          billing_period = @billingPeriod,
          description = @description,
          is_active = @isActive,
          updated_at = CURRENT_TIMESTAMP
      WHERE id = @id
    `)
    .run({
      id: planId,
      ...plan,
      isActive: plan.isActive ? 1 : 0,
    });

const deactivatePlan = (planId) =>
  banco
    .prepare(`
      UPDATE plans
      SET is_active = 0,
          updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `)
    .run(planId);

const listStudents = ({ search, role, limit, offset }) => {
  const whereClauses = [];
  const params = { limit, offset };

  if (search) {
    whereClauses.push("(LOWER(name) LIKE @search OR LOWER(email) LIKE @search OR phone LIKE @search)");
    params.search = search;
  }

  if (role) {
    whereClauses.push("LOWER(role) = @role");
    params.role = role.toLowerCase();
  }

  const whereSql = buildWhereSql(whereClauses);
  const total = countRows(`SELECT COUNT(*) AS count FROM students ${whereSql}`, params);
  const data = banco
    .prepare(`
      SELECT ${studentSelectFields}
      FROM students
      ${whereSql}
      ORDER BY id ASC
      LIMIT @limit OFFSET @offset
    `)
    .all(params)
    .map(mapStudent);

  return { data, total };
};

const findStudentCredentialsById = (studentId) =>
  banco
    .prepare(`
      SELECT *
      FROM students
      WHERE id = ?
    `)
    .get(studentId);

const findExistingStudentContact = ({ email, phone }) =>
  banco
    .prepare(`
      SELECT email, phone
      FROM students
      WHERE LOWER(email) = @email
        OR phone = @phone
      LIMIT 1
    `)
    .get({ email, phone });

const createStudent = (payload) => {
  const result = banco
    .prepare(`
      INSERT INTO students (name, email, phone, password, role, updated_at)
      VALUES (@name, @email, @phone, @password, 'student', CURRENT_TIMESTAMP)
    `)
    .run(payload);

  return result.lastInsertRowid;
};

const updateStudent = (studentId, student) =>
  banco
    .prepare(`
      UPDATE students
      SET name = @name,
          email = @email,
          phone = @phone,
          password = @password,
          role = @role,
          updated_at = CURRENT_TIMESTAMP
      WHERE id = @id
    `)
    .run({
      id: studentId,
      ...student,
    });

const deleteStudentWithMemberships = (studentId) => {
  try {
    banco.exec("BEGIN");
    banco.prepare("DELETE FROM memberships WHERE student_id = ?").run(studentId);
    banco.prepare("DELETE FROM students WHERE id = ?").run(studentId);
    banco.exec("COMMIT");
  } catch (error) {
    banco.exec("ROLLBACK");
    throw error;
  }
};

const listStudentMemberships = (studentId) =>
  banco
    .prepare(`
      SELECT ${membershipSelectFields}
      FROM memberships m
      INNER JOIN students s ON s.id = m.student_id
      INNER JOIN plans p ON p.id = m.plan_id
      WHERE m.student_id = @studentId
      ORDER BY m.id DESC
    `)
    .all({ studentId })
    .map(mapMembership);

const listMemberships = ({ search, status, studentId, planId, limit, offset }) => {
  const whereClauses = [];
  const params = { limit, offset };

  if (search) {
    whereClauses.push(
      "(LOWER(s.name) LIKE @search OR LOWER(s.email) LIKE @search OR LOWER(p.name) LIKE @search OR LOWER(p.slug) LIKE @search)",
    );
    params.search = search;
  }

  if (status) {
    whereClauses.push("m.status = @status");
    params.status = status;
  }

  if (studentId) {
    whereClauses.push("m.student_id = @studentId");
    params.studentId = studentId;
  }

  if (planId) {
    whereClauses.push("m.plan_id = @planId");
    params.planId = planId;
  }

  const whereSql = buildWhereSql(whereClauses);
  const total = countRows(
    `
      SELECT COUNT(*) AS count
      FROM memberships m
      INNER JOIN students s ON s.id = m.student_id
      INNER JOIN plans p ON p.id = m.plan_id
      ${whereSql}
    `,
    params,
  );
  const data = banco
    .prepare(`
      SELECT ${membershipSelectFields}
      FROM memberships m
      INNER JOIN students s ON s.id = m.student_id
      INNER JOIN plans p ON p.id = m.plan_id
      ${whereSql}
      ORDER BY m.id DESC
      LIMIT @limit OFFSET @offset
    `)
    .all(params)
    .map(mapMembership);

  return { data, total };
};

const createMembership = (membership) => {
  const result = banco
    .prepare(`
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
    `)
    .run(membership);

  return result.lastInsertRowid;
};

const updateMembership = (membershipId, membership) =>
  banco
    .prepare(`
      UPDATE memberships
      SET student_id = @studentId,
          plan_id = @planId,
          status = @status,
          started_at = @startedAt,
          updated_at = CURRENT_TIMESTAMP,
          end_reason = @endReason
      WHERE id = @id
    `)
    .run({
      id: membershipId,
      ...membership,
    });

const deleteMembership = (membershipId) =>
  banco.prepare("DELETE FROM memberships WHERE id = ?").run(membershipId);

export {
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
};
