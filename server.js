import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import cors from "cors";
import express from "express";
import { inicializarBanco } from "./backend/database.js";
import { registerRoutes } from "./backend/routes.js";

const currentFilePath = fileURLToPath(import.meta.url);
const currentDirectory = path.dirname(currentFilePath);
const frontendBuildDirectory = path.join(currentDirectory, "frontend", "build");
const frontendBuildEntry = path.join(frontendBuildDirectory, "index.html");

const parseMultipartFormData = (body, contentType) => {
  const boundary = contentType.match(/boundary=([^;]+)/)?.[1];

  if (!boundary) {
    return null;
  }

  const payload = {};
  const parts = body.split(`--${boundary}`);

  for (const part of parts) {
    const name = part.match(/name="([^"]+)"/)?.[1];

    if (!name) {
      continue;
    }

    const value = part.split(/\r?\n\r?\n/).slice(1).join("\n\n").replace(/\r?\n--$/, "").trim();

    payload[name] = value;
  }

  return Object.keys(payload).length ? payload : null;
};

const normalizeTextPayload = (request, _response, next) => {
  if (typeof request.body !== "string") {
    next();
    return;
  }

  const rawBody = request.body.trim();
  const contentType = String(request.headers["content-type"] ?? "");
  const normalizedContentType = contentType.toLowerCase();

  if (!rawBody) {
    request.body = {};
    next();
    return;
  }

  if (rawBody.startsWith("{") || rawBody.startsWith("[")) {
    request.body = JSON.parse(rawBody);
    next();
    return;
  }

  if (normalizedContentType.includes("multipart/form-data")) {
    request.body = parseMultipartFormData(request.body, contentType) ?? {};
    next();
    return;
  }

  request.body = Object.fromEntries(new URLSearchParams(rawBody));
  next();
};

const createApp = async () => {
  await inicializarBanco();

  const app = express();
  const rawCorsOrigin =
    process.env.CORS_ORIGIN ??
    "http://localhost:3000,http://127.0.0.1:3000,http://localhost:5173,http://127.0.0.1:5173";
  const corsOrigin = rawCorsOrigin.includes(",")
    ? rawCorsOrigin.split(",").map((origin) => origin.trim())
    : rawCorsOrigin;
  const hasFrontendBuild = fs.existsSync(frontendBuildEntry);

  app.use(
    cors({
      origin: corsOrigin,
    }),
  );
  app.use(express.json({ limit: "100kb" }));
  app.use(express.urlencoded({ extended: false, limit: "100kb" }));
  app.use(express.text({ limit: "100kb", type: "*/*" }));
  app.use(normalizeTextPayload);

  if (hasFrontendBuild) {
    app.use(express.static(frontendBuildDirectory));
  }

  app.locals.hasFrontendBuild = hasFrontendBuild;
  registerRoutes(app);

  return app;
};

if (process.argv[1] === currentFilePath) {
  const app = await createApp();
  const port = Number(process.env.PORT ?? 3333);

  app.listen(port, () => {
    console.log(`API ProThai rodando em http://localhost:${port}`);

    if (app.locals.hasFrontendBuild) {
      console.log(`Frontend ProThai disponivel em http://localhost:${port}`);
    }
  });
}

export { createApp };
