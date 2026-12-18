/**
 * Faida Health Check Server
 * ──────────────────────────────────────────────────────────
 * HTTP server for Railway health checks and a shareable WhatsApp
 * QR scan page at /qr when the bot is waiting to be linked.
 */

const http = require("http");
const crypto = require("crypto");
const QRCode = require("qrcode");
const { logger } = require("./logger");

let botStatus = "starting";
// Extra routes registered by other modules, e.g. the WhatsApp Cloud API webhook
const extraRoutes = new Map();

/**
 * Registers a handler for METHOD + path. handler(req, res, rawBody) gets the
 * raw request body (up to 2 MB) for POST requests.
 */
function registerRoute(method, path, handler) {
  extraRoutes.set(`${method.toUpperCase()} ${path}`, handler);
}

function readBody(req, limit = 2 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (c) => {
      size += c.length;
      if (size > limit) {
        reject(new Error("body too large"));
        req.destroy();
      } else chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}
let currentQr = null;
let qrGeneratedAt = null;

/**
 * How long each pairing QR is kept before the bot makes a new one, and how
 * often the /qr page reloads: QR_REFRESH_MINUTES (default 60, 1 to 240).
 * WhatsApp decides how long a code stays scannable on its side; if a scan
 * fails, reload the page or lower this.
 */
function qrLifetimeMs() {
  const minutes = Number(process.env.QR_REFRESH_MINUTES);
  const m = Number.isFinite(minutes) && minutes >= 1 ? Math.min(minutes, 240) : 60;
  return Math.round(m * 60 * 1000);
}

/** "1 hour", "30 minutes". */
function qrLifetimeLabel() {
  const m = Math.round(qrLifetimeMs() / 60000);
  if (m % 60 === 0) return m === 60 ? "1 hour" : `${m / 60} hours`;
  return m === 1 ? "1 minute" : `${m} minutes`;
}

/**
 * Returns true when running inside a Railway deployment.
 */
function isRailwayRuntime() {
  return !!(process.env.RAILWAY_ENVIRONMENT_ID || process.env.RAILWAY_SERVICE_ID);
}

/**
 * Returns the public base URL for shareable links, or null if unknown.
 */
function getPublicBaseUrl() {
  if (process.env.PUBLIC_URL) {
    return process.env.PUBLIC_URL.replace(/\/$/, "");
  }

  const railwayDomain =
    process.env.RAILWAY_PUBLIC_DOMAIN ||
    process.env.RAILWAY_STATIC_URL?.replace(/^https?:\/\//, "");

  if (railwayDomain) {
    return `https://${railwayDomain.replace(/^https?:\/\//, "")}`;
  }

  // localhost only makes sense for local development — never on Railway
  if (isRailwayRuntime()) {
    return null;
  }

  const port = process.env.PORT || 3000;
  return `http://localhost:${port}`;
}

/**
 * Returns the shareable QR scan page URL, or null if no public URL is configured.
 */
function getQrPageUrl() {
  const base = getPublicBaseUrl();
  if (!base) return null;
  const token = process.env.QR_ACCESS_TOKEN;
  return token ? `${base}/qr?token=${encodeURIComponent(token)}` : `${base}/qr`;
}

/**
 * Returns true if the request may view the pairing QR.
 * Anyone who scans the QR links their WhatsApp as the bot, so when
 * QR_ACCESS_TOKEN is set the request must carry ?token=<value>.
 */
function isQrRequestAuthorized(req) {
  const expected = process.env.QR_ACCESS_TOKEN;
  if (!expected) return process.env.NODE_ENV !== "production";

  const given = new URL(req.url || "/", "http://localhost").searchParams.get("token") || "";
  const a = crypto.createHash("sha256").update(given).digest();
  const b = crypto.createHash("sha256").update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

/**
 * Returns setup instructions when Railway has no public domain yet.
 */
function getPublicUrlSetupHint() {
  if (process.env.PUBLIC_URL || process.env.RAILWAY_PUBLIC_DOMAIN) return null;

  if (isRailwayRuntime()) {
    return (
      "Railway public domain not detected. Go to your service → Settings → Networking → " +
      "Generate Domain, then redeploy. Or set PUBLIC_URL=https://YOUR-SERVICE.up.railway.app " +
      "in Railway Variables."
    );
  }

  return null;
}

/**
 * Updates the reported bot status for the health endpoint.
 */
function setBotStatus(status) {
  botStatus = status;
}

/**
 * Stores the latest WhatsApp pairing QR string.
 */
function setCurrentQr(qr) {
  currentQr = qr;
  qrGeneratedAt = new Date().toISOString();
}

/**
 * Clears the stored QR after a successful connection.
 */
function clearCurrentQr() {
  currentQr = null;
  qrGeneratedAt = null;
}

/**
 * Builds a mobile-friendly HTML page for scanning the QR code.
 */
function buildQrHtml(dataUrl) {
  // Reload when this code's time is up; the script below reloads sooner if a new code appears
  const refreshSeconds = botStatus === "awaiting_qr_scan" ? Math.round(qrLifetimeMs() / 1000) : 0;
  const refreshMeta = refreshSeconds
    ? `<meta http-equiv="refresh" content="${refreshSeconds}">`
    : "";

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Faida — Link WhatsApp</title>
  ${refreshMeta}
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      font-family: system-ui, -apple-system, Segoe UI, sans-serif;
      background: linear-gradient(160deg, #ecfdf5 0%, #f0fdf4 45%, #ffffff 100%);
      color: #14532d;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 24px;
    }
    .card {
      width: 100%;
      max-width: 420px;
      background: #fff;
      border-radius: 20px;
      box-shadow: 0 20px 50px rgba(20, 83, 45, 0.12);
      padding: 28px 24px;
      text-align: center;
    }
    h1 { margin: 0 0 8px; font-size: 1.5rem; }
    p { margin: 0 0 16px; line-height: 1.5; color: #166534; }
    img {
      width: min(100%, 320px);
      height: auto;
      border-radius: 12px;
      border: 1px solid #bbf7d0;
      background: #fff;
      padding: 12px;
    }
    ol {
      text-align: left;
      margin: 20px auto 0;
      padding-left: 20px;
      color: #166534;
      line-height: 1.6;
    }
    .note {
      margin-top: 18px;
      font-size: 0.92rem;
      color: #15803d;
      background: #f0fdf4;
      border-radius: 10px;
      padding: 12px;
    }
    .status { font-size: 0.85rem; color: #64748b; margin-top: 12px; }
  </style>
</head>
<body>
  <div class="card">
    <h1>🌿 Link Faida to WhatsApp</h1>
    <p>Scan this QR code with your phone to connect the bot.</p>
    <img src="${dataUrl}" alt="WhatsApp QR code">
    <ol>
      <li>Open WhatsApp on your phone</li>
      <li>Go to <strong>Settings → Linked Devices → Link a Device</strong></li>
      <li>Point your camera at the QR code above</li>
    </ol>
    <div class="note">This code is replaced every ${qrLifetimeLabel()}. The page updates by itself when a new one is ready. If scanning fails, reload the page.</div>
    <div class="status">Generated: ${qrGeneratedAt || "just now"}</div>
  </div>
  <script>
    // Check every 20 seconds: reload only if the bot made a new code or is now connected
    (function () {
      var shown = ${JSON.stringify(qrGeneratedAt || "")};
      setInterval(function () {
        fetch("/health", { cache: "no-store" }).then(function (r) { return r.json(); }).then(function (h) {
          if (h.bot === "connected" || (h.qrGeneratedAt && h.qrGeneratedAt !== shown)) location.reload();
        }).catch(function () {});
      }, 20000);
    })();
  </script>
</body>
</html>`;
}

/**
 * Builds the HTML page shown when no QR is available.
 */
function buildQrUnavailableHtml() {
  const setupHint = getPublicUrlSetupHint();
  const message =
    botStatus === "connected"
      ? "WhatsApp is already connected. The bot is live."
      : botStatus === "connecting"
        ? "Connecting… refresh this page in a few seconds."
        : setupHint
          ? setupHint
          : "No QR code is available right now. Restart the bot to generate one.";

  const publicUrl = getPublicBaseUrl();
  const extra =
    setupHint && publicUrl
      ? `<p><strong>Once configured, open:</strong><br><a href="${publicUrl}/qr">${publicUrl}/qr</a></p>`
      : "";

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta http-equiv="refresh" content="5">
  <title>Faida — WhatsApp Link</title>
  <style>
    body {
      margin: 0;
      min-height: 100vh;
      display: grid;
      place-items: center;
      font-family: system-ui, sans-serif;
      background: #f8fafc;
      color: #334155;
      padding: 24px;
    }
    .card {
      max-width: 420px;
      background: #fff;
      border-radius: 16px;
      padding: 28px;
      box-shadow: 0 10px 30px rgba(15, 23, 42, 0.08);
      text-align: center;
    }
  </style>
</head>
<body>
  <div class="card">
    <h1>🌿 Faida WhatsApp</h1>
    <p>${message}</p>
    ${extra}
    <p><small>Status: ${botStatus}</small></p>
  </div>
</body>
</html>`;
}

/**
 * Starts the health check HTTP server on the given port.
 */
function startHealthServer(port) {
  const server = http.createServer(async (req, res) => {
    const path = (req.url || "/").split("?")[0];

    if ((path === "/qr" || path === "/qr.png") && !isQrRequestAuthorized(req)) {
      res.writeHead(403, { "Content-Type": "text/plain" });
      res.end("Forbidden.");
      return;
    }

    if (path === "/health" || path === "/") {
      const body = JSON.stringify({
        status: "ok",
        service: "faida-bot",
        bot: botStatus,
        qrGeneratedAt: currentQr ? qrGeneratedAt : null,
        publicUrl: getPublicBaseUrl(),
        setupHint: getPublicUrlSetupHint(),
        timestamp: new Date().toISOString(),
      });

      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(body);
      return;
    }

    if (path === "/qr") {
      if (!currentQr) {
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        res.end(buildQrUnavailableHtml());
        return;
      }

      try {
        const dataUrl = await QRCode.toDataURL(currentQr, {
          margin: 2,
          width: 512,
          color: { dark: "#14532d", light: "#ffffff" },
        });
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        res.end(buildQrHtml(dataUrl));
      } catch (err) {
        logger.error({ event: "qr_page_error", err: err.message }, "Failed to render QR page");
        res.writeHead(500, { "Content-Type": "text/plain" });
        res.end("Could not generate QR page.");
      }
      return;
    }

    if (path === "/qr.png") {
      if (!currentQr) {
        res.writeHead(404, { "Content-Type": "text/plain" });
        res.end("No QR code available.");
        return;
      }

      try {
        const png = await QRCode.toBuffer(currentQr, {
          margin: 2,
          width: 512,
          color: { dark: "#14532d", light: "#ffffff" },
        });
        res.writeHead(200, {
          "Content-Type": "image/png",
          "Cache-Control": "no-store",
        });
        res.end(png);
      } catch (err) {
        res.writeHead(500, { "Content-Type": "text/plain" });
        res.end("Could not generate QR image.");
      }
      return;
    }

    const extra = extraRoutes.get(`${req.method} ${path}`);
    if (extra) {
      try {
        const raw = req.method === "POST" ? await readBody(req) : Buffer.alloc(0);
        await extra(req, res, raw);
      } catch (err) {
        logger.warn({ event: "route_error", path, err: err.message }, "Route handler failed");
        if (!res.headersSent) {
          res.writeHead(400, { "Content-Type": "text/plain" });
          res.end("Bad request.");
        }
      }
      return;
    }

    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ status: "not_found" }));
  });

  server.listen(port, "0.0.0.0", () => {
    const publicUrl = getPublicBaseUrl();
    const setupHint = getPublicUrlSetupHint();

    if (setupHint) {
      logger.warn({ event: "public_url_missing", setupHint }, "Public URL not configured");
      console.warn(`\n⚠️  ${setupHint}\n`);
    }

    logger.info(
      {
        event: "health_server",
        port,
        publicUrl,
      },
      "Health check server listening"
    );
  });

  return server;
}

module.exports = {
  startHealthServer,
  registerRoute,
  setBotStatus,
  setCurrentQr,
  clearCurrentQr,
  getQrPageUrl,
  getPublicBaseUrl,
  getPublicUrlSetupHint,
  isRailwayRuntime,
  qrLifetimeMs,
  qrLifetimeLabel,
};
