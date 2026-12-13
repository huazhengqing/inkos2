import { readdirSync } from "node:fs";
import { join, resolve } from "node:path";

import {
  ORCH_ROOT,
  PROJECT_ROOT,
  ensureDir,
  exists,
  fail,
  flags,
  listMarkdown,
  readJson,
  readText,
  shortPath,
  writeJson,
  writeText,
} from "./common.mjs";
import { loadProfile, mergeRequest } from "./profile.mjs";

const args = flags(process.argv.slice(2));
const command = args._[0];

function runDir() {
  if (!args.run) fail("plan: --run is required");
  return join(ORCH_ROOT, "runs", args.run);
}

function runConfig() {
  const file = join(runDir(), "run.json");
  if (!exists(file)) fail(`plan: no ${file}; run the 'request' step first`);
  return readJson(file);
}

function listDir(dir) {
  try {
    return readdirSync(dir);
  } catch (error) {
    if (error?.code === "ENOENT") return [];
    throw error;
  }
}

function chapterNumbers() {
  return listDir(join(runDir(), "chapters"))
    .filter((name) => /^ch-\d{4}\.result\.json$/.test(name))
    .map((name) => Number(name.slice(3, 7)))
    .sort((a, b) => a - b);
}

/** 连续前缀长度：和内核 resolveContiguousChapterPrefix 同一口径。 */
function contiguousPrefix(numbers) {
  const set = new Set(numbers.filter((value) => Number.isInteger(value) && value > 0));
  let count = 0;
  while (set.has(count + 1)) count += 1;
  return count;
}

/** 内核已落盘的章号：优先 index.json，回退 chapters/*.md 文件名。 */
function kernelChapterNumbers() {
  const workId = workIdOrNull();
  if (!workId) return [];
  const chaptersDir = join(PROJECT_ROOT, "works", workId, "source", "chapters");
  const indexPath = join(chaptersDir, "index.json");
  if (exists(indexPath)) {
    const index = readJson(indexPath);
    if (Array.isArray(index)) {
      return index.map((entry) => entry?.number).filter((value) => Number.isInteger(value));
    }
  }
  return listDir(chaptersDir)
    .map((name) => /^(\d+)_/.exec(name)?.[1])
    .filter(Boolean)
    .map(Number);
}

function workIdOrNull() {
  const file = join(runDir(), "work.json");
  if (!exists(file)) return null;
  const data = readJson(file);
  return data.workId || null;
}

/**
 * 下一章 = 内核已落盘章的连续前缀 + 1（与内核 resolveContiguousChapterPrefix 同口径），
 * 再与编排器自己的 result 文件取大者。"写完正文但 result 没落盘"的中断场景
 * 不会导致章号错位或重复写。
 */
function nextChapter() {
  return Math.max(
    contiguousPrefix(kernelChapterNumbers()),
    contiguousPrefix(chapterNumbers()),
  ) + 1;
}

function allChapterNumbers() {
  return [...new Set([...kernelChapterNumbers(), ...chapterNumbers()])].sort((a, b) => a - b);
}

/** 章元数据：优先内核 index.json，回退编排器 result 文件。 */
function chapterMeta(number) {
  const workId = workIdOrNull();
  const indexPath = workId
    ? join(PROJECT_ROOT, "works", workId, "source", "chapters", "index.json")
    : null;
  if (indexPath && exists(indexPath)) {
    const index = readJson(indexPath);
    if (Array.isArray(index)) {
      const entry = index.find((item) => item?.number === number);
      if (entry) return entry;
    }
  }
  const resultPath = join(runDir(), "chapters", `ch-${pad(number)}.result.json`);
  if (exists(resultPath)) return readJson(resultPath);
  // 最后回退：只从章文件名拿到标题（字数/审稿信息以内核 index 为准）
  if (workId) {
    const file = listDir(join(PROJECT_ROOT, "works", workId, "source", "chapters"))
      .filter((name) => name.startsWith(`${pad(number)}_`) && name.endsWith(".md"))
      .sort()
      .at(0);
    if (file) return { number, title: file.slice(5, -3), wordCount: null, observations: [] };
  }
  return null;
}

