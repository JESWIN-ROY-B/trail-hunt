import "dotenv/config";
import { createServer } from "node:http";
import { resolve } from "node:path";
import express from "express";
import helmet from "helmet";
import { ipKeyGenerator, rateLimit } from "express-rate-limit";
import { Server } from "socket.io";
import { cookieFromRequest, TEAM_COOKIE } from "./auth.js";
import { prisma, ensureEvent } from "./db.js";
import { errorHandler } from "./http.js";
import { teamRouter } from "./routes/team.js";
import { adminRouter } from "./routes/admin.js";
import { installSocketHandlers } from "./realtime/socket.js";
import { submissionLimitKey } from "./submission-limit.js";

const app = express();
app.set("trust proxy", 1);
app.disable("x-powered-by");
app.use(helmet({ contentSecurityPolicy: false, crossOriginEmbedderPolicy: false }));
app.use(express.json({ limit: "300kb" }));
app.get("/healthz", (_request, response) => response.status(200).json({ ok: true, service: "trail-hunt-api", databaseConfigured: Boolean(process.env.DATABASE_URL) }));
const loginLimiter = rateLimit({ windowMs: 60_000, limit: 10, standardHeaders: "draft-8", legacyHeaders: false, message: { error: "Too many sign-in attempts. Try again shortly." } });
const createSubmissionLimiter = () => rateLimit({
  windowMs: 60_000,
  limit: 12,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  keyGenerator: (request) => submissionLimitKey(cookieFromRequest(request, TEAM_COOKIE), ipKeyGenerator(request.ip || "127.0.0.1")),
  message: { error: "Too many submissions for this team. Try again shortly." },
});
const puzzleSubmissionLimiter = createSubmissionLimiter();
const locationCodeSubmissionLimiter = createSubmissionLimiter();
app.use("/api/team/login", loginLimiter);
app.use("/api/team/join", loginLimiter);
app.use("/api/admin/login", loginLimiter);
app.use("/api/team/submit-puzzle", puzzleSubmissionLimiter);
app.use("/api/team/submit-code", locationCodeSubmissionLimiter);
app.use("/api/team", teamRouter);
app.use("/api/admin", adminRouter);

const httpServer = createServer(app);
const io = new Server(httpServer, { serveClient: false, maxHttpBufferSize: 256 * 1024, pingInterval: 20_000, pingTimeout: 20_000, connectionStateRecovery: { maxDisconnectionDuration: 90_000, skipMiddlewares: false } });
const stopOutbox = installSocketHandlers(io);

const webRoot = resolve(process.cwd(), "apps/web");
if (process.env.NODE_ENV !== "production") {
  const { createServer: createViteServer } = await import("vite");
  const vite = await createViteServer({ configFile: resolve(webRoot, "vite.config.ts"), server: { middlewareMode: true, hmr: { server: httpServer } }, appType: "spa" });
  app.use(vite.middlewares);
} else {
  const dist = resolve(process.cwd(), "apps/web/dist");
  app.use(express.static(dist, { index: false, maxAge: "1h" }));
  app.get("*splat", (_request, response, next) => response.sendFile(resolve(dist, "index.html"), (error) => error ? next(error) : undefined));
}
app.use(errorHandler);

const port = Number(process.env.PORT ?? 3000);
const server = httpServer.listen(port, "0.0.0.0", () => console.log(`Trail Hunt Vite/Express server listening on ${port}`));
if (process.env.DATABASE_URL) {
  void ensureEvent().then(() => console.log("PostgreSQL event state ready")).catch((error) => console.error("PostgreSQL initialization failed", error));
} else {
  console.warn("DATABASE_URL is unset; REST routes requiring PostgreSQL are unavailable until configured.");
}

async function shutdown(signal: string) {
  console.log(`${signal} received; closing Trail Hunt services`);
  stopOutbox(); io.close(); server.close(); await prisma.$disconnect(); process.exit(0);
}
process.once("SIGINT", () => void shutdown("SIGINT"));
process.once("SIGTERM", () => void shutdown("SIGTERM"));
