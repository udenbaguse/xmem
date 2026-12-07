import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { redactSecrets } from "../src/core/redactor.js";

describe("secret redactor", () => {
  it("redacts API keys, GitHub tokens, JWT, Bearer headers, and private keys", () => {
    const sample = [
      "OPENAI_API_KEY=sk-proj-1234567890abcdef",
      "ANTHROPIC=sk-ant-api03-abcdefgh123456",
      "GOOGLE_KEY=AIzaSyDummyGoogleApiKey12345678",
      "GH=ghp_1234567890abcdefghij",
      "GH_PAT=github_pat_11ABCDEF0123456789_xyz",
      "Authorization: Bearer super_secret_bearer_token_999",
      "token=eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTYifQ.sig12345",
      "-----BEGIN RSA PRIVATE KEY-----",
      "MIIBOgIBAAJBALeFakeKeyMaterialLine1234567890",
      "-----END RSA PRIVATE KEY-----",
    ].join("\n");

    const result = redactSecrets(sample);

    assert.ok(!result.text.includes("sk-proj-1234567890abcdef"));
    assert.ok(!result.text.includes("sk-ant-api03-abcdefgh123456"));
    assert.ok(!result.text.includes("AIzaSyDummyGoogleApiKey12345678"));
    assert.ok(!result.text.includes("ghp_1234567890abcdefghij"));
    assert.ok(!result.text.includes("github_pat_11ABCDEF0123456789_xyz"));
    assert.ok(!result.text.includes("super_secret_bearer_token_999"));
    assert.ok(!result.text.includes("eyJhbGciOiJIUzI1NiJ9"));
    assert.ok(!result.text.includes("MIIBOgIBAAJBALeFakeKeyMaterialLine1234567890"));

    assert.ok(result.text.includes("[REDACTED:API_KEY]"));
    assert.ok(result.text.includes("[REDACTED:GITHUB_TOKEN]"));
    assert.ok(result.text.includes("Bearer [REDACTED:BEARER_TOKEN]"));
    assert.ok(result.text.includes("[REDACTED:JWT]"));
    assert.ok(result.text.includes("[REDACTED:PRIVATE_KEY]"));
    assert.equal(result.redactedCount, 8);
  });

  it("redacts sensitive env assignments and JSON secret fields", () => {
    const sample = [
      'DB_PASSWORD="my-db-password-123"',
      "WEBHOOK_SECRET=whsec_987654321",
      'AUTH_TOKEN=tok_abc_12345',
      '{"api_key": "manual-key-val", "password": "pw-value"}',
    ].join("\n");

    const result = redactSecrets(sample);
    assert.ok(!result.text.includes("my-db-password-123"));
    assert.ok(!result.text.includes("whsec_987654321"));
    assert.ok(!result.text.includes("tok_abc_12345"));
    assert.ok(!result.text.includes("manual-key-val"));
    assert.ok(!result.text.includes("pw-value"));
    assert.equal(result.redactedCount, 5);
  });

  it("does not false-positive normal code or double-redact placeholders", () => {
    const safe = [
      "tokenBudget: 1800",
      "redactSecrets: true",
      "const key = process.env.API_KEY;",
      "interface User { password: string; }",
      "OPENAI_API_KEY=[REDACTED:API_KEY]",
    ].join("\n");

    const result = redactSecrets(safe);
    assert.equal(result.redactedCount, 0);
    assert.equal(result.text, safe);
  });
});
