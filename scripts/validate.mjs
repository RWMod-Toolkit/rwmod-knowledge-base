import { opendir, readFile } from "node:fs/promises";
import { basename, extname, relative, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const dataRoot = resolve(root, "rustedwarfare-rwmod");
const expectedFiles = [
  "DataBaseManifest.json",
  "tables/chain_inspection.json",
  "tables/code.json",
  "tables/game_version.json",
  "tables/section.json",
  "tables/value_type.json",
];
const expectedTables = {
  code: "/tables/code.json",
  chain_inspection: "/tables/chain_inspection.json",
  section: "/tables/section.json",
  value_type: "/tables/value_type.json",
  game_version: "/tables/game_version.json",
};
const textExtensions = new Set([".json", ".md", ".mjs", ".txt", ".yml", ".yaml"]);
const textNames = new Set([".editorconfig", ".gitattributes", ".gitignore", "AGENTS.md", "LICENSE", "NOTICE"]);

function portablePath(path) {
  return path.replaceAll("\\", "/");
}

async function listFiles(directory, ignored = new Set()) {
  const files = [];
  const handle = await opendir(directory);
  const entries = [];
  for await (const entry of handle) entries.push(entry);
  entries.sort((left, right) => left.name.localeCompare(right.name, "en"));
  for (const entry of entries) {
    if (ignored.has(entry.name)) continue;
    const path = resolve(directory, entry.name);
    if (entry.isSymbolicLink()) throw new Error(`不允许符号链接：${portablePath(relative(root, path))}`);
    if (entry.isDirectory()) files.push(...await listFiles(path, ignored));
    else if (entry.isFile()) files.push(path);
  }
  return files;
}

async function readUtf8(path) {
  const content = await readFile(path);
  let text;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(content);
  } catch (error) {
    throw new Error(`${portablePath(relative(root, path))} 不是有效 UTF-8`, { cause: error });
  }
  if (text.includes("\r")) throw new Error(`${portablePath(relative(root, path))} 必须使用 LF`);
  if (text.length > 0 && !text.endsWith("\n")) {
    throw new Error(`${portablePath(relative(root, path))} 必须以 LF 结尾`);
  }
  return text;
}

function object(value, label) {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`${label} 必须是对象`);
  }
  return value;
}

async function readJson(path, label) {
  try {
    return JSON.parse(await readUtf8(path));
  } catch (error) {
    throw new Error(`${label} JSON 无效`, { cause: error });
  }
}

function addUnique(values, value, label) {
  if (typeof value !== "string" || value.length === 0) throw new Error(`${label} 不能为空`);
  if (values.has(value)) throw new Error(`${label} 重复：${value}`);
  values.add(value);
}

const actualFiles = (await listFiles(dataRoot)).map((path) => portablePath(relative(dataRoot, path)));
if (JSON.stringify(actualFiles) !== JSON.stringify(expectedFiles)) {
  throw new Error("rustedwarfare-rwmod 只能包含清单和五张活动表");
}

const manifest = object(await readJson(resolve(dataRoot, "DataBaseManifest.json"), "数据清单"), "数据清单");
if (JSON.stringify(manifest.tables) !== JSON.stringify(expectedTables)) {
  throw new Error("数据清单的五张表路径无效");
}
for (const field of ["id", "name", "author", "describe", "versionName"]) {
  if (typeof manifest[field] !== "string" || manifest[field].length === 0) throw new Error(`数据清单缺少 ${field}`);
}

async function readTable(name) {
  const table = object(await readJson(resolve(dataRoot, "tables", `${name}.json`), `${name} 表`), `${name} 表`);
  if (typeof table.name !== "string" || !Array.isArray(table.data)) throw new Error(`${name} 表结构无效`);
  return table.data.map((item) => object(item, `${name} 记录`));
}

const [codes, chains, sections, valueTypes, versions] = await Promise.all([
  readTable("code"),
  readTable("chain_inspection"),
  readTable("section"),
  readTable("value_type"),
  readTable("game_version"),
]);
const counts = { code: codes.length, section: sections.length, valueType: valueTypes.length, version: versions.length, chain: chains.length };
const expectedCounts = { code: 1105, section: 29, valueType: 27, version: 1, chain: 0 };
if (JSON.stringify(counts) !== JSON.stringify(expectedCounts)) throw new Error(`数据数量不一致：${JSON.stringify(counts)}`);

const sectionCodes = new Set();
for (const section of sections) addUnique(sectionCodes, section.code, "分区主键");

const valueTypeCodes = new Set();
for (const valueType of valueTypes) addUnique(valueTypeCodes, valueType.type, "值类型主键");

const versionNumbers = new Set();
for (const version of versions) {
  if (!Number.isInteger(version.versionNumber)) throw new Error("游戏版本号必须是整数");
  const key = String(version.versionNumber);
  addUnique(versionNumbers, key, "游戏版本号");
}

const codeKeys = new Set();
for (const code of codes) {
  addUnique(codeKeys, code.code, "代码主键");
  if (!valueTypeCodes.has(code.type)) throw new Error(`代码引用未知值类型：${code.code} -> ${code.type}`);
  if (!versionNumbers.has(String(code.addVersion))) throw new Error(`代码引用未知新增版本：${code.code}`);
  if (code.removeVersion !== -1 && !versionNumbers.has(String(code.removeVersion))) {
    throw new Error(`代码引用未知移除版本：${code.code}`);
  }
  if (typeof code.section !== "string" || code.section.length === 0) throw new Error(`代码缺少分区：${code.code}`);
  for (const section of code.section.split(",")) {
    if (!sectionCodes.has(section)) throw new Error(`代码引用未知分区：${code.code} -> ${section}`);
  }
}

const rnd = codes.find((code) => code.code === "rnd");
if (rnd?.type !== "float" || !["向零截断", "上界不包含", "randomIndex", "unitFlags4", "globalSeed", "跨对局仅 tick 相同不能保证值相同"]
  .every((part) => rnd.description.includes(part))) {
  throw new Error("rnd 必须记录原版数值类型、量化边界和确定性输入");
}
const isBuilding = codes.find((code) => code.code === "isBuilding");
if (codes.some((code) => code.code.toLowerCase() === "self.isbuilding")
    || !isBuilding?.description.includes("不是 LogicBoolean")) {
  throw new Error("isBuilding 只能登记为 [core] 属性，不能登记 self.isBuilding 别名");
}
const updateUnitMemory = codes.find((code) => code.code === "updateUnitMemory");
if (!updateUnitMemory?.description.includes("只支持 = 赋值")
    || updateUnitMemory.demo.includes("+=")) {
  throw new Error("updateUnitMemory 必须记录原版仅支持 = 赋值");
}

const repositoryFiles = await listFiles(root, new Set([".git", ".codegraph", "extensions", "node_modules"]));
let checkedTextFiles = 0;
for (const path of repositoryFiles) {
  if (!textExtensions.has(extname(path).toLocaleLowerCase("en")) && !textNames.has(basename(path))) continue;
  await readUtf8(path);
  checkedTextFiles += 1;
}

process.stdout.write(
  `超级整合代码表校验通过：${codes.length} 个代码项、${sections.length} 个分区、` +
  `${valueTypes.length} 个值类型、${versions.length} 个游戏版本、${checkedTextFiles} 个 UTF-8/LF 文本文件。\n`,
);
