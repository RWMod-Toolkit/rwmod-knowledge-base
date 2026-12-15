import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { copyFile, mkdir, mkdtemp, opendir, readFile, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const metadata = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
const releaseRoot = join(root, "release");
const tempRoot = await mkdtemp(join(tmpdir(), "rwmod-knowledge-release-"));
const patternDefault = join(root, "extensions", "rwmod-pattern-library");
const privatePattern = process.env.RWMOD_PATTERN_LIBRARY_PRIVATE_DIR;
const patternSource = privatePattern ? resolve(privatePattern) : patternDefault;
const privateKeyFile = process.env.RWMOD_PATTERN_LIBRARY_PRIVATE_KEY_FILE;

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: options.cwd ?? root,
    env: { ...process.env, ...options.env },
    encoding: options.encoding ?? "utf8",
    maxBuffer: 64 * 1024 * 1024,
    windowsHide: true,
  });
  if (result.error !== undefined) throw result.error;
  if (result.status !== 0) throw new Error(`${command} ${args.join(" ")} 失败：${result.stderr || result.stdout}`);
  return result.stdout;
}

function createZip(artifact, parent, entry) {
  if (process.platform === "win32") run("tar", ["-a", "-cf", artifact, "-C", parent, entry]);
  else run("zip", ["-q", "-r", artifact, entry], { cwd: parent });
}

async function filesUnder(directory) {
  if (!existsSync(directory)) return [];
  const result = [];
  const handle = await opendir(directory);
  for await (const entry of handle) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) result.push(...await filesUnder(path));
    else if (entry.isFile()) result.push(path);
  }
  return result;
}

function allowedPattern(path) {
  const relativePath = relative(patternSource, path).replaceAll("\\", "/");
  if (relativePath.split("/").some((part) => [".rwmod", ".codegraph", ".git", "node_modules", "release"].includes(part))) {
    return false;
  }
  return ["LICENSE", "README.md", "catalog.json", "codegraph.json"].includes(relativePath)
    || relativePath.startsWith("recipes/");
}

async function copyTree(source, destination, filter = () => true) {
  for (const path of (await filesUnder(source)).filter(filter)) {
    const relativePath = relative(source, path);
    const target = join(destination, relativePath);
    await mkdir(dirname(target), { recursive: true });
    await copyFile(path, target);
  }
}

async function copyData(destination) {
  for (const path of ["README.md", "LICENSE", "NOTICE", ".gitignore", "package.json"]) {
    if (existsSync(join(root, path))) await copyFile(join(root, path), join(destination, path));
  }
  await copyTree(join(root, "LICENSES"), join(destination, "LICENSES"));
  await copyTree(join(root, "rustedwarfare-rwmod"), join(destination, "rustedwarfare-rwmod"));
}

function packageDescription(kind, privateKeyFingerprint) {
  if (kind === "lite") return `# rwmod-knowledge-base ${metadata.version} lite\n\n此包只包含最终 RWMod 规范数据，不包含 rwmod-pattern-library。将压缩包内的 knowledge/ 目录解压到 rwmod-toolkit 根目录即可。\n`;
  if (kind === "full") return `# rwmod-knowledge-base ${metadata.version} full\n\n此包包含最终 RWMod 规范数据与 rwmod-pattern-library，直接解压到 rwmod-toolkit 根目录即可。\n\n模式库来源：${privatePattern ? "构建期私有目录注入" : "公开模式库子模块"}。私钥不会写入发布包；${privateKeyFingerprint ? `构建密钥指纹为 ${privateKeyFingerprint}。` : "未提供构建签名私钥。"}\n`;
  return `# rwmod-knowledge-base ${metadata.version} 源码包\n\n此包包含知识库源码、校验脚本和最终 JSON 数据。lite/full 是面向 rwmod-toolkit 的可直接安装包。\n`;
}

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

async function rejectMachinePaths(directory) {
  const candidates = [root, dirname(root), homedir(), process.env.USERPROFILE]
    .filter((value) => typeof value === "string" && value.length > 3);
  for (const path of await filesUnder(directory)) {
    const text = (await readFile(path)).toString("latin1").toLocaleLowerCase("en");
    for (const candidate of candidates) {
      if (text.includes(candidate.toLocaleLowerCase("en"))
        || text.includes(candidate.replaceAll("\\", "/").toLocaleLowerCase("en"))) {
        throw new Error(`发布包包含本机路径：${relative(directory, path)}`);
      }
    }
  }
}

