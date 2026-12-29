import crypto from "crypto";
import fs from "fs";
import os from "os";
import path from "path";
import { fileURLToPath } from "url";
import { createRequire } from "module";

import dotenv from "dotenv";

import { ProgressConsole } from "./lib/progress";

const require = createRequire(import.meta.url);
const SftpClient = require("ssh2-sftp-client");

// 加载环境变量（锚定仓库根 .env，勿依赖调用 cwd——脚本可能从任意目录运行）
dotenv.config({ path: path.join(path.dirname(fileURLToPath(import.meta.url)), "..", ".env"), quiet: true });

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, "..");
const SOURCE_DIR = path.join(ROOT_DIR, ".output", "server");
const args = process.argv.slice(2);
const isDryRun = args.includes("--dry-run");
// 默认不上传 node_modules 与 runtime-assets；加 --node-modules 才一并上传
const includeNodeModules = args.includes("--node-modules");
// 增量上传：按远端清单的 sha256 跳过未变文件（只看大小会漏掉同尺寸改动）
const isIncremental = args.includes("--incremental");
// 只上传音乐换源映射（不进版本库、不进构建产物），改映射时用，不必重新构建
const isMusicOverridesOnly = args.includes("--music-overrides");
const MANIFEST_NAME = ".upload-manifest.json";
const MUSIC_OVERRIDES_FILE = "music-overrides.json";
const MUSIC_OVERRIDES_LOCAL = path.join(ROOT_DIR, "server", "runtime-assets", MUSIC_OVERRIDES_FILE);

const config = {
  host: process.env.SERVER_HOST,
  port: Number(process.env.SERVER_PORT || 22),
  username: process.env.SERVER_USER || "root",
  password: process.env.SERVER_PASSWORD,
  remoteDir: process.env.SERVER_UPLOAD_DIR,
  concurrency: Number(process.env.SERVER_UPLOAD_CONCURRENCY || 8),
};

function validateConfig() {
  const missing = [];
  if (!config.host) missing.push("SERVER_HOST");
  if (!config.password) missing.push("SERVER_PASSWORD");
  if (!config.remoteDir) missing.push("SERVER_UPLOAD_DIR");

  if (missing.length > 0) {
    console.error("❌ 缺少服务器上传配置，请检查 .env：");
    missing.forEach(key => console.error(`  - ${key}`));
    process.exit(1);
  }

  if (isMusicOverridesOnly) {
    if (!fs.existsSync(MUSIC_OVERRIDES_LOCAL)) {
      console.error(`❌ 映射文件不存在: ${MUSIC_OVERRIDES_LOCAL}`);
      process.exit(1);
    }
    return;
  }

  if (!fs.existsSync(SOURCE_DIR)) {
    console.error(`❌ 源目录不存在: ${SOURCE_DIR}`);
    console.error("请先运行构建命令: bun run build");
    process.exit(1);
  }
}

// 换源映射直接从源码目录传到服务器的 runtime-assets/（与 qqwry.ipdb 同目录），服务端按分钟级缓存读取
async function uploadMusicOverrides(sftp) {
  const remoteDir = toRemotePath(config.remoteDir, "runtime-assets");
  const remotePath = toRemotePath(remoteDir, MUSIC_OVERRIDES_FILE);
  await ensureRemoteDir(sftp, remoteDir);
  await uploadFile(sftp, MUSIC_OVERRIDES_LOCAL, remotePath);
  console.log(`✓ 已上传音乐换源映射: ${remotePath}`);
  console.log("  服务端每分钟重新读取，最迟一分钟后生效，无需重启");
}

function getAllFiles(dir, fileList = []) {
  const files = fs.readdirSync(dir);

  for (const file of files) {
    // 默认跳过 node_modules（任意层级）与 runtime-assets；加 --node-modules 才一并上传
    if (!includeNodeModules && (file === "node_modules" || file === "runtime-assets")) continue;

    const filePath = path.join(dir, file);
    const stat = fs.statSync(filePath);

    if (stat.isDirectory()) {
      getAllFiles(filePath, fileList);
    } else {
      fileList.push(filePath);
    }
  }

  return fileList;
}

// 统计目录内文件数量与体积（用于提示被跳过的 node_modules / runtime-assets）
function countDirFiles(dir) {
  let count = 0;
  const files = fs.readdirSync(dir);
  for (const file of files) {
    const filePath = path.join(dir, file);
    if (fs.statSync(filePath).isDirectory()) count += countDirFiles(filePath);
    else count++;
  }
  return count;
}

