const { app, BrowserWindow, shell, Menu } = require("electron");
const path = require("path");
const fs = require("fs");
const http = require("http");
const https = require("https");
const net = require("net");
const crypto = require("crypto");
const { spawn } = require("child_process");

const APP_URL = "https://music.galixity.org/music/player";
const DOWNLOADS_API = "https://music.galixity.org/music/api/downloads";
const PINNED_HOSTS = new Set(["173.212.249.56", "10.0.0.198"]);
const PINNED_CERT_SHA256 = "FFAA035EFE3BA35AFC73A4327A49C161B82522F85CA5DE383A66DC4FDF880A19";
const CURRENT_VERSION_CODE = 27;
const DISCORD_CLIENT_ID = "1512878159014400120";

// Proper Windows taskbar & Volume Mixer identity
app.setName("Galactic Music");
if (process.platform === "win32") {
  app.setAppUserModelId("org.galixity.galacticmusic");
}

// Single-instance lock
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
}

let mainWindow = null;
let rpcServer = null;

// ── Native Discord Rich Presence IPC Bridge (Zero Dependencies) ──────────────
class DiscordIpcBridge {
  constructor(clientId) {
    this.clientId = clientId;
    this.socket = null;
    this.connected = false;
  }

  _encodeFrame(op, payloadObj) {
    const data = Buffer.from(JSON.stringify(payloadObj), "utf8");
    const header = Buffer.alloc(8);
    header.writeInt32LE(op, 0);
    header.writeInt32LE(data.length, 4);
    return Buffer.concat([header, data]);
  }

  async _connect() {
    if (this.connected && this.socket && !this.socket.destroyed) return true;
    this.disconnect();
    for (let i = 0; i < 10; i++) {
      const pipePath = process.platform === "win32"
        ? `\\\\.\\pipe\\discord-ipc-${i}`
        : path.join(process.env.XDG_RUNTIME_DIR || "/tmp", `discord-ipc-${i}`);
      const ok = await new Promise((resolve) => {
        const sock = net.createConnection(pipePath);
        const timer = setTimeout(() => {
          sock.destroy();
          resolve(false);
        }, 250);
        sock.once("connect", () => {
          clearTimeout(timer);
          this.socket = sock;
          this.connected = true;
          sock.on("close", () => {
            this.connected = false;
            this.socket = null;
          });
          sock.on("error", () => {
            this.connected = false;
            this.socket = null;
          });
          try {
            sock.write(this._encodeFrame(0, { v: 1, client_id: this.clientId }));
          } catch {}
          resolve(true);
        });
        sock.once("error", () => {
          clearTimeout(timer);
          sock.destroy();
          resolve(false);
        });
      });
      if (ok) return true;
    }
    return false;
  }

  async setActivity(data) {
    try {
      if (!data || !data.active) {
        await this.clear();
        return;
      }
      if (!(await this._connect())) return;

      const title = String(data.title || "Galactic Music").slice(0, 128);
      const artist = String(data.artist || "Unknown Artist").slice(0, 128);
      const paused = Boolean(data.paused);
      const durMs = Number(data.duration_ms || 0);
      const posMs = Number(data.position_ms || 0);
      const art = typeof data.artwork_url === "string" && data.artwork_url.startsWith("http")
        ? data.artwork_url
        : "https://music.galixity.org/music/static/icon-192.png";

      const activity = {
        type: 2, // Listening
        details: title,
        state: paused ? `Paused · ${artist}` : `by ${artist}`,
        assets: {
          large_image: art,
          large_text: "Galactic Music — Galixity",
        },
      };
      if (!paused && durMs > 0) {
        const nowSec = Math.floor(Date.now() / 1000);
        const start = Math.max(0, nowSec - Math.floor(posMs / 1000));
        activity.timestamps = { start, end: start + Math.floor(durMs / 1000) };
      }

      const payload = {
        cmd: "SET_ACTIVITY",
        args: { pid: process.pid, activity },
        nonce: crypto.randomUUID(),
      };
      this.socket.write(this._encodeFrame(1, payload));
    } catch {
      this.disconnect();
    }
  }

  async clear() {
    try {
      if (!this.connected || !this.socket || this.socket.destroyed) return;
      const payload = {
        cmd: "SET_ACTIVITY",
        args: { pid: process.pid, activity: null },
        nonce: crypto.randomUUID(),
      };
      this.socket.write(this._encodeFrame(1, payload));
    } catch {
      this.disconnect();
    }
  }

