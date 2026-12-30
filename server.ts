import express from "express";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { createServer as createViteServer } from "vite";
import { config } from "./server/config.js";
import { db } from "./server/db.js";
import { seedIfEmpty } from "./server/seed.js";
import apiRouter from "./server/routes.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function bootstrap() {
  const app = express();
  app.set("trust proxy", true);

  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    next();
  });

  app.use(express.json({ limit: "2mb" }));

  // Initialize MongoDB (or fallback in-memory preview store) and seed initial records
  await db.init();
  await seedIfEmpty();

  // Mount REST API routes
  app.use("/api", apiRouter);

  // Unknown API route returns JSON 404
  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "API_NOT_FOUND", message: "API endpoint not found." });
  });

  const isProd = process.env.NODE_ENV === "production";
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, "dist");
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get("*", (_req, res) => {
        res.sendFile(path.join(distPath, "index.html"));
      });
    }
  }

  const host = process.env.HOST?.trim() || "0.0.0.0";
  const server = app.listen(config.port, host, () => {
    const status = db.getStatus();
    console.log(
      `[PulseVault PHRMS] Running on http://${host === "0.0.0.0" ? "localhost" : host}:${config.port} | DB: ${status.engine} (${status.dbName})`
    );
  });

  server.on("error", (err: NodeJS.ErrnoException) => {
    if (err.code === "EADDRINUSE") {
      console.error(
        `[PulseVault PHRMS] Port ${config.port} is already in use. Open http://localhost:${config.port} or close the other app using port ${config.port}.`
      );
      process.exit(1);
    }
    console.error("[PulseVault PHRMS] Server error:", err);
    process.exit(1);
  });
}

bootstrap().catch((err) => {
  console.error("[PulseVault PHRMS] Fatal startup error:", err);
  process.exit(1);
});
