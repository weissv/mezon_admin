import { createServer } from "node:http";
import { createReadStream, existsSync } from "node:fs";
import { stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { pipeline } from "node:stream/promises";
import { constants as zlibConstants, createBrotliCompress, createGzip } from "node:zlib";

const port = Number(process.env.PORT || 80);
const currentDir = path.dirname(fileURLToPath(import.meta.url));
const distCandidates = [
  path.resolve(currentDir, "./dist"),
  path.resolve(currentDir, "../dist"),
];
const distDir = distCandidates.find((candidate) => existsSync(candidate)) || distCandidates[0];

const mimeTypes = new Map([
  [".css", "text/css; charset=utf-8"],
  [".html", "text/html; charset=utf-8"],
  [".ico", "image/x-icon"],
  [".js", "application/javascript; charset=utf-8"],
  [".json", "application/json; charset=utf-8"],
  [".map", "application/json; charset=utf-8"],
  [".png", "image/png"],
  [".svg", "image/svg+xml"],
  [".txt", "text/plain; charset=utf-8"],
  [".webp", "image/webp"],
  [".woff", "font/woff"],
  [".woff2", "font/woff2"],
]);

const compressibleExtensions = new Set([".css", ".html", ".js", ".json", ".map", ".svg", ".txt"]);

const probePrefixes = ["/assets/", "/wp-", "/.git", "/.env", "/xmlrpc", "/.htaccess"];

function setDefaultHeaders(response) {
  response.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("X-Frame-Options", "SAMEORIGIN");
  response.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  response.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
}

function resolveRequestPath(urlPath) {
  const decodedPath = decodeURIComponent(urlPath);
  const normalizedPath = path.posix.normalize(decodedPath);
  const relativePath = normalizedPath.startsWith("/") ? normalizedPath.slice(1) : normalizedPath;
  const candidatePath = path.resolve(distDir, relativePath);

  if (candidatePath !== distDir && !candidatePath.startsWith(distDir + path.sep)) {
    return null;
  }

  return candidatePath;
}

function isNonSpaPath(pathname) {
  const lower = pathname.toLowerCase();
  if (probePrefixes.some((prefix) => lower.startsWith(prefix))) {
    return true;
  }
  const ext = path.posix.extname(lower);
  // Real SPA client routes don't carry file extensions (except explicit .html routes handled cleanly if needed)
  return Boolean(ext && ext !== ".html");
}

async function pickFile(requestPath) {
  const filePath = resolveRequestPath(requestPath);

  if (filePath && existsSync(filePath)) {
    const fileStat = await stat(filePath);
    if (fileStat.isFile()) {
      return { filePath, size: fileStat.size };
    }
  }

  if (isNonSpaPath(requestPath)) {
    return null;
  }

  const fallbackPath = requestPath.startsWith("/lms")
    ? path.join(distDir, "lms.html")
    : path.join(distDir, "index.html");
  const fallbackStat = await stat(fallbackPath);
  return { filePath: fallbackPath, size: fallbackStat.size };
}

function pickEncoding(acceptEncodingHeader, extension, size) {
  if (!compressibleExtensions.has(extension) || size < 512) {
    return null;
  }
  const header = String(acceptEncodingHeader || "").toLowerCase();
  if (header.includes("br")) return "br";
  if (header.includes("gzip")) return "gzip";
  return null;
}

createServer(async (request, response) => {
  if (!request.url) {
    response.writeHead(400);
    response.end("Bad Request");
    return;
  }

  if (request.method !== "GET" && request.method !== "HEAD") {
    setDefaultHeaders(response);
    response.writeHead(405, { Allow: "GET, HEAD" });
    response.end();
    return;
  }

  try {
    const url = new URL(request.url, "http://localhost");
    const picked = await pickFile(url.pathname);

    if (!picked) {
      setDefaultHeaders(response);
      response.setHeader("Content-Type", "text/plain; charset=utf-8");
      response.setHeader("Cache-Control", "no-store");
      response.writeHead(404);
      response.end("Not Found");
      return;
    }

    const { filePath, size } = picked;
    const extension = path.extname(filePath);
    const encoding = pickEncoding(request.headers["accept-encoding"], extension, size);

    setDefaultHeaders(response);
    response.setHeader("Content-Type", mimeTypes.get(extension) || "application/octet-stream");
    if (compressibleExtensions.has(extension)) {
      response.setHeader("Vary", "Accept-Encoding");
    }

    if (filePath.includes(`${path.sep}assets${path.sep}`)) {
      response.setHeader("Cache-Control", "public, max-age=31536000, immutable");
    } else {
      response.setHeader("Cache-Control", "no-cache");
    }

    if (encoding) {
      response.setHeader("Content-Encoding", encoding);
    }

    if (request.method === "HEAD") {
      response.writeHead(200);
      response.end();
      return;
    }

    response.writeHead(200);
    const source = createReadStream(filePath);
    if (encoding === "br") {
      const compressor = createBrotliCompress({
        params: { [zlibConstants.BROTLI_PARAM_QUALITY]: 4 },
      });
      await pipeline(source, compressor, response);
    } else if (encoding === "gzip") {
      const compressor = createGzip({ level: 6 });
      await pipeline(source, compressor, response);
    } else {
      await pipeline(source, response);
    }
  } catch (error) {
    if (!response.headersSent) {
      const statusCode = error && typeof error === "object" && "code" in error && error.code === "ENOENT" ? 404 : 500;
      response.writeHead(statusCode);
      response.end(statusCode === 404 ? "Not Found" : "Internal Server Error");
    } else {
      response.destroy();
    }
  }
// Без явного хоста Node слушает "::" в двойном стеке (IPv6 и IPv4), а если IPv6 нет, то 0.0.0.0.
// В Alpine busybox wget резолвит localhost в ::1: при "0.0.0.0" healthcheck Coolify получал Connection refused.
}).listen(port, () => {
  console.log(`[server] Serving frontend dist on port ${port}`);
});
