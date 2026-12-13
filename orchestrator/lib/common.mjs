import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const LIB_DIR = dirname(fileURLToPath(import.meta.url));
export const ORCH_ROOT = resolve(LIB_DIR, "..");
export const PROJECT_ROOT = resolve(ORCH_ROOT, "..");

export function readText(path, fallback = undefined) {
  try {
    return readFileSync(path, "utf8");
  } catch (error) {
    if (error?.code === "ENOENT" && fallback !== undefined) return fallback;
    throw error;
  }
}

export function writeText(path, content) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content, "utf8");
}

export function ensureDir(path) {
  mkdirSync(path, { recursive: true });
}

export function exists(path) {
  return existsSync(path);
}

export function isDir(path) {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

export function listFiles(dir, filter = () => true) {
  const found = [];
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch (error) {
    if (error?.code === "ENOENT") return found;
    throw error;
  }
  for (const entry of entries) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) found.push(...listFiles(path, filter));
    else if (entry.isFile() && filter(path)) found.push(path);
  }
  return found.sort();
}

export function listMarkdown(dir) {
  return listFiles(dir, (path) => path.endsWith(".md"));
}

export function sha256(text) {
  return createHash("sha256").update(text).digest("hex");
}

export function pad(number, width = 4) {
  return String(number).padStart(width, "0");
}

export function readJson(path, fallback = undefined) {
  const raw = readText(path, undefined);
  if (raw === undefined) {
    if (fallback !== undefined) return fallback;
    throw new Error(`Missing JSON file: ${path}`);
  }
  try {
    return JSON.parse(raw);
  } catch (error) {
    throw new Error(`Invalid JSON at ${path}: ${error.message}`);
  }
}

export function writeJson(path, value) {
  writeText(path, JSON.stringify(value, null, 2) + "\n");
}

/**
 * Minimal flag parser: `--key value`, `--key=value`, repeated `--key` collects
 * into an array, bare words become positionals.
 */
export function flags(argv) {
  const out = { _: [] };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (!arg.startsWith("--")) {
      out._.push(arg);
      continue;
    }
    const body = arg.slice(2);
    const eq = body.indexOf("=");
    const key = eq >= 0 ? body.slice(0, eq) : body;
    let value;
    if (eq >= 0) value = body.slice(eq + 1);
    else if (argv[index + 1] !== undefined && !argv[index + 1].startsWith("--")) {
      value = argv[index + 1];
      index += 1;
    } else value = "1";
    if (out[key] === undefined) out[key] = value;
    else if (Array.isArray(out[key])) out[key].push(value);
    else out[key] = [out[key], value];
  }
  return out;
}

export function flagList(value) {
  if (value === undefined) return [];
  return Array.isArray(value) ? value : [value];
}

/** Same merge semantics as the old orchestrator: `--key value` pairs. */
export function pairs(values) {
  const out = {};
  for (const item of flagList(values)) {
    const eq = item.indexOf("=");
    if (eq < 0) continue;
    out[item.slice(0, eq)] = item.slice(eq + 1);
  }
  return out;
}

export function loadDotEnv(path) {
  const raw = readText(path, "");
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const match = /^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(trimmed);
    if (!match) continue;
    const key = match[1];
    let value = match[2].trim();
    if (
      (value.startsWith("\"") && value.endsWith("\""))
      || (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

export function fail(message) {
  console.error(String(message));
  process.exit(1);
}

/** Relative to orchestrator/ when inside it, otherwise absolute. */
export function shortPath(path) {
  const normalized = path.replaceAll("\\", "/");
  const root = ORCH_ROOT.replaceAll("\\", "/");
  return normalized.startsWith(root + "/") ? normalized.slice(root.length + 1) : normalized;
}
