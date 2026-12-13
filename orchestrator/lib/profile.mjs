import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

import { ORCH_ROOT, readJson } from "./common.mjs";

const REQUIRED = ["platform", "channel", "genre"];
const PROFILES_DIR = join(ORCH_ROOT, "profiles");

export function profilePath(idOrPath) {
  if (!idOrPath) throw new Error("profile is required");
  if (idOrPath.includes("/") || idOrPath.endsWith(".json")) return resolve(ORCH_ROOT, idOrPath);
  const candidate = join(PROFILES_DIR, `${idOrPath}.json`);
  if (existsSync(candidate)) return candidate;
  throw new Error(`Profile not found: ${idOrPath} (looked in profiles/)`);
}

export function loadProfile(idOrPath) {
  const absolute = profilePath(idOrPath);
  const data = readJson(absolute);
  const base = dirname(absolute);
  const seeds = (data.seeds ?? (data.seedFile ? [data.seedFile] : []))
    .map((seed) => resolve(base, seed));
  return {
    ...data,
    path: absolute,
    dir: base,
    seeds,
    storyType: data.storyType ?? "long",
    chapterBrief: data.chapterBrief ?? "auto",
    volumeCount: data.volumeCount ?? 1,
    chaptersPerVolume: data.chaptersPerVolume ?? data.targetChapters ?? 50,
    targetChapters: data.targetChapters ?? 100,
    chapterWordCount: data.chapterWordCount ?? 2000,
  };
}

function requireFields(data, source) {
  for (const key of REQUIRED) {
    if (data[key] === undefined || data[key] === "") {
      throw new Error(`${source} is missing required field: ${key}`);
    }
  }
}

function mergeArrays(a = [], b = []) {
  return [...new Set([...a, ...b])];
}

/**
 * request（这本书要什么） > profile（平台/频道默认） > 内置默认。
 * 合并结果是唯一的运行时真相，写进 runs/<id>/run.json。
 */
export function mergeRequest(requestPath) {
  const request = readJson(requestPath);
  if (!request.id) throw new Error(`Request ${requestPath} is missing required field: id`);
  if (!request.profile) throw new Error(`Request ${requestPath} is missing required field: profile`);

  const profile = loadProfile(request.profile);
  requireFields(profile, `Profile ${profile.path}`);

  const length = request.length ?? profile.length ?? "long";
  const mode = length === "short" ? "full" : (request.mode ?? "full");
  const merged = {
    run: request.id,
    requestPath,
    profileId: profile.id,
    profileTitle: profile.title ?? "",
    title: request.title ?? "",
    platform: request.platform ?? profile.platform,
    channel: request.channel ?? profile.channel,
    genre: request.genre ?? profile.genre,
    language: request.language ?? profile.language ?? "zh",
    length,
    mode,
    storyType: length === "short" ? "short" : "long",

    targetChapters: request.targetChapters ?? profile.targetChapters,
    chapterWordCount: request.chapterWordCount ?? profile.chapterWordCount,
    minChapterLength: request.minChapterLength ?? profile.minChapterLength,
    maxChapterLength: request.maxChapterLength ?? profile.maxChapterLength,
    volumeCount: request.volumeCount ?? profile.volumeCount,
    chaptersPerVolume: request.chaptersPerVolume ?? profile.chaptersPerVolume,
    dailyChapters: request.dailyChapters ?? profile.dailyChapters ?? 3,
    targetEpisodes: request.targetEpisodes ?? profile.targetEpisodes,
    episodeDuration: request.episodeDuration ?? profile.episodeDuration,

    chapterBrief: request.chapterBrief ?? profile.chapterBrief ?? "auto",
    briefFirstChapters: request.briefFirstChapters ?? profile.briefFirstChapters ?? 3,

    research: request.research ?? "",
    researchFile: request.researchFile ?? "",
    translate: request.translate ?? false,
    revise: request.revise ?? false,

    requirements: request.requirements ?? "",
    seedText: request.seed ?? "",
    seeds: profile.seeds,

    skills: { ...(profile.skills ?? {}), ...(request.skills ?? {}) },
    skillRefs: { ...(profile.skillRefs ?? {}), ...(request.skillRefs ?? {}) },
    platformPrompt: profile.prompts?.platform
      ? resolve(profile.dir, profile.prompts.platform)
      : null,
    constraints: {
      mustKeep: mergeArrays(profile.constraints?.mustKeep, request.constraints?.mustKeep),
      taboos: mergeArrays(profile.constraints?.taboos, request.constraints?.taboos),
    },
  };

  if (merged.length === "short") {
    if (!merged.skills.short) merged.skills.short = merged.skills.book ?? [];
  }
  requireFields(merged, `Merged run for ${requestPath}`);
  return merged;
}

export function renderPlatform(config) {
  const lines = [
    `平台：${config.platform}`,
    `频道：${config.channel}`,
    `题材：${config.genre}`,
    `语言：${config.language ?? "zh"}`,
    `形态：${config.length === "short" ? "短篇" : "长篇"}`,
  ];
  if (config.length !== "short") {
    lines.push(
      `目标章数：${config.targetChapters}`,
      `单章目标：${config.chapterWordCount} 字（允许 ${config.minChapterLength ?? config.chapterWordCount}–${config.maxChapterLength ?? config.chapterWordCount}）`,
      `卷数：${config.volumeCount}；每卷约 ${config.chaptersPerVolume} 章`,
      `发布模式：${config.mode === "serial" ? `连载，每次运行 ${config.dailyChapters} 章` : "全本，一次写完"}`,
    );
    if (config.targetEpisodes) {
      lines.push(`短剧目标：${config.targetEpisodes} 集，每集 ${config.episodeDuration ?? "2-3 分钟"}`);
    }
  } else {
    lines.push(`目标章数：${config.targetChapters}；单章 ${config.chapterWordCount} 字`);
  }
  return lines.join("\n");
}

export function renderConstraints(config) {
  const mustKeep = config.constraints?.mustKeep ?? [];
  const taboos = config.constraints?.taboos ?? [];
  return [
    "## 必须保留",
    ...(mustKeep.length ? mustKeep.map((item) => `- ${item}`) : ["- （未声明）"]),
    "",
    "## 禁忌",
    ...(taboos.length ? taboos.map((item) => `- ${item}`) : ["- （未声明）"]),
  ].join("\n");
}

export function stageSkills(config, stage) {
  const skills = config.skills?.[stage];
  return Array.isArray(skills) ? skills : [];
}

