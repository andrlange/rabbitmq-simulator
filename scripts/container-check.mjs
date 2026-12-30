// Checks a built image as a proxy with TLS in front of it would see it:
//   node scripts/container-check.mjs [image]
// Starts the image read-only on a free local port and removes that container again.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { request } from "node:http";

const version = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version;
const image = process.argv[2] ?? `rabbitmq-simulator:${version}`;
const HOST = "sim.example";
const ORIGIN = `https://${HOST}`;
const docker = (...args) => execFileSync("docker", args, { encoding: "utf8" }).trim();

const canonical = (url) => `<${url}>; rel="canonical"`;

const errors = [];
const check = (ok, message) => { if (!ok) errors.push(message); };

const id = docker("run", "-d", "--rm", "-p", "127.0.0.1::8080", "--read-only", "--tmpfs", "/tmp", "--cap-drop", "ALL", "--security-opt", "no-new-privileges", image);
try {
  const port = Number(docker("port", id, "8080/tcp").split("\n")[0].split(":").pop());
  const get = (path, headers = { host: HOST, "x-forwarded-proto": "https" }) => new Promise((resolve, reject) => {
    const req = request({ host: "127.0.0.1", port, path, headers, timeout: 5000 }, (res) => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (d) => { body += d; });
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body }));
    });
    req.on("timeout", () => req.destroy(new Error(`timeout: ${path}`)));
    req.on("error", reject);
    req.end();
  });
  const ready = async (tries = 50) => {
    try { if ((await get("/healthz")).status === 200) return; } catch { /* not up yet */ }
    if (tries === 0) throw new Error("the container does not answer");
    await new Promise((r) => { setTimeout(r, 100); });
    await ready(tries - 1);
  };
  await ready();

  const sitemap = await get("/sitemap.xml");
  check(sitemap.status === 200 && sitemap.headers["content-type"] === "application/xml", `sitemap.xml: ${sitemap.status} ${sitemap.headers["content-type"]}`);
  check(!sitemap.body.includes("simulator.invalid"), "sitemap.xml still contains the placeholder");
  const urls = [...sitemap.body.matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => m[1]);
  check(urls.length === 26, `sitemap.xml lists ${urls.length} pages, expected 26`);
  check([...sitemap.body.matchAll(/href="([^"]*)"/g)].every((m) => m[1].startsWith(`${ORIGIN}/`)), "sitemap.xml: language versions with another origin");
  const plain = await get("/sitemap.xml", { host: "localhost:1234" });
  check(plain.body.includes("<loc>http://localhost/"), "sitemap.xml does not follow host and scheme of the request");

  await Promise.all(urls.map(async (url) => {
    check(url.startsWith(`${ORIGIN}/`), `sitemap.xml: ${url} has another origin`);
    const res = await get(new URL(url).pathname);
    check(res.status === 200, `${url}: ${res.status}`);
    check(res.headers.link === canonical(url), `${url}: canonical is ${res.headers.link}`);
    check(res.headers["content-security-policy"]?.includes("connect-src 'none'") && res.headers["x-content-type-options"] === "nosniff", `${url}: security headers missing`);
    check(res.headers["cache-control"] === "no-cache", `${url}: cache-control is ${res.headers["cache-control"]}`);
  }));

  for (const [path, target] of [["/learn/?x=1", "/learn/"], ["/learn/index.html", "/learn/"], ["/de/index.html", "/de/"], ["/?x=1", "/"], ["/index.html", "/"]]) {
    const res = await get(path);
    check(res.status === 200 && res.headers.link === canonical(ORIGIN + target), `${path}: ${res.status}, canonical ${res.headers.link}`);
  }
  for (const path of ["/learn", "/de/learn", "/versions", "/learn/quorum", "/de"]) {
    const res = await get(path);
    check(res.status === 301 && res.headers.location === `${path}/`, `${path}: ${res.status} to ${res.headers.location}`);
  }
  for (const path of ["/nope", "/learn/nope/", "/de/nope", "/es/learn/"]) {
    const res = await get(path);
    check(res.status === 404 && res.headers.link === undefined && res.body.includes("Page not found"), `${path}: ${res.status}, canonical ${res.headers.link}`);
  }
  for (const path of ["/favicon.svg", "/robots.txt", "/THIRD_PARTY_NOTICES.txt"]) {
    const res = await get(path);
    check(res.status === 200 && res.headers.link === undefined, `${path}: ${res.status}, canonical ${res.headers.link}`);
  }
} finally {
  docker("rm", "-f", id);
}

if (errors.length > 0) {
  console.error(errors.map((e) => `✗ ${e}`).join("\n"));
  process.exit(1);
}
console.log(`${image}: pages, redirects, canonicals and sitemap are correct.`);