  disconnect() {
    try {
      if (this.socket && !this.socket.destroyed) this.socket.destroy();
    } catch {}
    this.socket = null;
    this.connected = false;
  }
}

const rpcBridge = new DiscordIpcBridge(DISCORD_CLIENT_ID);

function startRpcHttpServer() {
  try {
    rpcServer = http.createServer((req, res) => {
      res.setHeader("Access-Control-Allow-Origin", "*");
      res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
      res.setHeader("Access-Control-Allow-Headers", "Content-Type");
      if (req.method === "OPTIONS") {
        res.writeHead(204);
        res.end();
        return;
      }
      if (req.method === "POST" && req.url === "/presence") {
        let body = "";
        req.on("data", (c) => {
          body += c;
          if (body.length > 65536) req.destroy();
        });
        req.on("end", () => {
          try {
            const parsed = JSON.parse(body);
            rpcBridge.setActivity(parsed);
          } catch {}
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end('{"ok":true}');
        });
        return;
      }
      res.writeHead(404);
      res.end();
    });
    rpcServer.listen(48921, "127.0.0.1");
    rpcServer.on("error", () => {});
  } catch {}
}

// ── Background Self-Updater ──────────────────────────────────────────────────
function checkForUpdates() {
  setTimeout(() => {
    try {
      https.get(DOWNLOADS_API, { headers: { "User-Agent": `GalacticMusic-Desktop/${CURRENT_VERSION_CODE}` } }, (res) => {
        let raw = "";
        res.on("data", (c) => (raw += c));
        res.on("end", () => {
          try {
            const data = JSON.parse(raw);
            const latestCode = Number(data.version_code || 0);
            if (latestCode <= CURRENT_VERSION_CODE) return;

            const setupUrl = "https://music.galixity.org/music/downloads/GalacticMusic-Setup-Windows.exe";
            const updatePath = path.join(app.getPath("userData"), "GalacticMusic-Update.exe");
            const file = fs.createWriteStream(updatePath);
            https.get(setupUrl, (dlRes) => {
              if (dlRes.statusCode !== 200) {
                file.close();
                return;
              }
              dlRes.pipe(file);
              file.on("finish", () => {
                file.close(() => {
                  try {
                    const st = fs.statSync(updatePath);
                    if (st.size > 1000000) {
                      spawn(updatePath, ["/S"], { detached: true, stdio: "ignore" }).unref();
                      app.quit();
                    }
                  } catch {}
                });
              });
            }).on("error", () => {
              try { file.close(); } catch {}
            });
          } catch {}
        });
      }).on("error", () => {});
    } catch {}
  }, 6000);
}

// ── Main Window ──────────────────────────────────────────────────────────────
function createWindow() {
  Menu.setApplicationMenu(null);

  mainWindow = new BrowserWindow({
    title: "Galactic Music — Galixity Services Group",
    width: 1320,
    height: 840,
    minWidth: 920,
    minHeight: 620,
    backgroundColor: "#07080f",
    icon: path.join(__dirname, "assets", "galactic-music.ico"),
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  // Handle OAuth / external links cleanly
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.includes("music.galixity.org") || url.includes("173.212.249.56") || url.includes("10.0.0.198") || url.includes("discord.com") || url.includes("accounts.google.com")) {
      mainWindow.loadURL(url);
      return { action: "deny" };
    }
    shell.openExternal(url);
    return { action: "deny" };
  });

  mainWindow.loadURL(APP_URL);

  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

app.on("second-instance", () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
});

// Strict TLS certificate pinning for direct raw-IP connection (173.212.249.56 / 10.0.0.198)
app.on("certificate-error", (event, webContents, url, error, certificate, callback) => {
  try {
    const u = new URL(url);
    if (PINNED_HOSTS.has(u.hostname) && certificate && certificate.data) {
      const der = Buffer.from(
        certificate.data
          .replace(/-----BEGIN CERTIFICATE-----/g, "")
          .replace(/-----END CERTIFICATE-----/g, "")
          .replace(/\s+/g, ""),
        "base64"
      );
      const fp = crypto.createHash("sha256").update(der).digest("hex").toUpperCase();
      if (fp === PINNED_CERT_SHA256) {
        event.preventDefault();
        callback(true);
        return;
      }
    }
  } catch {}
  callback(false);
});

app.whenReady().then(() => {
  startRpcHttpServer();
  createWindow();
  checkForUpdates();
});

app.on("before-quit", () => {
  try { rpcBridge.clear(); } catch {}
  try { rpcBridge.disconnect(); } catch {}
  try { if (rpcServer) rpcServer.close(); } catch {}
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
