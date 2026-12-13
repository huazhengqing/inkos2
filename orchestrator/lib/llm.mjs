import { join, resolve } from "node:path";

import {
  ORCH_ROOT,
  PROJECT_ROOT,
  exists,
  fail,
  flags,
  flagList,
  isDir,
  listMarkdown,
  loadDotEnv,
  pairs,
  readJson,
  readText,
  shortPath,
  sha256,
  writeText,
} from "./common.mjs";
import { loadProfile, renderConstraints, renderPlatform, stageSkills } from "./profile.mjs";

const args = flags(process.argv.slice(2));

function requireFlag(name) {
  if (!args[name]) fail(`llm: missing --${name}`);
  return args[name];
}

loadDotEnv(join(ORCH_ROOT, ".env"));
loadDotEnv(join(PROJECT_ROOT, ".env"));

const run = args.run?.trim();
const runFile = run ? join(ORCH_ROOT, "runs", run, "run.json") : null;
if (runFile && !exists(runFile)) {
  fail(`llm: ${runFile} 不存在。foundation/volume/chapter 是子 DAG，入口请用 long-full / long-serial / short-full（它们的第一步是 plan request）。`);
}
const config = run
  ? readJson(runFile)
  : loadProfile(requireFlag("profile"));
const promptPath = resolve(ORCH_ROOT, requireFlag("prompt"));
const outPath = resolve(ORCH_ROOT, requireFlag("out"));
const stage = args.stage ?? "unknown";
const model = args.model ?? process.env.INKOS_ORCH_MODEL ?? "deepseek-chat";
const maxTokens = Number(args["max-tokens"] ?? 16000);
const temperature = Number(args.temperature ?? 0.6);
const vars = pairs(args.var ?? []);

if (args["skip-existing"] && exists(outPath)) {
  console.log(`llm: skip existing ${outPath}`);
  process.exit(0);
}

