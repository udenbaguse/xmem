import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  parseFrontmatter,
  serializeFrontmatter,
} from "../src/core/frontmatter.js";

describe("frontmatter parser & serializer", () => {
  it("parses scalar fields and array lists with CRLF line endings", () => {
    const raw = [
      "---",
      "feature: feat-payment-webhook",
      'title: "Payment: Webhook Verification #1"',
      "status: in-progress",
      "branch: feat/payment-webhook",
      "key_files:",
      "  - src/payments/webhook.ts",
      "  - src/payments/signature.ts",
      "---",
      "",
      "## Ringkasan Fitur",
      "Verifikasi signature HMAC SHA-256.",
    ].join("\r\n");

    const parsed = parseFrontmatter(raw);
    assert.equal(parsed.hasFrontmatter, true);
    assert.equal(parsed.data.feature, "feat-payment-webhook");
    assert.equal(parsed.data.title, "Payment: Webhook Verification #1");
    assert.equal(parsed.data.status, "in-progress");
    assert.equal(parsed.data.branch, "feat/payment-webhook");
    assert.deepEqual(parsed.data.key_files, [
      "src/payments/webhook.ts",
      "src/payments/signature.ts",
    ]);
    assert.equal(
      parsed.body,
      "## Ringkasan Fitur\nVerifikasi signature HMAC SHA-256."
    );
  });

  it("handles inline empty arrays and markdown without frontmatter", () => {
    const noFm = "# Just Markdown\r\nHello world";
    const res1 = parseFrontmatter(noFm);
    assert.equal(res1.hasFrontmatter, false);
    assert.deepEqual(res1.data, {});
    assert.equal(res1.body, "# Just Markdown\nHello world");

    const withEmptyArr = "---\nfeature: empty-list\nkey_files: []\n---\n\nBody";
    const res2 = parseFrontmatter(withEmptyArr);
    assert.equal(res2.hasFrontmatter, true);
    assert.deepEqual(res2.data.key_files, []);
    assert.equal(res2.body, "Body");
  });

  it("round-trips serialized frontmatter and body cleanly", () => {
    const inputData = {
      feature: "auth-flow",
      title: "OAuth2 Flow: PKCE Support",
      status: "done",
      branch: "feat/auth-flow",
      updated_at: "2026-12-07T13:30:00.000Z",
      last_agent: "codex",
      summary: "PKCE verification with state check",
      key_files: ["src/auth/pkce.ts", "src/auth/session.ts"],
    };
    const inputBody = "## Ringkasan Fitur\nPKCE implementation.\n\n## Keputusan Teknis & Batasan\n- Use SHA-256.";

    const serialized = serializeFrontmatter(inputData, inputBody);
    const parsed = parseFrontmatter(serialized);

    assert.equal(parsed.hasFrontmatter, true);
    assert.deepEqual(parsed.data, inputData);
    assert.equal(parsed.body.trim(), inputBody.trim());
  });
});
