const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const PORT = 3456;
const ROOT = __dirname;
const DATA_DIR = path.join(ROOT, "data");
const DATA_FILE = path.join(DATA_DIR, "projects.json");

fs.mkdirSync(DATA_DIR, { recursive: true });
if (!fs.existsSync(DATA_FILE)) fs.writeFileSync(DATA_FILE, "[]");

function readProjects() {
  return JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
}

function saveProjects(projects) {
  fs.writeFileSync(DATA_FILE, JSON.stringify(projects, null, 2));
}

function send(res, status, data, type = "application/json") {
  res.writeHead(status, { "Content-Type": type, "Cache-Control": "no-store" });
  res.end(type === "application/json" ? JSON.stringify(data) : data);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", chunk => {
      body += chunk;
      if (body.length > 100000) {
        reject(new Error("Request too large"));
        req.destroy();
      }
    });
    req.on("end", () => {
      try { resolve(JSON.parse(body || "{}")); }
      catch { reject(new Error("Invalid JSON")); }
    });
    req.on("error", reject);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);

  try {
    if (req.method === "GET" && url.pathname === "/api/health") {
      return send(res, 200, {
        status: "online",
        version: "0.1.0",
        ffmpeg: true,
        storage: "local"
      });
    }

    if (url.pathname === "/api/projects" && req.method === "GET") {
      return send(res, 200, readProjects());
    }

    if (url.pathname === "/api/projects" && req.method === "POST") {
      const body = await readBody(req);
      const title = String(body.title || "").trim().slice(0, 100);

      if (!title) return send(res, 400, { error: "Project title is required" });

      const projects = readProjects();
      const project = {
        id: crypto.randomUUID(),
        title,
        topic: String(body.topic || "").slice(0, 500),
        script: "",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };

      projects.unshift(project);
      saveProjects(projects);
      return send(res, 201, project);
    }

    const match = url.pathname.match(/^\/api\/projects\/([a-f0-9-]+)$/i);

    if (match && req.method === "PUT") {
      const body = await readBody(req);
      const projects = readProjects();
      const project = projects.find(p => p.id === match[1]);

      if (!project) return send(res, 404, { error: "Project not found" });

      if (typeof body.script === "string") {
        project.script = body.script.slice(0, 100000);
      }

      project.updatedAt = new Date().toISOString();
      saveProjects(projects);
      return send(res, 200, project);
    }

    if (match && req.method === "DELETE") {
      const projects = readProjects();
      const updated = projects.filter(p => p.id !== match[1]);

      if (updated.length === projects.length) {
        return send(res, 404, { error: "Project not found" });
      }

      saveProjects(updated);
      return send(res, 200, { success: true });
    }

    if (req.method === "GET") {
      const requested = url.pathname === "/" ? "index.html" : url.pathname.slice(1);
      const file = path.resolve(ROOT, "public", requested);

      if (!file.startsWith(path.resolve(ROOT, "public") + path.sep)) {
        return send(res, 403, { error: "Forbidden" });
      }

      if (!fs.existsSync(file) || !fs.statSync(file).isFile()) {
        return send(res, 404, "Not found", "text/plain");
      }

      const ext = path.extname(file);
      const types = {
        ".html": "text/html; charset=utf-8",
        ".css": "text/css; charset=utf-8",
        ".js": "text/javascript; charset=utf-8"
      };

      return send(res, 200, fs.readFileSync(file), types[ext] || "application/octet-stream");
    }

    send(res, 404, { error: "Route not found" });
  } catch (error) {
    send(res, 400, { error: error.message || "Request failed" });
  }
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`Chronicle AI Video Agent running at http://localhost:${PORT}`);
  console.log("Local storage: data/projects.json");
});