function normalizeRef(value) {
  return String(value ?? "").trim().replaceAll("\\", "/").replace(/^references\//, "").replace(/^\.\//, "");
}

function referenceSelected(relativePath, filters) {
  if (!filters || filters.length === 0) return true;
  const normalized = normalizeRef(relativePath);
  return filters.some((filter) => {
    const wanted = normalizeRef(filter);
    return normalized === wanted || normalized.endsWith(`/${wanted}`);
  });
}

function readSkillPack(ids, refFilters) {
  const blocks = [];
  for (const id of ids) {
    const dir = join(PROJECT_ROOT, "packages", "core", "skills", id);
    const skill = readText(join(dir, "SKILL.md"), undefined);
    if (skill === undefined) {
      console.error(`llm: skill not found, ignored: ${id}`);
      continue;
    }
    const references = listMarkdown(join(dir, "references"))
      .filter((path) => referenceSelected(path.slice(dir.length + 1).replaceAll("\\", "/"), refFilters))
      .map((path) => `#### Reference: ${path.slice(dir.length + 1).replaceAll("\\", "/")}\n\n${readText(path).trim()}`)
      .join("\n\n");
    blocks.push([`### ${id}`, skill.trim(), references].filter(Boolean).join("\n\n"));
  }
  return blocks.join("\n\n");
}

function readContextSource(raw) {
  const [label, pathAndLimit] = splitOnce(raw, "=");
  if (!label || !pathAndLimit) throw new Error(`llm: --context expects label=path, got "${raw}"`);
  const [path, limit] = splitOnce(pathAndLimit, ":");
  const absolute = resolve(ORCH_ROOT, path);
  let content;
  if (isDir(absolute)) {
    content = listMarkdown(absolute)
      .map((file) => `##### ${file.slice(absolute.length + 1).replaceAll("\\", "/")}\n\n${readText(file).trim()}`)
      .join("\n\n");
  } else {
    content = readText(absolute, "");
  }
  if (!content.trim()) return null;
  const max = limit ? Number(limit) : 0;
  const trimmed = max > 0 ? content.trim().slice(-max) : content.trim();
  return `## ${label}\n\n${trimmed}`;
}

function splitOnce(value, separator) {
  const index = value.indexOf(separator);
  if (index < 0) return [value, ""];
  return [value.slice(0, index), value.slice(index + separator.length)];
}

const skillIds = args.skills
  ? String(args.skills).split(",").map((item) => item.trim()).filter(Boolean)
  : stageSkills(config, stage);

const refFilters = config.skillRefs?.[stage];
const systemParts = [
  readText(join(ORCH_ROOT, "prompts", "parts", "_system.md"), "").trim(),
  readSkillPack(skillIds, refFilters),
].filter(Boolean);

const contextBlocks = flagList(args.context)
  .map(readContextSource)
  .filter(Boolean);

const varBlock = Object.keys(vars).length
  ? ["## 本次变量", "", ...Object.entries(vars).map(([key, value]) => `- ${key}: ${value}`)].join("\n")
  : "";

let task = readText(promptPath);
for (const [key, value] of Object.entries(vars)) {
  task = task.replaceAll(`{{${key}}}`, value);
}
const unresolved = task.match(/\{\{[a-zA-Z0-9_]+\}\}/);
if (unresolved) fail(`llm: prompt ${promptPath} still has unresolved placeholder ${unresolved[0]}`);

const platformSnippet = config.platformPrompt
  ? readText(config.platformPrompt, "").trim()
  : "";

const user = [
  "# 平台参数",
  renderPlatform(config),
  platformSnippet ? `\n${platformSnippet}` : "",
  "",
  renderConstraints(config),
  varBlock,
  "",
  "# 参考材料",
  ...(contextBlocks.length ? contextBlocks : ["（无）"]),
  "",
  "# 任务",
  task.trim(),
].filter((line) => line !== "").join("\n\n");

const system = systemParts.join("\n\n") || "你是专业的中文商业网文主编。";

const cacheKey = sha256([system, user, model, maxTokens, temperature].join("\u0000"));
const cacheDir = join(ORCH_ROOT, ".cache", "llm");
const cachePath = join(cacheDir, `${cacheKey}.md`);

function endpoint(baseUrl) {
  const normalized = baseUrl.replace(/\/+$/, "");
  return normalized.endsWith("/chat/completions") ? normalized : `${normalized}/chat/completions`;
}

async function callModel() {
  const baseUrl = process.env.INKOS_ORCH_BASE_URL?.trim();
  const apiKey = process.env.INKOS_ORCH_API_KEY?.trim() || process.env.OPENAI_API_KEY?.trim();
  if (!baseUrl) fail("llm: INKOS_ORCH_BASE_URL is not set (orchestrator/.env).");
  const response = await fetch(endpoint(baseUrl), {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey ?? ""}` },
    body: JSON.stringify({
      model,
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
      temperature,
      max_tokens: maxTokens,
    }),
  });
  if (!response.ok) {
    const body = await response.text();
    fail(`llm: HTTP ${response.status} ${body.slice(0, 2000)}`);
  }
  const data = await response.json();
  const content = data?.choices?.[0]?.message?.content;
  if (typeof content !== "string" || !content.trim()) {
    fail(`llm: empty content ${JSON.stringify(data).slice(0, 1000)}`);
  }
  return { content: content.trim(), usage: data.usage ?? {} };
}

const started = Date.now();
let content;
let usage = {};
let cached = false;
if (exists(cachePath)) {
  content = readText(cachePath);
  cached = true;
} else {
  const result = await callModel();
  content = result.content;
  usage = result.usage;
  writeText(cachePath, content + "\n");
}
writeText(outPath, content + "\n");

if (run) {
  const ledgerPath = join(ORCH_ROOT, "runs", run, "ledger.jsonl");
  const line = JSON.stringify({
    ts: new Date().toISOString(),
    stage,
    model,
    prompt: shortPath(promptPath),
    promptSha: cacheKey.slice(0, 16),
    cached,
    ms: Date.now() - started,
    out: shortPath(outPath),
    inputTokens: usage.prompt_tokens ?? null,
    outputTokens: usage.completion_tokens ?? null,
    chars: content.length,
  });
  writeText(ledgerPath, (readText(ledgerPath, "").trimEnd() + "\n" + line + "\n").trimStart());
}

console.log(`llm: ${cached ? "cache" : "api"} ${shortPath(outPath)} (${content.length} 字)`);