function dirSize(dir) {
  let total = 0;
  if (!fs.existsSync(dir)) return 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) total += dirSize(p);
    else total += fs.statSync(p).size;
  }
  return total;
}

function fmtBytes(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

function toRemotePath(...parts) {
  return path.posix.join(...parts.map(part => part.replace(/\\/g, "/")));
}

async function ensureRemoteDir(sftp, dir) {
  await sftp.mkdir(dir, true);
}

async function uploadFile(sftp, localPath, remotePath, maxRetries = 3) {
  let lastError;

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      await sftp.fastPut(localPath, remotePath);
      return;
    } catch (error) {
      lastError = error;
      if (attempt < maxRetries) {
        const delay = Math.min(1000 * Math.pow(2, attempt - 1), 5000);
        await new Promise(resolve => setTimeout(resolve, delay));
      }
    }
  }

  throw lastError;
}

function relativePathOf(file) {
  return path.relative(SOURCE_DIR, file).replace(/\\/g, "/");
}

function hashFile(file) {
  return crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}

function tempManifestFile() {
  return path.join(os.tmpdir(), `imqi1-upload-manifest-${process.pid}.json`);
}

// 远端清单缺失或损坏时返回空表，按全量处理
async function readRemoteManifest(sftp) {
  const tmpFile = tempManifestFile();
  try {
    await sftp.get(toRemotePath(config.remoteDir, MANIFEST_NAME), tmpFile);
    const parsed = JSON.parse(fs.readFileSync(tmpFile, "utf8"));
    return parsed?.version === 1 && parsed.files && typeof parsed.files === "object" ? parsed.files : {};
  } catch {
    return {};
  } finally {
    fs.rmSync(tmpFile, { force: true });
  }
}

async function writeRemoteManifest(sftp, manifest) {
  const tmpFile = tempManifestFile();
  try {
    fs.writeFileSync(tmpFile, JSON.stringify(manifest));
    await sftp.fastPut(tmpFile, toRemotePath(config.remoteDir, MANIFEST_NAME));
  } finally {
    fs.rmSync(tmpFile, { force: true });
  }
}

// 只有内容哈希与远端清单一致才跳过
async function filterIncremental(sftp, files) {
  const remoteHashes = await readRemoteManifest(sftp);
  const localHashes = new Map();
  const pending = [];
  for (const file of files) {
    const relativePath = relativePathOf(file);
    const hash = hashFile(file);
    localHashes.set(relativePath, hash);
    if (remoteHashes[relativePath] === hash) continue;
    pending.push(file);
  }
  return { pending, skipped: files.length - pending.length, localHashes, remoteHashes };
}

async function concurrentUpload(sftp, files) {
  const results = {
    success: 0,
    failed: 0,
    uploaded: [],
    errors: [],
  };
  const executing = [];
  const remoteDirs = new Map();
  const pc = new ProgressConsole();
  const total = files.length;

  for (const file of files) {
    const promise = (async () => {
      const relativePath = relativePathOf(file);
      const remotePath = toRemotePath(config.remoteDir, relativePath);
      const remoteDir = path.posix.dirname(remotePath);

      try {
        // 同一新目录的并发文件共用一次 mkdir，否则后到者会撞上「已存在」被误报为失败
        let dirPromise = remoteDirs.get(remoteDir);
        if (!dirPromise) {
          dirPromise = ensureRemoteDir(sftp, remoteDir);
          remoteDirs.set(remoteDir, dirPromise);
        }
        await dirPromise;

        await uploadFile(sftp, file, remotePath);
        results.success++;
        results.uploaded.push(relativePath);
        pc.update({ top: `✓ ${relativePath}`, bar: { success: results.success, failed: results.failed, total } });
      } catch (error) {
        results.failed++;
        results.errors.push({ file: relativePath, error: error.message });
        pc.update({ top: `✗ ${relativePath}`, bar: { success: results.success, failed: results.failed, total } });
      }
    })();

    executing.push(promise);

    if (executing.length >= config.concurrency) {
      await Promise.race(executing);
      const settled = executing.map((p, i) => p.then(() => i).catch(() => i));
      const completedIndex = await Promise.race(settled);
      executing.splice(completedIndex, 1);
    }
  }

  await Promise.all(executing);
  pc.end(); // 结束并清掉贴底进度块，让结尾统计滚到其上方，避免残留
  return results;
}

