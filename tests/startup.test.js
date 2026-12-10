const { spawn } = require("node:child_process");
const { once } = require("node:events");
const crypto = require("node:crypto");
const fs = require("node:fs/promises");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");
const { MongoMemoryReplSet } = require("mongodb-memory-server");

it("boots the actual server after owner provisioning and preserves data and sessions across a restart", async () => {
  const mongo = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  const uploadDirectory = await fs.mkdtemp(path.join(os.tmpdir(), "careflow-startup-"));
  const portProbe = net.createServer();
  portProbe.listen(0, "127.0.0.1");
  await once(portProbe, "listening");
  const port = portProbe.address().port;
  await new Promise(resolve => portProbe.close(resolve));
  const env = { ...process.env, NODE_ENV: "development", PORT: String(port),
    MONGODB_URI: mongo.getUri("careflow_startup_test"), JWT_SECRET: crypto.randomBytes(48).toString("hex"),
    UPLOAD_DIR: uploadDirectory, FRONTEND_ORIGIN: "", COOKIE_SAME_SITE: "strict", ACCESS_TOKEN_TTL: "15m",
    CLINIC_TIME_ZONE: "Asia/Kolkata", TRUST_PROXY_HOPS: "0", OPENAI_API_KEY: "", OPENAI_TIMEOUT_MS: "30000",
    INITIAL_OWNER_EMAIL: "owner@startup.test", INITIAL_OWNER_NAME: "Fictional Startup Owner", INITIAL_OWNER_PASSWORD: "FictionalStartup123!" };
  const processes = [];
  function launch(entry) {
    const child = spawn(process.execPath, [entry], { env, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    let output = "";
    child.stdout.on("data", data => { output += data; });
    child.stderr.on("data", data => { output += data; });
    const closed = once(child, "close").then(([code]) => ({ code, output }));
    const proc = { child, closed };
    processes.push(proc);
    return proc;
  }
  const base = `http://127.0.0.1:${port}`;
  async function ready() {
    for (let i = 0; i < 100; i++) {
      try { if ((await fetch(`${base}/api/health`, { signal: AbortSignal.timeout(500) })).ok) return; } catch { /* Server is still starting. */ }
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    throw new Error("The actual server did not become healthy.");
  }
  try {
    const missingOwner = await launch("server/index.js").closed;
    expect(missingOwner.code).toBe(1);
    expect(missingOwner.output).toContain("No active owner account");
    expect((await launch("server/bootstrap-owner.js").closed).code).toBe(0);
    const duplicateBootstrap = await launch("server/bootstrap-owner.js").closed;
    expect(duplicateBootstrap.code).toBe(1);
    expect(duplicateBootstrap.output).toContain("owner already exists");
    const server = launch("server/index.js");
    await ready();
    const csrfResponse = await fetch(`${base}/api/auth/csrf`);
    const csrfToken = (await csrfResponse.json()).csrfToken;
    const csrfCookie = csrfResponse.headers.getSetCookie()[0].split(";")[0];
    const login = await fetch(`${base}/api/auth/login`, { method: "POST", headers: {
      "Content-Type": "application/json", "X-CSRF-Token": csrfToken, Cookie: csrfCookie
    }, body: JSON.stringify({ email: env.INITIAL_OWNER_EMAIL, password: env.INITIAL_OWNER_PASSWORD, expectedRole: "owner" }) });
    expect(login.status).toBe(200);
    expect((await login.json()).clinicTimeZone).toBe("Asia/Kolkata");
    const cookies = `${csrfCookie}; ${login.headers.getSetCookie()[0].split(";")[0]}`;
    const created = await fetch(`${base}/api/patients`, { method: "POST", headers: {
      "Content-Type": "application/json", "X-CSRF-Token": csrfToken, Cookie: cookies
    }, body: JSON.stringify({ name: "Fictional persisted patient", age: 25, gender: "Other", phone: "1234567890", bloodGroup: "O+" }) });
    expect(created.status).toBe(201);
    server.child.kill();
    await server.closed;
    launch("server/index.js");
    await ready();
    expect((await fetch(`${base}/api/auth/me`, { headers: { Cookie: cookies } })).status).toBe(200);
    const records = await (await fetch(`${base}/api/patients`, { headers: { Cookie: cookies } })).json();
    expect(records.patients).toHaveLength(1);
    expect(records.patients[0].name).toBe("Fictional persisted patient");
  } finally {
    for (const proc of processes) if (proc.child.exitCode === null) proc.child.kill();
    await Promise.all(processes.map(proc => proc.closed));
    await mongo.stop();
    await fs.rm(uploadDirectory, { recursive: true, force: true });
  }
}, 120000);
