import type { RedactResult } from "../types.js";

const PRIVATE_KEY_BLOCK_REGEX =
  /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g;
const PRIVATE_KEY_TRUNCATED_REGEX =
  /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----(?=[\r\n])[\s\S]{16,}?(?=\r?\n\r?\n|\r?\n#|$)/g;
const GITHUB_TOKEN_REGEX =
  /\b(?:gh[pousr]_[A-Za-z0-9_]{10,}|github_pat_[A-Za-z0-9_]{12,})\b/g;
const API_KEY_REGEX =
  /\b(?:sk-(?:proj|ant|live|test)-[A-Za-z0-9_-]{8,}|sk-[A-Za-z0-9_-]{10,}|AIza[0-9A-Za-z_-]{16,})\b/g;
const BEARER_REGEX =
  /\b(Bearer[ \t]+)(?!\[REDACTED:)[A-Za-z0-9\-._~+/]+=*/gi;
const JWT_REGEX =
  /\beyJ[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{4,}\b/g;
const ENV_ASSIGN_REGEX =
  /\b([A-Za-z0-9_]*(?:SECRET|TOKEN|PASSWORD|PASSWD|API_KEY|ACCESS_KEY|PRIVATE_KEY|CLIENT_SECRET))\s*=\s*(?!=)(?:"([^"\r\n]+)"|'([^'\r\n]+)'|([^\s\r\n,;'"`]+))/gi;
const STRUCTURED_SECRET_REGEX =
  /("?[A-Za-z0-9_]*(?:SECRET|TOKEN|PASSWORD|PASSWD|API_KEY|ACCESS_KEY|PRIVATE_KEY|CLIENT_SECRET)"?\s*:\s*)(?:"([^"\r\n]+)"|'([^'\r\n]+)')/gi;

const SAFE_VALUE_PLACEHOLDER_REGEX =
  /^(?:\[REDACTED:|true$|false$|null$|undefined$|process\.env\.|os\.environ|env\.|\$\{?[A-Za-z0-9_]+\}?$)/i;

export function redactSecrets(input: string): RedactResult {
  if (!input) {
    return { text: input, redactedCount: 0, types: [] };
  }

  let text = input;
  let redactedCount = 0;
  const typesSet = new Set<string>();

  const record = (type: string): void => {
    redactedCount += 1;
    typesSet.add(type);
  };

  text = text.replace(PRIVATE_KEY_BLOCK_REGEX, () => {
    record("PRIVATE_KEY");
    return "[REDACTED:PRIVATE_KEY]";
  });

  text = text.replace(PRIVATE_KEY_TRUNCATED_REGEX, () => {
    record("PRIVATE_KEY");
    return "[REDACTED:PRIVATE_KEY]";
  });

  text = text.replace(GITHUB_TOKEN_REGEX, () => {
    record("GITHUB_TOKEN");
    return "[REDACTED:GITHUB_TOKEN]";
  });

  text = text.replace(API_KEY_REGEX, () => {
    record("API_KEY");
    return "[REDACTED:API_KEY]";
  });

  text = text.replace(BEARER_REGEX, (_match, prefix: string) => {
    record("BEARER_TOKEN");
    return `${prefix}[REDACTED:BEARER_TOKEN]`;
  });

  text = text.replace(JWT_REGEX, () => {
    record("JWT");
    return "[REDACTED:JWT]";
  });

  text = text.replace(
    ENV_ASSIGN_REGEX,
    (
      fullMatch,
      key: string,
      doubleQuoted: string | undefined,
      singleQuoted: string | undefined,
      unquoted: string | undefined
    ) => {
      const value = doubleQuoted ?? singleQuoted ?? unquoted ?? "";
      if (!value || SAFE_VALUE_PLACEHOLDER_REGEX.test(value)) {
        return fullMatch;
      }
      record("ENV_SECRET");
      return `${key}=[REDACTED:ENV_SECRET]`;
    }
  );

  text = text.replace(
    STRUCTURED_SECRET_REGEX,
    (
      fullMatch,
      prefix: string,
      doubleQuoted: string | undefined,
      singleQuoted: string | undefined
    ) => {
      const value = doubleQuoted ?? singleQuoted ?? "";
      if (!value || SAFE_VALUE_PLACEHOLDER_REGEX.test(value)) {
        return fullMatch;
      }
      record("ENV_SECRET");
      const quote = doubleQuoted !== undefined ? '"' : "'";
      return `${prefix}${quote}[REDACTED:ENV_SECRET]${quote}`;
    }
  );

  return {
    text,
    redactedCount,
    types: Array.from(typesSet),
  };
}