function workId() {
  const file = join(runDir(), "work.json");
  if (!exists(file)) fail(`plan: no ${file}; run the foundation step first`);
  const data = readJson(file);
  if (!data.workId) fail(`plan: ${file} has no workId`);
  return data.workId;
}

function pad(number) {
  return String(number).padStart(4, "0");
}

function today() {
  // 本地日期：发布单要和 `date +%F` 对齐，不能用 UTC。
  const now = new Date();
  const pad2 = (value) => String(value).padStart(2, "0");
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
}

function batchFile() {
  return join(runDir(), "foundation", `batch-${today()}.json`);
}

/** Today's batch: created once per day, then reused so retries keep the same target. */
function ensureBatch() {
  const file = batchFile();
  if (exists(file)) return readJson(file);
  const config = runConfig();
  const count = Number(args.count ?? config.dailyChapters ?? 3);
  const start = nextChapter();
  const batch = { date: today(), count, start, target: start + count - 1 };
  writeJson(file, batch);
  return batch;
}

/** 还有今天的章要写吗？书已写完也算“写完”。 */
function batchMore() {
  const config = runConfig();
  const batch = ensureBatch();
  if (nextChapter() > config.targetChapters) return { more: false, batch, reason: "book finished" };
  if (nextChapter() > batch.target) return { more: false, batch, reason: `batch done (${batch.start}-${batch.target})` };
  return { more: true, batch, reason: `next ${nextChapter()} <= ${batch.target}` };
}


function lastChapterTail(chapter) {
  if (chapter <= 1) return "（这是第一卷第一章，无上一章。）";
  const chaptersDir = join(PROJECT_ROOT, "works", workId(), "source", "chapters");
  const file = listDir(chaptersDir)
    .filter((name) => name.startsWith(`${pad(chapter - 1)}_`) && name.endsWith(".md"))
    .sort()
    .at(0);
  if (!file) return "（未找到上一章正文）";
  return readText(join(chaptersDir, file)).trim().slice(-Number(args.limit ?? 1600));
}

function printValue(value) {
  if (typeof value === "boolean") console.log(value ? "1" : "0");
  else if (value === undefined || value === null) console.log("");
  else console.log(String(value));
}

/** 全书设计维度顺序（与 prompts/ 里的维度同名，索引见 skills/.../references/story_frame_design.md）。 */
const DESIGN_PARTS = [
  ["stance", "读者立场与作者立场"],
  ["positioning", "卖点与竞品"],
  ["promise", "读者承诺与推进"],
  ["story-core", "故事核"],
  ["worldview", "世界观"],
  ["world-rules", "世界规则与等级"],
  ["golden", "金手指"],
  ["character-system", "角色系统"],
  ["character-design", "单角色设计"],
  ["conflict", "冲突与张力"],
  ["storylines", "多线与因果"],
  ["narrative", "叙事策略"],
  ["opening", "开篇设计"],
  ["structure", "卷级设计"],
  ["adaptation", "改编适配"],
];

function designParts({ before, all }) {
  if (!all && !DESIGN_PARTS.some(([name]) => name === before)) {
    fail(`plan: unknown design part: ${before}`);
  }
  const names = all
    ? DESIGN_PARTS
    : DESIGN_PARTS.slice(0, DESIGN_PARTS.findIndex(([name]) => name === before));
  return names.map(([name, label]) => {
    const path = join(runDir(), "design", `${name}.md`);
    return exists(path) ? `## ${label}\n\n${readText(path).trim()}` : null;
  }).filter(Boolean);
}

