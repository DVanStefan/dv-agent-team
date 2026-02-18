import crypto from "crypto";
import fs from "fs";
import http from "http";
import path from "path";
import { createOpenAIClient } from "./openai-client.js";
import { createPersistence } from "./persistence.js";
import { loadPolicy } from "./policy.js";
import { loadSessionMessages } from "./session.js";
import { createSessionId, runWorkflow } from "./workflow.js";

function parseJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
      if (raw.length > 1_000_000) reject(new Error("Request body too large."));
    });
    req.on("end", () => {
      if (!raw.trim()) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error("Invalid JSON body."));
      }
    });
    req.on("error", reject);
  });
}

function sendJson(res, statusCode, value) {
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(value));
}

function isAuthEnabled() {
  return Boolean(process.env.DASHBOARD_PASSWORD);
}

function validateAuth(req, body) {
  if (!isAuthEnabled()) return true;
  const tokenFromHeader = req.headers["x-dv-auth"];
  const tokenFromBody = body?.authToken;
  const password = process.env.DASHBOARD_PASSWORD;
  return tokenFromHeader === password || tokenFromBody === password;
}

function validateApiKey(req, body) {
  const key = process.env.DASHBOARD_API_KEY || "";
  if (!key) return true;
  return req.headers["x-dv-api-key"] === key || body?.apiKey === key;
}