async function makeInstallArtifact(kind, privateKeyFingerprint) {
  const stage = join(tempRoot, kind, "knowledge");
  await mkdir(stage, { recursive: true });
  await copyData(stage);
  if (kind === "full") {
    if (!existsSync(join(patternSource, "catalog.json"))) throw new Error(`缺少模式库：${patternSource}`);
    await copyTree(patternSource, join(stage, "extensions", "rwmod-pattern-library"), allowedPattern);
  }
  await writeFile(join(stage, "PACKAGE-README.md"), packageDescription(kind, privateKeyFingerprint), "utf8");
  await rejectMachinePaths(join(tempRoot, kind));
  const artifact = join(releaseRoot, `rwmod-knowledge-base-${metadata.version}-${kind}.zip`);
  await rm(artifact, { force: true });
  createZip(artifact, join(tempRoot, kind), "knowledge");
  return artifact;
}

async function makeSourceArtifact() {
  const stage = join(tempRoot, "source", "rwmod-knowledge-base");
  await mkdir(stage, { recursive: true });
  const files = run("git", ["-c", "core.quotepath=false", "ls-files", "-z"], { encoding: "buffer" })
    .toString("utf8").split("\0").filter(Boolean)
    .filter((path) => !path.startsWith("extensions/") && !path.startsWith("local/") && !path.endsWith(".db"));
  for (const path of files) {
    const target = join(stage, path);
    await mkdir(dirname(target), { recursive: true });
    await copyFile(join(root, path), target);
  }
  await writeFile(join(stage, "PACKAGE-README.md"), packageDescription("source"), "utf8");
  const artifact = join(releaseRoot, `rwmod-knowledge-base-${metadata.version}-source.zip`);
  await rm(artifact, { force: true });
  createZip(artifact, join(tempRoot, "source"), "rwmod-knowledge-base");
  return artifact;
}

try {
  await mkdir(releaseRoot, { recursive: true });
  if (privateKeyFile && !existsSync(privateKeyFile)) throw new Error(`私钥文件不存在：${privateKeyFile}`);
  const privateKeyFingerprint = privateKeyFile ? sha256(await readFile(privateKeyFile)).slice(0, 16) : null;
  const paths = [await makeSourceArtifact(), await makeInstallArtifact("lite", privateKeyFingerprint), await makeInstallArtifact("full", privateKeyFingerprint)];
  const artifacts = [];
  for (const [path, role] of paths.map((path) => [
    path,
    path.endsWith("-source.zip") ? "source-audit" : path.endsWith("-lite.zip") ? "knowledge-lite" : "knowledge-full",
  ])) {
    const bytes = await readFile(path);
    artifacts.push({ role, artifact: basename(path), mediaType: "application/zip", bytes: bytes.length, sha256: sha256(bytes) });
  }
  const commit = String(run("git", ["rev-parse", "HEAD"])).trim();
  const dirty = String(run("git", ["status", "--porcelain=v1"])).trim().length > 0;
  const manifest = {
    schemaVersion: "1.0.0",
    name: metadata.name,
    version: metadata.version,
    archiveRoot: "knowledge",
    entrypoints: { manifest: "rustedwarfare-rwmod/DataBaseManifest.json" },
    commit,
    dirty,
    capabilities: ["rwmod-knowledge", "stable-spec-id", "offline-data"],
    patternLibrary: { includedIn: ["full"], source: privatePattern ? "private-build-input" : "public-submodule", privateKeyInjected: Boolean(privateKeyFile), privateKeyFingerprint },
    artifacts,
    install: { lite: "解压到 rwmod-toolkit 根目录", full: "解压到 rwmod-toolkit 根目录，覆盖 knowledge/" },
  };
  await writeFile(join(releaseRoot, "release.json"), `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
  await writeFile(join(releaseRoot, "SHA256SUMS.txt"), `${artifacts.map((item) => `${item.sha256}  ${item.artifact}`).join("\n")}\n`, "ascii");
  process.stdout.write(`${JSON.stringify(manifest, null, 2)}\n`);
} finally {
  await rm(tempRoot, { recursive: true, force: true, maxRetries: 3 });
}
