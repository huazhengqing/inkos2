import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";

import {
  ORCH_ROOT,
  PROJECT_ROOT,
  ensureDir,
  exists,
  fail,
  flags,
  loadDotEnv,
  pad,
  readJson,
  readText,
  shortPath,
  writeJson,
  writeText,
} from "./common.mjs";

loadDotEnv(join(ORCH_ROOT, ".env"));
loadDotEnv(join(PROJECT_ROOT, ".env"));

const args = flags(process.argv.slice(2));
const command = args._[0];

function runDir() {
  if (!args.run) fail("inkos: --run is required");
  return join(ORCH_ROOT, "runs", args.run);
}

function workFile() {
  return join(runDir(), "work.json");
}

function work() {
  if (!exists(workFile())) fail(`inkos: no ${workFile()}; run 'create' first`);
  const data = readJson(workFile());
  if (!data.workId) fail(`inkos: ${workFile()} has no workId`);
  return data;
}


function runMeta() {
  return readJson(join(runDir(), "run.json"));
}


function chapterMeta(number) {
  const workId = work().workId;
  const indexPath = join(PROJECT_ROOT, "works", workId, "source", "chapters", "index.json");
  if (exists(indexPath)) {
    const index = readJson(indexPath);
    if (Array.isArray(index)) {
      const entry = index.find((item) => item?.number === number);
      if (entry) return entry;
    }
  }
  const resultPath = join(runDir(), "chapters", `ch-${pad(number)}.result.json`);
  return exists(resultPath) ? readJson(resultPath) : null;
}

function deriveBookId(title) {
  return title
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fff]/gu, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 30);
}

function cliInvocation() {
  const configured = process.env.INKOS_BIN?.trim();
  if (configured) return { bin: configured, prefix: [] };
  return { bin: process.execPath, prefix: [join(PROJECT_ROOT, "packages", "cli", "dist", "index.js")] };
}

