const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const ROOT = __dirname;
const PUBLIC = path.join(ROOT, "public");
const DATA = path.join(ROOT, "data");
const DB = path.join(DATA, "projects.json");
const PORT = 3456;

fs.mkdirSync(DATA, { recursive: true });
if (!fs.existsSync(DB)) fs.writeFileSync(DB, "[]");

function readProjects() {
  return JSON.parse(fs.readFileSync(DB, "utf8"));
}

function writeProjects(projects) {
  fs.writeFileSync(DB, JSON.stringify(projects, null, 2));
}

function send(res, status, data, type = "application/json") {
  res.writeHead(status, { "Content-Type": type });
  res.end(type === "application/json" ? JSON.stringify(data) : data);
}

function body(req) {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", chunk => {
      raw += chunk;
      if (raw.length > 2000000) {
        reject(new Error("Request too large"));
        req.destroy();
      }
    });
    req.on("end", () => {
      try { resolve(JSON.parse(raw || "{}")); }
      catch { reject(new Error("Invalid JSON")); }
    });
    req.on("error", reject);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);

  try {
    if (url.pathname === "/api/health") {
      return send(res, 200, { status: "online", version: "0.3.0" });
    }

    if (url.pathname === "/api/projects" && req.method === "GET") {
      return send(res, 200, readProjects());
    }

    if (url.pathname === "/api/projects" && req.method === "POST") {
      const input = await body(req);
      const title = String(input.title || "").trim();
      const topic = String(input.topic || "").trim();

      if (!title) return send(res, 400, { error: "Project title is required." });
      if (title.length > 100 || topic.length > 500)
        return send(res, 400, { error: "Title or topic is too long." });

      const projects = readProjects();
      const now = new Date().toISOString();
      const project = {
        id: crypto.randomUUID(),
        title,
        topic,
        script: "",
        scenes: [],
        createdAt: now,
        updatedAt: now
      };

      projects.unshift(project);
      writeProjects(projects);
      return send(res, 201, project);
    }

    const match = url.pathname.match(/^\/api\/projects\/([^/]+)$/);

    if (match) {
      const id = decodeURIComponent(match[1]);
      const projects = readProjects();
      const index = projects.findIndex(p => p.id === id);

      if (index === -1) return send(res, 404, { error: "Project not found." });

      if (req.method === "PUT") {
        const input = await body(req);
        const title = String(input.title ?? projects[index].title).trim();
        const topic = String(input.topic ?? projects[index].topic).trim();
        const script = String(input.script ?? projects[index].script);
        const scenes = input.scenes ?? projects[index].scenes ?? [];

        if (!title) return send(res, 400, { error: "Project title is required." });
        if (title.length > 100 || topic.length > 500 || script.length > 100000)
          return send(res, 400, { error: "One or more fields exceed their limits." });

        if (!Array.isArray(scenes) || scenes.length > 300)
          return send(res, 400, { error: "Invalid scene list." });

        for (const scene of scenes) {
          if (
            !scene ||
            typeof scene.id !== "string" ||
            typeof scene.narration !== "string" ||
            typeof scene.visual !== "string" ||
            typeof scene.onScreenText !== "string" ||
            !Number.isFinite(Number(scene.duration)) ||
            Number(scene.duration) < 1 ||
            Number(scene.duration) > 600
          ) {
            return send(res, 400, { error: "A scene contains invalid data." });
          }

          if (
            scene.narration.length > 10000 ||
            scene.visual.length > 5000 ||
            scene.onScreenText.length > 1000
          ) {
            return send(res, 400, { error: "A scene field is too long." });
          }
        }

        projects[index] = {
          ...projects[index],
          title,
          topic,
          script,
          scenes,
          updatedAt: new Date().toISOString()
        };

        writeProjects(projects);
        return send(res, 200, projects[index]);
      }

      if (req.method === "DELETE") {
        projects.splice(index, 1);
        writeProjects(projects);
        return send(res, 200, { success: true });
      }
    }

    if (req.method === "GET") {
      const requested = url.pathname === "/" ? "index.html" : url.pathname.slice(1);
      const file = path.resolve(PUBLIC, requested);

      if (
        !file.startsWith(PUBLIC + path.sep) ||
        !fs.existsSync(file) ||
        !fs.statSync(file).isFile()
      ) {
        return send(res, 404, "Not found", "text/plain");
      }

      const ext = path.extname(file);
      const types = {
        ".html": "text/html; charset=utf-8",
        ".css": "text/css; charset=utf-8",
        ".js": "text/javascript; charset=utf-8"
      };

      return send(
        res,
        200,
        fs.readFileSync(file),
        types[ext] || "application/octet-stream"
      );
    }

    send(res, 404, { error: "Route not found." });
  } catch (error) {
    console.error(error);
    if (!res.headersSent) send(res, 500, { error: error.message || "Server error." });
  }
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`Chronicle AI Video Agent running at http://localhost:${PORT}`);
  console.log("Local storage: data/projects.json");
});