switch (command) {
  // ---------------------------------------------------------------- 输入
  case "request": {
    if (!args.request) fail("plan: --request is required");
    const merged = mergeRequest(resolve(ORCH_ROOT, args.request));
    const run = args.run?.trim() || merged.run;
    merged.run = run;
    const dir = join(ORCH_ROOT, "runs", run);
    ensureDir(join(dir, "foundation"));
    ensureDir(join(dir, "chapters"));
    const file = join(dir, "run.json");
    if (!exists(file)) {
      writeJson(file, { ...merged, createdAt: new Date().toISOString() });
      writeText(
        join(dir, "input", "requirements.md"),
        `# 用户要求（${merged.platform} · ${merged.channel} · ${merged.length === "short" ? "短篇" : "长篇"}）\n\n`
        + `${merged.requirements?.trim() || "（用户未提供额外要求）"}\n`,
      );
      if (merged.seedText?.trim()) {
        writeText(join(dir, "input", "seed.md"), `# 用户提供的种子\n\n${merged.seedText.trim()}\n`);
      }
      // 调研结果来自用户（dags/research.yaml 或外部工具），编排层只消费。
      if (merged.researchFile) {
        const source = resolve(ORCH_ROOT, merged.researchFile);
        if (!exists(source)) fail(`plan: researchFile not found: ${source}`);
        writeText(join(dir, "input", "research.md"), readText(source).trim() + "\n");
      } else if (merged.research?.trim()) {
        writeText(join(dir, "input", "research.md"), `# 调研结果（用户内联提供）\n\n${merged.research.trim()}\n`);
      }
    }
    console.log(run);
    break;
  }

  case "get": {
    const data = runConfig();
    const value = data[args.field];
    if (value === undefined) fail(`plan: run.json has no field: ${args.field}`);
    printValue(value);
    break;
  }


  case "parts": {
    if (!args.out) fail("plan: --out is required");
    const blocks = designParts({ before: args.before ?? "", all: Boolean(args.all) });
    writeText(resolve(ORCH_ROOT, args.out), blocks.length ? blocks.join("\n\n") + "\n" : "");
    console.log(args.out);
    break;
  }

  case "profile-id": {
    if (!args.profile) fail("plan: --profile is required");
    console.log(loadProfile(args.profile).id);
    break;
  }

  case "work-source":
    console.log(join(PROJECT_ROOT, "works", workId(), "source"));
    break;

  case "latest-volume": {
    const volumes = listDir(join(runDir(), "design"))
      .filter((name) => /^volume-\d+\.md$/.test(name))
      .sort((a, b) => Number(a.match(/\d+/)[0]) - Number(b.match(/\d+/)[0]));
    const last = volumes.at(-1);
    console.log(last ? `runs/${args.run}/design/${last}` : "");
    break;
  }

  // ---------------------------------------------------------------- 进度推导
  case "next-chapter":
    console.log(nextChapter());
    break;

  case "pad":
    console.log(pad(Number(args.chapter)));
    break;

  case "next-volume":
    console.log(Math.ceil(nextChapter() / runConfig().chaptersPerVolume));
    break;

  case "volume-of-chapter": {
    const chapter = Number(args.chapter);
    if (!chapter) fail("plan: --chapter is required");
    console.log(Math.ceil(chapter / runConfig().chaptersPerVolume));
    break;
  }

  case "more-volumes": {
    const config = runConfig();
    const stop = nextChapter() > config.volumeCount * config.chaptersPerVolume;
    console.log(stop ? "all volumes done" : "need more volumes");
    process.exit(stop ? 1 : 0);
    break;
  }

  case "more-chapters": {
    const config = runConfig();
    const volume = Number(args.volume);
    if (!volume) fail("plan: --volume is required");
    const bound = args.bound ?? "volume";
    const pastVolume = volume > config.volumeCount
      || nextChapter() > volume * config.chaptersPerVolume;
    let stop = pastVolume;
    let reason = `volume ${volume}: done`;
    if (!stop && bound === "batch") {
      const batch = ensureBatch();
      stop = nextChapter() > batch.target;
      reason = stop
        ? `batch: done (${batch.start}-${batch.target})`
        : `volume ${volume}: need more chapters (next ${nextChapter()} <= ${batch.target})`;
    } else if (!stop) {
      reason = `volume ${volume}: need more chapters`;
    }
    console.log(reason);
    process.exit(stop ? 1 : 0);
    break;
  }

  case "volume-summary-ready": {
    const config = runConfig();
    const volume = Number(args.volume);
    if (!volume) fail("plan: --volume is required");
    const done = nextChapter() > volume * config.chaptersPerVolume
      || nextChapter() > config.targetChapters;
    console.log(done ? `volume ${volume}: summary ready` : `volume ${volume}: summary deferred`);
    process.exit(done ? 0 : 1);
    break;
  }

  case "volume-allowed": {
    const config = runConfig();
    const volume = Number(args.volume);
    if (!volume) fail("plan: --volume is required");
    const allowed = volume <= config.volumeCount;
    console.log(allowed ? `volume ${volume}: allowed` : `volume ${volume}: beyond volumeCount`);
    process.exit(allowed ? 0 : 1);
    break;
  }

  // ---------------------------------------------------------------- 连载批次
  case "batch-target": {
    const batch = ensureBatch();
    console.log(batch.target);
    break;
  }

  case "batch-more": {
    const state = batchMore();
    console.log(`batch ${state.batch.date}: ${state.reason}`);
    process.exit(state.more ? 0 : 1);
    break;
  }

  case "daily-bundle": {
    const file = batchFile();
    if (!exists(file)) {
      console.log("");
      break;
    }
    const state = batchMore();
    if (state.more) {
      console.log("");
      break;
    }
    const batch = state.batch;
    const dir = join(runDir(), "publish", `daily-${batch.date}`);
    ensureDir(dir);
    const rows = [];
    for (let number = batch.start; number <= batch.target; number += 1) {
      const meta = chapterMeta(number);
      if (!meta) continue;
      const result = meta;
      const chapterFile = listDir(join(PROJECT_ROOT, "works", workId(), "source", "chapters"))
        .filter((name) => name.startsWith(`${pad(number)}_`) && name.endsWith(".md"))
        .sort()
        .at(0);
      rows.push({
        number,
        title: result.title ?? "",
        wordCount: result.wordCount ?? 0,
        issues: (result.observations ?? []).filter((item) => item.assessment === "issue").length,
        text: chapterFile
          ? readText(join(PROJECT_ROOT, "works", workId(), "source", "chapters", chapterFile)).trim()
          : "",
      });
    }
    writeText(join(dir, "chapters.md"), rows.map((row) => `<!-- 第${row.number}章 ${row.title} -->\n${row.text}`).join("\n\n"));
    writeJson(join(dir, "manifest.json"), rows.map(({ text, ...rest }) => rest));
    writeText(
      join(dir, "manifest.md"),
      [
        `# 本批清单 · ${batch.date}（第 ${batch.start}–${batch.target} 章）`,
        "",
        ...rows.map((row) => `- 第${row.number}章 ${row.title}（${row.wordCount}字，issue ${row.issues}）`),
        "",
        `本批总字数：${rows.reduce((sum, row) => sum + Number(row.wordCount || 0), 0)}`,
      ].join("\n") + "\n",
    );
    console.log(shortPath(dir));
    break;
  }

  // ---------------------------------------------------------------- 书级
  case "title": {
    const config = runConfig();
    const seedPath = join(runDir(), "design", "seed.md");
    const text = readText(seedPath, "");
    const matched = text.match(/书名[:：]\s*《?([^\n》]+)》?/) || text.match(/《([^》]+)》/);
    const title = config.title || matched?.[1]?.trim() || config.profileTitle;
    if (!title) fail("plan: no title found; set request.title or check design/seed.md");
    console.log(title);
    break;
  }

  case "brief": {
    if (!args.out) fail("plan: --out is required");
    const parts = [
      ["用户要求", join(runDir(), "input", "requirements.md")],
      ["定稿种子", join(runDir(), "design", "seed.md")],
      ["故事核", join(runDir(), "design/story-core.md")],
      ["全书设计", join(runDir(), "design", "book-design.md")],
    ]
      .filter(([, path]) => exists(path))
      .map(([label, path]) => `## ${label}\n\n${readText(path).trim()}`);
    if (!parts.length) fail("plan: nothing to assemble into a brief");
    writeText(resolve(ORCH_ROOT, args.out), parts.join("\n\n") + "\n");
    console.log(args.out);
    break;
  }

  case "verdict": {
    // --file 是相对 runs/<run>/ 的路径，例如 design/book-design-gate.md
    if (!args.file) fail("plan: --file is required (相对 runs/<run>/)");
    const file = join(runDir(), args.file);
    if (!exists(file)) fail(`plan: gate file not found: ${file}`);
    const text = readText(file, "");
    const pass = /^VERDICT:\s*PASS/im.test(text);
    console.log(pass ? "pass" : "fail");
    break;
  }

  case "check-parts": {
    const missing = DESIGN_PARTS
      .map(([name]) => name)
      .filter((name) => !readText(join(runDir(), "design", `${name}.md`), "").trim());
    if (missing.length) fail(`plan: 设计维度产物缺失或为空: ${missing.join(", ")}`);
    console.log(`check-parts: ${DESIGN_PARTS.length} 个维度齐备`);
    break;
  }

  case "work-id":
    console.log(workId());
    break;

  case "prev-tail": {
    const chapter = Number(args.chapter);
    if (!chapter) fail("plan: --chapter is required");
    if (!args.out) fail("plan: --out is required");
    writeText(resolve(ORCH_ROOT, args.out), `上一章（第 ${chapter - 1} 章）结尾摘录：\n${lastChapterTail(chapter)}\n`);
    console.log(args.out);
    break;
  }

  case "brief-mode": {
    const config = runConfig();
    const chapter = Number(args.chapter);
    if (!chapter) fail("plan: --chapter is required");
    const volume = Math.ceil(chapter / config.chaptersPerVolume);
    const offset = (volume - 1) * config.chaptersPerVolume;
    const mode = config.chapterBrief ?? "auto";
    const on = mode === "always"
      || (mode === "auto" && chapter - offset <= (config.briefFirstChapters ?? 3));
    console.log(on ? "on" : "off");
    break;
  }

  case "chapter-list": {
    if (!args.out) fail("plan: --out is required");
    const numbers = allChapterNumbers();
    const rows = numbers.map((number) => {
      const meta = chapterMeta(number) ?? {};
      const issues = (meta.observations ?? []).filter((item) => item?.assessment === "issue").length;
      return `- 第${number}章 ${meta.title ?? ""}（${meta.wordCount ?? "?"}字${issues ? `，issue ${issues}` : ""}）`;
    });
    writeText(resolve(ORCH_ROOT, args.out), rows.join("\n") + "\n");
    console.log(args.out);
    break;
  }




  // ---------------------------------------------------------------- 批量
  case "expand-requests": {
    const paths = String(args.requests ?? "").split(",").map((item) => item.trim()).filter(Boolean);
    if (!paths.length) fail("plan: --requests is required (comma separated)");
    const campaign = args.campaign?.trim();
    const items = paths.map((path) => {
      const merged = mergeRequest(resolve(ORCH_ROOT, path));
      return {
        request: shortPath(resolve(ORCH_ROOT, path)),
        run: campaign ? `${campaign}-${merged.run}` : merged.run,
      };
    });
    console.log(JSON.stringify(items));
    break;
  }

  default:
    fail(
      [
        "plan: unknown command",
        "  request --request PATH            合并 profile+request，生成 runs/<id>/run.json",
        "  get --run R --field KEY",
        "  parts --run R --before NAME|--all --out PATH   全书设计维度拼装",
        "  verdict --run R --file design/xxx-gate.md | check-parts --run R",
        "  profile-id --profile P | work-source --run R | latest-volume --run R",
        "  next-chapter | pad --chapter N | next-volume | volume-of-chapter --chapter N",
        "  more-volumes --run R | more-chapters --run R --volume V | volume-allowed --run R --volume V",
        "  batch-target --run R [--count N] | batch-more --run R | daily-bundle --run R --out PATH",
        "  title --run R | brief --run R --out PATH | verdict --run R [--file NAME]",
        "  work-id --run R | prev-tail --run R --chapter N --out PATH | brief-mode --run R --chapter N",
        "  chapter-list --run R --out PATH",
        "  expand-requests --requests A,B [--campaign C]",
      ].join("\n"),
    );
}