export function runCli(cliArgs) {
  const { bin, prefix } = cliInvocation();
  const result = spawnSync(bin, [...prefix, ...cliArgs], {
    cwd: PROJECT_ROOT,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    env: process.env,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    fail(
      [`inkos: command failed: ${cliArgs.join(" ")}`, result.stdout?.trim(), result.stderr?.trim()]
        .filter(Boolean)
        .join("\n"),
    );
  }
  return { stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
}

function parseJson(text, label) {
  const trimmed = text.trim();
  if (!trimmed) fail(`inkos: ${label} returned empty output`);
  try {
    return JSON.parse(trimmed);
  } catch {
    const starts = [trimmed.indexOf("{"), trimmed.indexOf("[")].filter((index) => index >= 0);
    if (starts.length) {
      const candidate = trimmed.slice(Math.min(...starts));
      try {
        return JSON.parse(candidate);
      } catch {
        // fall through
      }
    }
    fail(`inkos: ${label} did not return JSON:\n${trimmed.slice(0, 2000)}`);
  }
}



switch (command) {
  case "radar": {
    const out = args.out
      ? resolve(ORCH_ROOT, args.out)
      : join(runDir(), "market", "radar.json");
    if (args["skip-existing"] && exists(out)) {
      console.log(`inkos: radar already at ${out}`);
      break;
    }
    const result = runCli(["radar", "scan", "--json"]);
    writeJson(out, parseJson(result.stdout, "radar scan"));
    console.log(`inkos: radar -> ${out}`);
    break;
  }

  case "create": {
    if (exists(workFile())) {
      console.log(`inkos: work already created: ${work().workId}`);
      break;
    }
    const config = runMeta();
    const title = args.title?.trim() || config.title;
    if (!title) fail("inkos: no title; run the 'title' step or set request.title");
    const brief = join(runDir(), "foundation", "brief.md");
    if (!exists(brief)) fail(`inkos: missing ${brief}; run the foundation 'brief' step first`);

    // InkOS derives the Work id from the title. If that Work already exists,
    // adopt it instead of failing with "already exists".
    const derivedId = deriveBookId(title);
    const existing = join(PROJECT_ROOT, "works", derivedId, "source");
    if (exists(existing)) {
      writeJson(workFile(), { run: args.run, workId: derivedId, title, adopted: true });
      console.log(`inkos: adopted existing work ${derivedId}`);
      break;
    }

    const result = runCli([
      "book", "create",
      "--title", title,
      "--genre", config.genre,
      "--platform", config.platform,
      "--target-chapters", String(config.targetChapters),
      "--chapter-words", String(config.chapterWordCount),
      "--lang", config.language ?? "zh",
      "--brief", brief,
      "--json",
    ]);
    const created = parseJson(result.stdout, "book create");
    if (!created.bookId) fail(`inkos: book create returned no bookId: ${JSON.stringify(created)}`);
    writeJson(workFile(), {
      run: args.run,
      workId: created.bookId,
      title,
      profile: config.profileId,
    });
    console.log(`inkos: work ${created.bookId}`);
    break;
  }



  case "write": {
    const data = work();
    const chapter = Number(args.chapter);
    if (!chapter) fail("inkos: --chapter is required");
    const resultPath = join(runDir(), "chapters", `ch-${pad(chapter)}.result.json`);
    if (exists(resultPath)) {
      console.log(`inkos: chapter ${chapter} already written`);
      break;
    }
    const briefPath = join(runDir(), "chapters", `ch-${pad(chapter)}.brief.md`);
    const cliArgs = ["write", "next", data.workId, "--count", "1", "--json", "-q"];
    if (exists(briefPath)) cliArgs.push("--context-file", briefPath);
    const result = runCli(cliArgs);
    const chapters = parseJson(result.stdout, "write next");
    const last = chapters.at(-1);
    if (!last) fail(`inkos: write next returned no chapter for ${chapter}`);
    const actual = Number(last.chapterNumber ?? chapter);
    if (actual !== chapter) {
      console.error(`inkos: warning: InkOS wrote chapter ${actual}, orchestrator asked for ${chapter}`);
    }
    writeJson(join(runDir(), "chapters", `ch-${pad(actual)}.result.json`), last);
    const issues = (last.observations ?? []).filter((item) => item.assessment === "issue");
    console.log(`inkos: chapter ${chapter} ${last.wordCount ?? "?"} 字, ${issues.length} issue`);
    break;
  }

  case "revise": {
    const data = work();
    const chapter = Number(args.chapter);
    if (!chapter) fail("inkos: --chapter is required");
    const result = chapterMeta(chapter);
    if (!result) fail(`inkos: chapter ${chapter} has no record yet (kernel index and result.json both empty)`);
    const issues = (result.observations ?? []).filter((item) => item?.assessment === "issue");
    if (!issues.length || args.enable !== "1") {
      console.log(`inkos: revise skipped (${issues.length} issue, enable=${args.enable ?? "0"})`);
      break;
    }
    const briefPath = join(runDir(), "chapters", `ch-${pad(chapter)}.brief.md`);
    const instruction = [
      "按以下审稿问题修订本章；保留已成立的事件与角色决定。",
      "",
      ...issues.slice(0, 8).map((item) => `- ${item.code ?? "issue"}: ${item.summary ?? ""}`),
      "",
      "本章 chapter brief：",
      readText(briefPath, "（无）"),
    ].join("\n");
    const out = runCli([
      "revise", data.workId, String(chapter),
      "--mode", "spot-fix",
      "--brief", instruction.trim(),
      "--json",
    ]);
    writeJson(join(runDir(), "chapters", `ch-${pad(chapter)}.revision.json`), parseJson(out.stdout, "revise"));
    console.log(`inkos: chapter ${chapter} revised`);
    break;
  }

  case "export": {
    const data = work();
    const epub = join(runDir(), "publish", `${data.workId}.epub`);
    const out = runCli(["export", data.workId, "--format", "epub", "--output", epub, "--json"]);
    writeJson(join(runDir(), "publish", "export.json"), parseJson(out.stdout, "export"));
    console.log(`inkos: epub -> ${epub}`);
    break;
  }



  case "short": {
    const dir = join(runDir(), "short");
    const resultPath = join(dir, "result.json");
    if (exists(resultPath)) {
      console.log(`inkos: short fiction already written: ${resultPath}`);
      break;
    }
    const config = runMeta();
    const direction = args.direction?.trim()
      || readText(join(runDir(), "foundation", "seed.md"), "").trim()
      || readText(join(runDir(), "design", "seed.md"), "").trim();
    if (!direction) fail("inkos: short needs --direction or design/seed.md");
    const out = runCli([
      "short-fiction", "run",
      "--direction", direction,
      "--story-id", args.story ?? args.run,
      "--lang", config.language ?? "zh",
      "--chapters", String(config.targetChapters),
      "--chars", String(config.chapterWordCount),
      "--no-cover",
      "--json",
    ]);
    const created = parseJson(out.stdout, "short-fiction run");
    writeJson(resultPath, created);
    if (!exists(workFile())) {
      writeJson(workFile(), {
        run: args.run,
        workId: created.storyId ?? args.story ?? args.run,
        title: config.title || config.profileTitle,
        profile: config.profileId,
        short: true,
      });
    }
    console.log(`inkos: short fiction -> ${resultPath}`);
    break;
  }

  case "translate": {
    const dir = join(runDir(), "translate");
    ensureDir(dir);
    const data = work();
    const projectFile = join(dir, "project.json");
    let projectId;
    if (exists(projectFile)) {
      projectId = readJson(projectFile).projectId;
      console.log(`inkos: reusing translation ${projectId}`);
    } else {
      const from = resolve(ORCH_ROOT, args.from ?? join(runDir(), "publish", `${data.workId || "book"}.epub`));
      const target = args.target ?? "en";
      const out = runCli([
        "translate", "init",
        "--from", from,
        "--source", args.source ?? "zh",
        "--target", target,
        "--title", args.title ?? `${data.title ?? args.run} (${target})`,
        "--json",
      ]);
      const created = parseJson(out.stdout, "translate init");
      projectId = created?.manifest?.id;
      if (!projectId) fail(`inkos: translate init returned no manifest id: ${JSON.stringify(created)}`);
      writeJson(projectFile, { projectId, from, target, manifestPath: created.manifestPath });
    }
    const run = runCli(["translate", "run", projectId, "--json"]);
    writeJson(join(dir, "run.json"), parseJson(run.stdout, "translate run"));
    const exported = join(dir, `${projectId}.epub`);
    const exp = runCli(["translate", "export", projectId, "--format", "epub", "--output", exported, "--json"]);
    writeJson(join(dir, "export.json"), parseJson(exp.stdout, "translate export"));
    console.log(`inkos: translation -> ${exported}`);
    break;
  }

  default:
    fail(
      [
        "inkos: unknown command",
        "  radar   [--run R | --out PATH]   （调研用，链路不调用）",
        "  create  --run R --title TITLE     （读 runs/<run>/foundation/brief.md 与 run.json）",
        "  write   --run R --chapter N",
        "  revise  --run R --chapter N --enable 0|1",
        "  export  --run R",
        "  short   --run R [--direction TEXT]  （读 run.json 与 design/seed.md）",
        "  translate --run R [--from EPUB] [--source zh] [--target en]",
      ].join("\n"),
    );
}