async function main() {
  validateConfig();

  if (isMusicOverridesOnly) {
    const sftp = new SftpClient();
    try {
      await sftp.connect({
        host: config.host,
        port: config.port,
        username: config.username,
        password: config.password,
      });
      await uploadMusicOverrides(sftp);
    } finally {
      await sftp.end().catch(() => {});
    }
    return;
  }

  const files = getAllFiles(SOURCE_DIR);
  if (files.length === 0) {
    console.warn("⚠️  .output/server 目录为空，没有需要上传的文件");
    return;
  }

  // 默认不上传 node_modules / runtime-assets，统计被跳过的文件数与体积用于提示
  let skippedNodeModules = 0;
  if (!includeNodeModules) {
    const nmDir = path.join(SOURCE_DIR, "node_modules");
    if (fs.existsSync(nmDir)) skippedNodeModules = countDirFiles(nmDir);
  }
  let skippedAssets = { count: 0, size: 0 };
  if (!includeNodeModules) {
    const assetsDir = path.join(SOURCE_DIR, "runtime-assets");
    if (fs.existsSync(assetsDir)) {
      skippedAssets = { count: countDirFiles(assetsDir), size: dirSize(assetsDir) };
    }
  }

  console.log("🚀 开始上传 .output/server 到服务器...\n");
  console.log(`📦 文件数量: ${files.length}`);
  if (skippedNodeModules > 0) {
    console.log(`⊘ 跳过 node_modules: ${skippedNodeModules} 个文件（加 --node-modules 可一并上传）`);
  }
  if (skippedAssets.count > 0) {
    console.log(`⊘ 跳过 runtime-assets: ${skippedAssets.count} 个文件 / ${fmtBytes(skippedAssets.size)}（加 --node-modules 可一并上传）`);
  }
  console.log(`📂 本地目录: ${SOURCE_DIR}`);
  console.log(`🌐 服务器: ${config.host}:${config.port}`);
  console.log(`📁 远程目录: ${config.remoteDir}`);
  console.log(`⚡ 并发数: ${config.concurrency}\n`);

  if (isDryRun) {
    console.log("🧪 Dry run：仅预览前 30 个文件，不连接服务器、不上传。");
    files.slice(0, 30).forEach(file => {
      const relativePath = path.relative(SOURCE_DIR, file).replace(/\\/g, "/");
      console.log(`  ${relativePath} -> ${toRemotePath(config.remoteDir, relativePath)}`);
    });
    if (files.length > 30) {
      console.log(`  ... 还有 ${files.length - 30} 个文件`);
    }
    return;
  }

  const sftp = new SftpClient();

  try {
    await sftp.connect({
      host: config.host,
      port: config.port,
      username: config.username,
      password: config.password,
    });

    await ensureRemoteDir(sftp, config.remoteDir);

    let uploadFiles = files;
    let incrementalState = null;
    if (isIncremental) {
      incrementalState = await filterIncremental(sftp, files);
      const { pending, skipped } = incrementalState;
      console.log(`⚡ 增量模式：跳过 ${skipped} 个未变文件，待上传 ${pending.length} 个\n`);
      uploadFiles = pending;
      if (uploadFiles.length === 0) {
        console.log("✅ 远端已是最新，无需上传");
        return;
      }
    }

    const results = await concurrentUpload(sftp, uploadFiles);

    // 上传失败的文件保留旧哈希（或干脆不记），下次增量仍会重传
    if (incrementalState) {
      const uploaded = new Set(results.uploaded);
      const manifest = { version: 1, files: {} };
      for (const [relativePath, hash] of incrementalState.localHashes) {
        if (uploaded.has(relativePath) || incrementalState.remoteHashes[relativePath] === hash) {
          manifest.files[relativePath] = hash;
        } else if (incrementalState.remoteHashes[relativePath]) {
          manifest.files[relativePath] = incrementalState.remoteHashes[relativePath];
        }
      }
      try {
        await writeRemoteManifest(sftp, manifest);
      } catch (error) {
        console.warn(`⚠️  远端清单写入失败（下次将多传一些文件）: ${error.message}`);
      }
    }

    console.log("\n" + "=".repeat(50));
    console.log("📊 上传完成统计:");
    console.log(`  成功: ${results.success} 个文件`);
    console.log(`  失败: ${results.failed} 个文件`);

    if (results.errors.length > 0) {
      console.log("\n❌ 失败的文件:");
      results.errors.forEach(({ file, error }) => {
        console.log(`  - ${file}: ${error}`);
      });
    }

    console.log("=".repeat(50));

    if (results.failed > 0) {
      process.exitCode = 1;
    }
  } finally {
    await sftp.end().catch(() => {});
  }
}

main().catch(error => {
  console.error("❌ 上传失败:", error.message);
  process.exit(1);
});
