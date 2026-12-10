import assert from "node:assert/strict";
import { test } from "node:test";
import { POST as inspectPost } from "../app/api/inspect/route";
import { clientIp } from "../lib/limits";

const originalVercel = process.env.VERCEL;

function setVercel(value: string | undefined) {
  if (value === undefined) delete process.env.VERCEL;
  else process.env.VERCEL = value;
}

test("LIMITS: on Vercel, the platform header is the client IP and x-forwarded-for is ignored", () => {
  setVercel("1");
  try {
    const request = new Request("http://test/api/inspect", {
      headers: { "x-vercel-forwarded-for": "203.0.113.7, 10.0.0.1", "x-forwarded-for": "198.51.100.9" }
    });
    assert.equal(clientIp(request), "203.0.113.7");
  } finally { setVercel(originalVercel); }
});

test("LIMITS: off Vercel, forwarded headers are ignored — every request shares one bucket", () => {
  setVercel(undefined);
  try {
    assert.equal(clientIp(new Request("http://test/api/inspect", { headers: { "x-forwarded-for": "198.51.100.1" } })), "direct");
    assert.equal(clientIp(new Request("http://test/api/inspect", { headers: { "x-vercel-forwarded-for": "203.0.113.7" } })), "direct");
    assert.equal(clientIp(new Request("http://test/api/inspect")), "direct");
  } finally { setVercel(originalVercel); }
});

test("LIMITS: off Vercel, spoofed x-forwarded-for values cannot mint fresh buckets", async () => {
  setVercel(undefined);
  try {
    for (let i = 0; i < 10; i++) {
      const response = await inspectPost(new Request("http://test/api/inspect", {
        method: "POST", headers: { "x-forwarded-for": `spoof-${i}` }, body: "not-json"
      }));
      assert.equal(response.status, 400, `request ${i} should charge, then fail body validation`);
    }
    const eleventh = await inspectPost(new Request("http://test/api/inspect", {
      method: "POST", headers: { "x-forwarded-for": "spoof-fresh" }, body: "not-json"
    }));
    assert.equal(eleventh.status, 429);
    assert.equal(eleventh.headers.get("Retry-After"), "60");
  } finally { setVercel(originalVercel); }
});