function htmlPage() {
  return `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>DV Agent Command Center</title>
  <style>
    :root {
      --bg: #f5f7f1;
      --panel: #ffffff;
      --ink: #1f2a1f;
      --muted: #5f6d61;
      --line: #d7dfd2;
      --accent: #0f766e;
      --accent-soft: #e2f4f2;
      --warn: #7f1d1d;
      --warn-soft: #fee2e2;
      --mono: "Consolas", "SFMono-Regular", Menlo, monospace;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: "Segoe UI", "Trebuchet MS", sans-serif;
      color: var(--ink);
      background:
        radial-gradient(circle at 8% 8%, #edf7ed 0%, transparent 34%),
        radial-gradient(circle at 90% 0%, #e6f3f6 0%, transparent 38%),
        var(--bg);
    }
    .wrap { max-width: 1320px; margin: 0 auto; padding: 18px; }
    .top {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 12px;
      gap: 12px;
    }
    .brand { display: flex; align-items: center; gap: 12px; }
    .logo {
      height: 52px;
      border: 1px solid var(--line);
      border-radius: 8px;
      background: #fff;
      padding: 3px 8px;
      object-fit: contain;
    }
    h1 { margin: 0; font-size: 28px; letter-spacing: 0.3px; }
    .muted { color: var(--muted); font-size: 12px; }
    .grid {
      display: grid;
      grid-template-columns: 320px 1fr;
      gap: 12px;
    }
    .panel {
      background: var(--panel);
      border: 1px solid var(--line);
      border-radius: 12px;
      padding: 12px;
      box-shadow: 0 10px 22px rgba(8, 28, 20, 0.05);
    }
    .composer textarea {
      width: 100%;
      min-height: 88px;
      border: 1px solid var(--line);
      border-radius: 8px;
      padding: 8px;
      resize: vertical;
      font: inherit;
    }
    .row { display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-top: 8px; }
    button {
      border: 1px solid var(--line);
      border-radius: 8px;
      background: #fff;
      padding: 7px 11px;
      cursor: pointer;
      font-weight: 600;
    }
    button.primary {
      border-color: #0c5e57;
      color: #fff;
      background: linear-gradient(180deg, #0f766e, #0c5e57);
    }
    button:disabled { opacity: 0.6; cursor: not-allowed; }
    .status {
      margin-top: 8px;
      padding: 8px;
      border: 1px solid var(--line);
      border-radius: 8px;
      font-size: 12px;
      background: #f8faf6;
    }
    .status.err { color: var(--warn); border-color: #fecaca; background: var(--warn-soft); }
    .session {
      border: 1px solid var(--line);
      border-radius: 9px;
      padding: 8px;
      margin-bottom: 8px;
      cursor: pointer;
      background: #fff;
    }
    .session:hover { background: #fbfefb; }
    .session.active { border-color: var(--accent); box-shadow: inset 0 0 0 1px var(--accent); }
    .score {
      display: inline-block;
      font-size: 11px;
      border-radius: 999px;
      padding: 2px 8px;
      background: var(--accent-soft);
      color: #0f5f58;
      margin-top: 6px;
    }
    .card {
      border: 1px solid var(--line);
      border-radius: 10px;
      padding: 10px;
      background: #fff;
      margin-bottom: 10px;
    }
    .card h3 { margin: 0 0 6px; font-size: 15px; color: #114c5a; }
    .label { font-size: 11px; color: var(--muted); text-transform: uppercase; letter-spacing: 0.3px; margin-bottom: 3px; }
    .timeline { display: grid; gap: 8px; }
    .step {
      border: 1px solid var(--line);
      border-radius: 9px;
      padding: 8px;
      background: #fff;
    }
    .step-head { display: flex; justify-content: space-between; gap: 8px; align-items: center; }
    .pill {
      font-size: 11px;
      border: 1px solid var(--line);
      border-radius: 999px;
      padding: 2px 7px;
      background: #f7faf6;
    }
    .pill.fail { background: #fee2e2; border-color: #fecaca; color: #7f1d1d; }
    pre {
      margin: 0;
      white-space: pre-wrap;
      border: 1px solid var(--line);
      border-radius: 8px;
      padding: 8px;
      background: #fbfcfa;
      max-height: 420px;
      overflow: auto;
      font-size: 12px;
      font-family: var(--mono);
    }
    details { margin-top: 8px; }
    summary { cursor: pointer; color: #155e75; font-size: 12px; }
    .login {
      position: fixed;
      inset: 0;
      background: rgba(20, 27, 20, 0.45);
      display: none;
      align-items: center;
      justify-content: center;
      z-index: 20;
    }
    .login-card {
      width: 360px;
      max-width: calc(100vw - 24px);
      background: #fff;
      border-radius: 12px;
      border: 1px solid var(--line);
      padding: 14px;
    }
    .login-card input {
      width: 100%;
      border: 1px solid var(--line);
      border-radius: 8px;
      padding: 8px;
      font: inherit;
    }
    @media (max-width: 1000px) {
      .grid { grid-template-columns: 1fr; }
    }
  </style>
</head>
<body>
  <div class="wrap">
    <div class="top">
      <div class="brand">
        <img id="logo" class="logo" src="/assets/destination-vancouver-logo.png" alt="Destination Vancouver logo" />
        <h1>DV Agent Command Center</h1>
      </div>
      <div class="muted">Simple workspace for assigning work and reviewing team output</div>
    </div>

    <div class="grid">
      <div class="panel">
        <h3 style="margin:0 0 10px;">Sessions</h3>
        <div id="sessions"></div>
      </div>

      <div class="panel">
        <div class="composer card">
          <h3>Ask The Team</h3>
          <textarea id="prompt" placeholder="Describe what you want the team to do."></textarea>
          <div class="row">
            <label class="muted"><input type="checkbox" id="newSession"> Start new session</label>
            <button id="runBtn" class="primary">Run Team</button>
          </div>
          <div id="status" class="status">Ready.</div>
        </div>

        <div class="card">
          <h3>Current Output</h3>
          <div id="finalText" class="muted">No session selected.</div>
        </div>

        <div class="card">
          <h3>Agent Timeline</h3>
          <div id="timeline" class="timeline"></div>
        </div>

        <details>
          <summary>Show technical details</summary>
          <div style="margin-top:8px; display:grid; gap:8px;">
            <pre id="summaryJson">{}</pre>
            <pre id="pipelineJson">{}</pre>
          </div>
        </details>
      </div>
    </div>
  </div>

  <div id="login" class="login">
    <div class="login-card">
      <h3 style="margin-top:0;">Sign In</h3>
      <div class="muted" style="margin-bottom:8px;">Enter dashboard password.</div>
      <input id="passwordInput" type="password" placeholder="Password" />
      <div class="row">
        <span></span>
        <button id="loginBtn" class="primary">Continue</button>
      </div>
      <div id="loginStatus" class="status" style="margin-top:8px;">Waiting for password.</div>
    </div>
  </div>

  <script>
    let sessions = [];
    let current = null;
    let selectedSessionId = "";
    let busy = false;
    let currentJobId = "";
    const authToken = { value: localStorage.getItem("dv_auth_token") || "" };

    function escapeHtml(text) {
      return String(text || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    }

    function clip(text, max = 260) {
      const v = String(text || "").trim();
      return v.length <= max ? v : (v.slice(0, max) + "...");
    }

    function setStatus(text, isErr = false) {
      const el = document.getElementById("status");
      el.textContent = text;
      el.className = "status" + (isErr ? " err" : "");
    }

    function setBusy(v) {
      busy = v;
      document.getElementById("runBtn").disabled = v;
    }

    async function apiFetch(url, options = {}) {
      const opts = { ...options, headers: { ...(options.headers || {}) } };
      if (authToken.value) opts.headers["x-dv-auth"] = authToken.value;
      const res = await fetch(url, opts);
      if (res.status === 401) {
        showLogin();
        throw new Error("Authentication required.");
      }
      return res;
    }

    async function loadSessions() {
      const res = await apiFetch("/api/sessions");
      sessions = await res.json();
      if (!selectedSessionId && sessions.length > 0) selectedSessionId = sessions[0].sessionId;
      renderSessionList();
      if (selectedSessionId) await loadSession(selectedSessionId);
    }

    function renderSessionList() {
      const root = document.getElementById("sessions");
      root.innerHTML = "";
      sessions.forEach((s) => {
        const div = document.createElement("div");
        div.className = "session" + (s.sessionId === selectedSessionId ? " active" : "");
        div.innerHTML =
          "<div><strong>" + escapeHtml(s.sessionId) + "</strong></div>" +
          "<div class='muted'>" + escapeHtml(clip(s.userRequest, 80)) + "</div>" +
          "<div class='muted'>" + escapeHtml(s.completedAt || "in progress") + "</div>" +
          (s.overallScore !== null ? ("<span class='score'>Score " + escapeHtml(s.overallScore) + "</span>") : "");
        div.onclick = async () => {
          selectedSessionId = s.sessionId;
          renderSessionList();
          await loadSession(s.sessionId);
        };
        root.appendChild(div);
      });
      if (sessions.length === 0) {
        root.innerHTML = "<div class='muted'>No sessions yet.</div>";
      }
    }

    async function loadSession(sessionId) {
      const res = await apiFetch("/api/session/" + encodeURIComponent(sessionId));
      current = await res.json();
      renderCurrent();
    }

    function renderCurrent() {
      if (!current) return;
      document.getElementById("finalText").textContent = current.final || "(No final output yet)";
      const steps = (current.events || []).filter((e) => e.type === "agent_step");
      const timeline = document.getElementById("timeline");
      if (steps.length === 0) {
        timeline.innerHTML = "<div class='muted'>No agent steps yet.</div>";
      } else {
        timeline.innerHTML = steps.map((step, idx) => {
          const pf = step.structured?.passFail || "N/A";
          const failClass = String(pf).toLowerCase() === "fail" ? " fail" : "";
          return "<div class='step'>" +
            "<div class='step-head'>" +
              "<strong>" + (idx + 1) + ". [" + escapeHtml(step.stage || "") + "] " + escapeHtml(step.agentName || step.agentId || "agent") + "</strong>" +
              "<span class='pill" + failClass + "'>" + escapeHtml(pf) + "</span>" +
            "</div>" +
            "<div class='muted'>" + escapeHtml(clip(step.structured?.summary || step.structured?.decision?.decision || step.output || "", 260)) + "</div>" +
            "</div>";
        }).join("");
      }
      document.getElementById("summaryJson").textContent = JSON.stringify({
        sessionId: current.sessionId,
        evaluation: current.evaluation,
        decisions: current.decisions
      }, null, 2);
      document.getElementById("pipelineJson").textContent = JSON.stringify(current.pipeline || {}, null, 2);
    }

    async function pollJob(jobId) {
      currentJobId = jobId;
      for (;;) {
        const res = await apiFetch("/api/job/" + encodeURIComponent(jobId));
        const job = await res.json();
        if (job.status === "queued") {
          setStatus("Queued. Waiting for worker...");
        } else if (job.status === "running") {
          setStatus("Running team workflow...");
        } else if (job.status === "failed") {
          setStatus("Run failed: " + (job.error || "Unknown error"), true);
          setBusy(false);
          return;
        } else if (job.status === "done") {
          setStatus("Run completed.");
          selectedSessionId = job.sessionId || selectedSessionId;
          await loadSessions();
          setBusy(false);
          return;
        }
        await new Promise((r) => setTimeout(r, 1300));
      }
    }

    async function runTeam() {
      if (busy) return;
      const text = String(document.getElementById("prompt").value || "").trim();
      if (!text) {
        setStatus("Enter a request first.", true);
        return;
      }
      setBusy(true);
      try {
        const payload = {
          text,
          sessionId: document.getElementById("newSession").checked ? "" : selectedSessionId,
          newSession: document.getElementById("newSession").checked
        };
        const res = await apiFetch("/api/message", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Run enqueue failed.");
        document.getElementById("prompt").value = "";
        document.getElementById("newSession").checked = false;
        await pollJob(data.jobId);
      } catch (err) {
        setStatus(String(err.message || err), true);
        setBusy(false);
      }
    }

    function showLogin() {
      document.getElementById("login").style.display = "flex";
    }

    function hideLogin() {
      document.getElementById("login").style.display = "none";
    }

    async function validateLogin() {
      const pwd = document.getElementById("passwordInput").value;
      const status = document.getElementById("loginStatus");
      status.textContent = "Checking...";
      try {
        const res = await fetch("/api/auth/check", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ authToken: pwd }),
        });
        const data = await res.json();
        if (!res.ok || !data.ok) {
          status.textContent = "Password invalid.";
          status.className = "status err";
          return;
        }
        authToken.value = pwd;
        localStorage.setItem("dv_auth_token", pwd);
        status.textContent = "Authenticated.";
        status.className = "status";
        hideLogin();
        await loadSessions();
      } catch (err) {
        status.textContent = "Auth check failed.";
        status.className = "status err";
      }
    }

    document.getElementById("runBtn").onclick = runTeam;
    document.getElementById("loginBtn").onclick = validateLogin;
    document.getElementById("logo").onerror = () => { document.getElementById("logo").style.display = "none"; };

    (async function init() {
      try {
        await loadSessions();
      } catch (err) {
        showLogin();
      }
    })();
  </script>
</body>
</html>`;
}

