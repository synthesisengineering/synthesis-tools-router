// Router smoke tests. Run: npm test
import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import worker, { REVIEW_SITE } from "../src/worker.js";

const ORIGIN = "https://tools.synthesiswriting.org";
const realFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = realFetch;
});

function get(path) {
  return new Request(ORIGIN + path, { method: "GET" });
}

describe("landing", () => {
  it("serves the index at /", async () => {
    const res = await worker.fetch(get("/"), {}, {});
    assert.equal(res.status, 200);
    const body = await res.text();
    assert.match(body, /synthesis writing tools/);
    assert.ok(body.includes(REVIEW_SITE));
  });
});

describe("unknown paths", () => {
  it("404s without reflecting markup", async () => {
    const res = await worker.fetch(get("/nope<script>"), {}, {});
    assert.equal(res.status, 404);
    const body = await res.text();
    assert.doesNotMatch(body, /<script>/);
    assert.match(body, /Path not found/);
  });
});

describe("tool proxy", () => {
  it("sends the bare prefix to the canonical editor", async () => {
    const res = await worker.fetch(get("/slopcheck"), {}, {});
    assert.equal(res.status, 308);
    assert.equal(res.headers.get("location"), REVIEW_SITE + "/");
  });

  it("forwards the stripped path with routing headers", async () => {
    let seen = null;
    globalThis.fetch = async (req) => {
      seen = req;
      return new Response("proxied", { status: 200 });
    };
    const res = await worker.fetch(
      get("/slopcheck/api/hosted/analyze?x=1"),
      {},
      {}
    );
    assert.equal(res.status, 200);
    assert.equal(await res.text(), "proxied");
    assert.equal(seen.url, "https://slopcheck.pages.dev/api/hosted/analyze?x=1");
    assert.equal(seen.headers.get("Host"), "slopcheck.pages.dev");
    assert.equal(seen.headers.get("X-Forwarded-Path-Prefix"), "/slopcheck");
  });

  it("moves the old editor to the public home, keeping link parameters", async () => {
    const res = await worker.fetch(get("/slopcheck/?example=footbridge"));
    assert.equal(res.status, 308);
    assert.equal(res.headers.get("location"), REVIEW_SITE + "/?example=footbridge");
  });

  it("serves same-origin handoffs and assets for people with the old editor open", async () => {
    for (const [oldPath, target] of [
      ["legacy-editor", "/"], ["legacy-compare", "/compare"], ["index.html?from=compare", "/?from=compare"],
      ["app.js", "/app.js"], ["api/review", "/api/review"]
    ]) {
      let seen;
      globalThis.fetch = async request => { seen = request; return new Response("ready"); };
      const res = await worker.fetch(get("/slopcheck/" + oldPath));
      assert.equal(res.status, 200);
      assert.equal(seen.url, "https://slopcheck.pages.dev" + target);
    }
  });
});

describe("the published address", () => {
  it("moves a tutorial link with its original query to the same lesson", async () => {
    globalThis.fetch = async () => new Response("old page");
    const response = await worker.fetch(get("/slopcheck/tutorial.html?lesson=1"));
    assert.equal(response.status, 308);
    assert.equal(response.headers.get("Location"), "https://storyreview.synthesiswork.org/tutorial?lesson=1");
  });
  it("lets a reporter finish submitting an open draft on the original origin", async () => {
    let upstream;
    globalThis.fetch = async request => { upstream = request; return new Response("review"); };
    const result = await worker.fetch(new Request(ORIGIN + "/slopcheck/api/review", {method:"POST", body:"fictional draft"}));
    assert.equal(await result.text(), "review");
    assert.equal(upstream.url, "https://slopcheck.pages.dev/api/review");
    assert.equal(await upstream.text(), "fictional draft");
  });
});
