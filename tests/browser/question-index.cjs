// Run after npm run check:site. Set CHROME_PATH if Chrome isn't in the default location.
// This opt-in suite fetches the page's pinned MiniSearch script once. Video requests are blocked.
// node tests/browser/question-index.cjs [--baseline] [click destination passage paging]
// Redirect stdout to a JSON file to keep the observations and complete result order.
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { once } = require("node:events");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const { setTimeout: delay } = require("node:timers/promises");
const puppeteer = require("puppeteer-core");

const root = path.resolve(__dirname, "../../site/public");
const prefix = "/ancient-egypt-and-the-bible/";
const scenarios = ["click", "destination", "passage", "paging"];
const types = {
  ".js": "application/javascript", ".css": "text/css", ".json": "application/json",
  ".html": "text/html; charset=utf-8", ".svg": "image/svg+xml"
};

function serve(req, res) {
  const pathname = new URL(req.url, "http://localhost").pathname;
  const file = path.resolve(root, pathname.slice(prefix.length), pathname.endsWith("/") ? "index.html" : "");
  if (!pathname.startsWith(prefix) || !file.startsWith(root + path.sep) || !fs.statSync(file, { throwIfNoEntry: false })?.isFile()) {
    return res.writeHead(404).end();
  }
  res.setHeader("Content-Type", types[path.extname(file)] || "application/octet-stream");
  fs.createReadStream(file).pipe(res);
}

async function search(baseUrl, page, params = {}) {
  // MiniSearch loads asynchronously. A second tab can throttle timers in the first.
  await page.bringToFront();
  await page.goto(baseUrl + "search/?" + new URLSearchParams(params));
  await page.waitForFunction(() => /results|unavailable/.test(document.querySelector("[data-result-count]")?.textContent),
    { polling: "mutation", timeout: 60000 });
  assert.equal(await page.$eval("[data-search-input]", el => el.disabled), false, "Search failed to load");
  assert.equal(await page.$$eval("h1", headings => headings.length), 1);
  assert.match(await page.$eval('meta[name="robots"]', el => el.content), /\bnoindex\b/);
}

async function results(page) {
  return page.$$eval("[data-result-item]", (items, prefix) => items.map(item => {
    const href = item.querySelector("[data-episode-link]").href;
    const row = item.querySelector("[data-result-meta]").textContent.match(/question (\d+)/);
    return {
      content_path: new URL(href).pathname.slice(prefix.length),
      row_index: row ? Number(row[1]) : null,
      href,
      video: item.querySelector("[data-video-link]")?.href || null
    };
  }), prefix);
}

async function expandAll(page) {
  await page.evaluate(() => {
    const more = document.querySelector("[data-load-more]");
    while (!more.hidden) {
      const list = document.querySelector("[data-search-results]");
      const before = list.childElementCount;
      more.click();
      if (list.childElementCount <= before) throw Error("Show more did not append results");
    }
  });
}

function videoTarget(value) {
  const url = new URL(value);
  assert.equal(url.protocol, "https:");
  assert.equal(url.searchParams.getAll("t").length, 1);
  const time = url.searchParams.get("t");
  assert.match(time, /^\d+s?$/);
  const seconds = Number(time.replace(/s$/, ""));
  if (url.hostname === "youtu.be") return [url.pathname.slice(1), seconds];
  assert.match(url.hostname, /^(www\.)?youtube\.com$/);
  assert.equal(url.pathname, "/watch");
  assert.equal(url.searchParams.getAll("v").length, 1);
  return [url.searchParams.get("v"), seconds];
}

// Browser-level interception covers the first request of noopener tabs as well.
async function intercept(browser, scriptUrl, bytes) {
  const session = await browser.target().createCDPSession();
  const documents = [];
  session.on("Fetch.requestPaused", async ({ requestId, request, resourceType }) => {
    if (resourceType === "Document") documents.push(request.url);
    const script = request.url === scriptUrl;
    await session.send("Fetch.fulfillRequest", {
      requestId, responseCode: script ? 200 : 403,
      responseHeaders: [{ name: "Content-Type", value: script ? types[".js"] : "text/plain" }],
      body: script ? bytes.toString("base64") : ""
    });
  });
  await session.send("Fetch.enable", { patterns: [{ urlPattern: "https://*" }] });

  return async function watch(page, click) {
    const context = page.browserContext();
    const tabs = [];
    const onTarget = target => { if (target.type() === "page") tabs.push(target); };
    const start = documents.length;
    context.on("targetcreated", onTarget);
    try {
      await click();
      for (let i = 0; i < 30 && (!tabs.length || documents.length === start); i++) await delay(50);
      await delay(100);
      return { targets: tabs.length, urls: documents.slice(start) };
    } finally {
      context.off("targetcreated", onTarget);
      for (const target of tabs) await (await target.page())?.close();
    }
  };
}

async function main() {
  const args = process.argv.slice(2);
  const baseline = args.includes("--baseline");
  const selected = args.filter(arg => arg !== "--baseline");
  if (selected.length === 0) selected.push(...scenarios);
  for (const name of selected) assert.ok(scenarios.includes(name), "Unknown scenario " + name);

  const html = fs.readFileSync(path.join(root, "search/index.html"), "utf8");
  const [scriptUrl, version] = html.match(/https:\/\/cdn\.jsdelivr\.net\/npm\/minisearch@([\d.]+)\/dist\/umd\/index\.min\.js/);
  const response = await fetch(scriptUrl, { redirect: "error", signal: AbortSignal.timeout(20000) });
  assert.equal(response.status, 200, scriptUrl);
  const bytes = Buffer.from(await response.arrayBuffer());
  const docs = JSON.parse(fs.readFileSync(path.join(root, "search/docs.json"), "utf8"));
  const evidence = {
    miniSearch: version,
    questions: createHash("sha256").update(fs.readFileSync(path.join(root, "../data/questions.json"))).digest("hex")
  };
  const server = http.createServer(serve);
  let browser;
  try {
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const baseUrl = "http://127.0.0.1:" + server.address().port + prefix;
    browser = await puppeteer.launch({
      executablePath: process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe",
      headless: true,
      protocolTimeout: 30000,
      args: ["--disable-background-networking", "--no-proxy-server", "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"]
    });
    evidence.browser = await browser.version();
    const watch = await intercept(browser, scriptUrl, bytes);
    for (const name of selected) {
      const context = await browser.createBrowserContext();
      const errors = [];
      const newPage = async () => {
        const page = await context.newPage();
        page.on("pageerror", error => errors.push(error.message));
        await page.setViewport({ width: 1366, height: 900 });
        return page;
      };
      try {
        const run = require("./question-index-" + name + ".cjs");
        evidence[name] = await run({
          baseline, context, baseUrl, newPage, search: search.bind(null, baseUrl),
          docs, watch, videoTarget, results, expandAll
        });
        assert.deepEqual(errors, []);
        console.error(name, baseline ? "captured" : "passed");
      } catch (error) {
        console.error(name, error);
        evidence[name] = { error: error.stack, errors };
        process.exitCode = 1;
      } finally {
        await context.close();
      }
    }
    console.log(JSON.stringify(evidence));
  } finally {
    await browser?.close();
    server.close();
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