export function createDashboardHandler({ cwd }) {
  const assetsDir = path.join(cwd, "assets");
  const storeReady = createPersistence({ cwd });

  const queue = [];
  const jobs = new Map();
  let workerActive = false;
  const runTimeoutMs = Number(process.env.RUN_TIMEOUT_MS || 300000);

  function withTimeout(promise, ms) {
    return Promise.race([
      promise,
      new Promise((_, reject) => {
        setTimeout(() => reject(new Error(`Run timed out after ${ms}ms.`)), ms);
      }),
    ]);
  }

  async function processQueue() {
    if (workerActive) return;
    const next = queue.shift();
    if (!next) return;
    workerActive = true;
    const job = jobs.get(next.jobId);
    if (!job) {
      workerActive = false;
      return;
    }

    job.status = "running";
    job.updatedAt = new Date().toISOString();
    try {
      const store = await storeReady;
      const client = createOpenAIClient();
      const policy = loadPolicy(cwd);
      await store.appendMessage(next.sessionId, "user", next.text);
      const sessionHistory =
        store.mode === "file"
          ? loadSessionMessages(cwd, next.sessionId)
          : await store.getSessionHistory(next.sessionId);
      const result = await withTimeout(
        runWorkflow({
          cwd,
          client,
          policy,
          userRequest: next.text,
          sessionId: next.sessionId,
          sessionHistory,
        }),
        runTimeoutMs
      );
      await store.appendMessage(next.sessionId, "assistant", result.finalOutput);
      await store.persistRunResult({ sessionId: next.sessionId, userRequest: next.text, result });

      job.status = "done";
      job.updatedAt = new Date().toISOString();
      job.sessionId = next.sessionId;
      job.result = {
        finalOutput: result.finalOutput,
        evaluation: result.evaluation,
        simulationSummary: result.simulationSummary,
      };
    } catch (err) {
      job.status = "failed";
      job.updatedAt = new Date().toISOString();
      job.error = err.message || String(err);
    } finally {
      workerActive = false;
      setTimeout(processQueue, 10);
    }
  }

  return async function dashboardHandler(req, res) {
    const url = new URL(req.url || "/", "http://localhost");
    try {
      if (req.method === "GET" && url.pathname.startsWith("/assets/")) {
        const rel = url.pathname.slice("/assets/".length).replace(/\\/g, "/").replace(/\.\.+/g, "");
        const full = path.join(assetsDir, rel);
        if (!fs.existsSync(full) || fs.statSync(full).isDirectory()) {
          sendJson(res, 404, { error: "Asset not found" });
          return;
        }
        const ext = path.extname(full).toLowerCase();
        const types = {
          ".png": "image/png",
          ".jpg": "image/jpeg",
          ".jpeg": "image/jpeg",
          ".svg": "image/svg+xml",
          ".webp": "image/webp",
        };
        res.statusCode = 200;
        res.setHeader("Content-Type", types[ext] || "application/octet-stream");
        fs.createReadStream(full).pipe(res);
        return;
      }

      if (req.method === "GET" && url.pathname === "/health") {
        sendJson(res, 200, { ok: true, service: "dv-agent-command-center", queueDepth: queue.length, workerActive });
        return;
      }

      if (req.method === "POST" && url.pathname === "/api/auth/check") {
        const body = await parseJsonBody(req);
        if (!isAuthEnabled()) {
          sendJson(res, 200, { ok: true, authEnabled: false });
          return;
        }
        const ok = validateAuth(req, body);
        sendJson(res, ok ? 200 : 401, { ok, authEnabled: true });
        return;
      }

      if (req.method === "GET" && url.pathname.startsWith("/api/")) {
        if (!validateAuth(req, {})) {
          sendJson(res, 401, { error: "Unauthorized" });
          return;
        }
      }

      if (req.method === "POST" && url.pathname.startsWith("/api/")) {
        const body = await parseJsonBody(req);
        if (!validateAuth(req, body)) {
          sendJson(res, 401, { error: "Unauthorized" });
          return;
        }

        if (url.pathname === "/api/message") {
          if (!validateApiKey(req, body)) {
            sendJson(res, 403, { error: "Invalid API key" });
            return;
          }
          const text = String(body?.text || "").trim();
          if (!text) {
            sendJson(res, 400, { error: "text is required." });
            return;
          }
          const selected = String(body?.sessionId || "").trim();
          const sessionId = body?.newSession === true || !selected ? createSessionId() : selected;
          const jobId = crypto.randomUUID();
          const now = new Date().toISOString();
          jobs.set(jobId, {
            jobId,
            status: "queued",
            sessionId,
            createdAt: now,
            updatedAt: now,
          });
          queue.push({ jobId, sessionId, text });
          setTimeout(processQueue, 5);
          sendJson(res, 200, { ok: true, jobId, sessionId, status: "queued" });
          return;
        }

        sendJson(res, 404, { error: "Not found" });
        return;
      }

      if (req.method === "GET" && url.pathname === "/api/sessions") {
        const store = await storeReady;
        sendJson(res, 200, await store.listSessions());
        return;
      }

      if (req.method === "GET" && url.pathname.startsWith("/api/session/")) {
        const store = await storeReady;
        const sessionId = decodeURIComponent(url.pathname.slice("/api/session/".length));
        const detail = await store.getSessionDetail(sessionId);
        if (!detail) {
          sendJson(res, 404, { error: "Session not found" });
          return;
        }
        sendJson(res, 200, detail);
        return;
      }

      if (req.method === "GET" && url.pathname.startsWith("/api/job/")) {
        const jobId = decodeURIComponent(url.pathname.slice("/api/job/".length));
        const job = jobs.get(jobId);
        if (!job) {
          sendJson(res, 404, { error: "Job not found" });
          return;
        }
        sendJson(res, 200, job);
        return;
      }

      if (req.method === "GET" && url.pathname === "/") {
        res.statusCode = 200;
        res.setHeader("Content-Type", "text/html; charset=utf-8");
        res.end(htmlPage());
        return;
      }

      sendJson(res, 404, { error: "Not found" });
    } catch (err) {
      sendJson(res, 500, { error: err.message || "Internal server error" });
    }
  };
}

export function startDashboard({ cwd, port = 4173 }) {
  const server = http.createServer(createDashboardHandler({ cwd }));

  server.listen(port, () => {
    // eslint-disable-next-line no-console
    console.log(`Dashboard running at http://localhost:${port}`);
  });
  return server;
}
