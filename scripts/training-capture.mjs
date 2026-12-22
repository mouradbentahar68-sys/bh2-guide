// Read-only Android training-room screen capture & HUD data recognition CLI.
// Keeps raw screenshots/recordings outside the repo by default ($TMPDIR/bh2-training-capture/...).

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ensureVisionBinary, recognizeTrainingFrames } from '../core/training-ocr.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

const USAGE = `崩坏学园2 训练室只读采集与数据识别

用法：
  node scripts/training-capture.mjs doctor
  node scripts/training-capture.mjs shot [--serial <id>] [--out <dir>] [--no-ocr]
  node scripts/training-capture.mjs sample [--serial <id>] [--count 5] [--interval-ms 1000] [--out <dir>] [--no-ocr]
  node scripts/training-capture.mjs record [--serial <id>] [--duration 25] [--fps 30] [--ocr-fps 2] [--out <dir>] [--no-ocr]
  node scripts/training-capture.mjs ocr <图片路径...>
  node scripts/training-capture.mjs video <视频路径> [--origin 87.3] [--times t1,t2,... | --fps N | --evidence docs/training-evidence.json]

说明：
  - 所有安卓命令均为只读采集（adb screencap / scrcpy --no-control），不发送任何模拟点击或输入。
  - 默认把原始截图与录屏保存在仓库外（$TMPDIR/bh2-training-capture/...），避免泄露 UID、聊天或好友信息。
  - 累计伤害与单次最高伤害等超大整数统一以字符串保留，避免 JS Number 精度丢失。`;

function which(cmd) {
  try {
    return execFileSync('which', [cmd], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() || null;
  } catch {
    return null;
  }
}

function cmdVersion(cmd, args) {
  try {
    return execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim().split('\n')[0];
  } catch {
    return null;
  }
}

export function parseAdbDevices(output) {
  const lines = String(output || '').split(/\r?\n/);
  const devices = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('List of devices') || trimmed.startsWith('*')) continue;
    const parts = trimmed.split(/\s+/);
    if (parts.length < 2) continue;
    const [serial, state, ...rest] = parts;
    const props = {};
    for (const token of rest) {
      const idx = token.indexOf(':');
      if (idx > 0) props[token.slice(0, idx)] = token.slice(idx + 1);
    }
    devices.push({ serial, state, ...props });
  }
  return devices;
}

function listAdbDevices() {
  if (!which('adb')) return { available: false, devices: [] };
  const raw = execFileSync('adb', ['devices', '-l'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const devices = parseAdbDevices(raw);
  for (const d of devices) {
    if (d.state === 'device') {
      try {
        const sizeOut = execFileSync('adb', ['-s', d.serial, 'shell', 'wm', 'size'], {
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'ignore'],
        });
        const m = sizeOut.match(/(\d+x\d+)/g);
        if (m?.length) d.screenSize = m[m.length - 1];
      } catch {}
    }
  }
  return { available: true, devices };
}

function resolveSerial(explicitSerial) {
  const { available, devices } = listAdbDevices();
  if (!available) throw new Error('未检测到 adb，请先安装 android-platform-tools');
  if (explicitSerial) {
    const found = devices.find(d => d.serial === explicitSerial);
    if (!found) throw new Error(`未找到指定设备：${explicitSerial}`);
    if (found.state !== 'device') throw new Error(`设备 ${explicitSerial} 当前状态为 ${found.state}，请在手机确认 USB 调试授权`);
    return explicitSerial;
  }
  const ready = devices.filter(d => d.state === 'device');
  if (ready.length === 0) {
    const unauth = devices.filter(d => d.state === 'unauthorized');
    if (unauth.length) {
      throw new Error(`检测到 ${unauth.length} 台未授权设备（${unauth.map(d => d.serial).join(', ')}），请在手机弹窗点击「允许 USB 调试」`);
    }
    throw new Error('未检测到已授权的安卓设备。请连接数据线、开启开发者选项与 USB 调试，并运行 adb devices -l 核对');
  }
  if (ready.length > 1) {
    throw new Error(`检测到多台已授权设备（${ready.map(d => d.serial).join(', ')}），请使用 --serial <id> 指定测试机`);
  }
  return ready[0].serial;
}

function makeCaptureDir(outArg) {
  if (outArg) {
    const abs = path.resolve(outArg);
    mkdirSync(abs, { recursive: true });
    return abs;
  }
  const base = path.join(os.tmpdir(), 'bh2-training-capture');
  mkdirSync(base, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const dir = path.join(base, stamp);
  mkdirSync(dir, { recursive: true });
  return dir;
}

function isInsideRepo(targetPath) {
  const rel = path.relative(REPO_ROOT, path.resolve(targetPath));
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function adbScreencap(serial, filePath) {
  const png = execFileSync('adb', ['-s', serial, 'exec-out', 'screencap', '-p'], {
    maxBuffer: 64 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  // Verify PNG magic signature (89 50 4E 47 0D 0A 1A 0A)
  if (png.length < 24 || png[0] !== 0x89 || png[1] !== 0x50 || png[2] !== 0x4e || png[3] !== 0x47) {
    throw new Error(`设备 ${serial} 返回的数据不是有效 PNG（长度 ${png.length} 字节）`);
  }
  writeFileSync(filePath, png);
  return {
    path: filePath,
    bytes: png.length,
    width: png.readUInt32BE(16),
    height: png.readUInt32BE(20),
    capturedAt: new Date().toISOString(),
  };
}

function parseFlags(args) {
  const flags = {};
  const positional = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      if (key === 'no-ocr' || key === 'keep-frames') {
        flags[key] = true;
      } else if (i + 1 < args.length && !args[i + 1].startsWith('--')) {
        flags[key] = args[++i];
      } else {
        flags[key] = true;
      }
    } else {
      positional.push(a);
    }
  }
  return { flags, positional };
}

function cmdDoctor() {
  const adbPath = which('adb');
  const scrcpyPath = which('scrcpy');
  const ffmpegPath = which('ffmpeg');
  const ffprobePath = which('ffprobe');
  const swiftcPath = which('swiftc');
  let vision = { ready: false, binary: null, error: null };
  try {
    vision = { ready: true, binary: ensureVisionBinary(), error: null };
  } catch (err) {
    vision = { ready: false, binary: null, error: err.message };
  }
  const adbInfo = listAdbDevices();
  const readyDevices = adbInfo.devices.filter(d => d.state === 'device');
  const notes = [];
  if (!adbPath) notes.push('缺少 adb：运行 brew install --cask android-platform-tools');
  if (!scrcpyPath) notes.push('缺少 scrcpy：运行 brew install scrcpy');
  if (!readyDevices.length) {
    notes.push('当前未连接已授权安卓真机：手机开启「开发者选项 -> USB 调试」并用数据线连 Mac 后授权；未接真机时可先用 video 子命令验证 sequence.mp4');
  }
  return {
    platform: process.platform,
    arch: process.arch,
    node: process.version,
    tools: {
      adb: { path: adbPath, version: adbPath ? cmdVersion('adb', ['version']) : null },
      scrcpy: { path: scrcpyPath, version: scrcpyPath ? cmdVersion('scrcpy', ['--version']) : null },
      ffmpeg: { path: ffmpegPath, version: ffmpegPath ? cmdVersion('ffmpeg', ['-version']) : null },
      ffprobe: { path: ffprobePath, version: ffprobePath ? cmdVersion('ffprobe', ['-version']) : null },
      swiftc: { path: swiftcPath, version: swiftcPath ? cmdVersion('swiftc', ['--version']) : null },
      visionOcr: vision,
    },
    android: {
      deviceCount: adbInfo.devices.length,
      readyCount: readyDevices.length,
      devices: adbInfo.devices,
    },
    notes,
  };
}

function cmdShot(flags) {
  const serial = resolveSerial(flags.serial);
  const outDir = makeCaptureDir(flags.out);
  const warnings = [];
  if (isInsideRepo(outDir)) {
    warnings.push('警告：输出目录位于仓库内，提交前请勿将含 UID/聊天记录的截图入库');
  }
  const imgPath = path.join(outDir, 'frame-0001.png');
  const cap = adbScreencap(serial, imgPath);
  const result = {
    mode: 'adb-screencap-readonly',
    serial,
    captureDir: outDir,
    frame: cap,
    warnings,
  };
  if (!flags['no-ocr']) {
    const [reading] = recognizeTrainingFrames([imgPath]);
    result.reading = reading;
    writeFileSync(path.join(outDir, 'reading.json'), JSON.stringify(result, null, 2));
  }
  return result;
}

async function cmdSample(flags) {
  const serial = resolveSerial(flags.serial);
  const count = Math.max(1, Math.min(300, Number(flags.count ?? 5)));
  const intervalMs = Math.max(100, Number(flags['interval-ms'] ?? 1000));
  const outDir = makeCaptureDir(flags.out);
  const warnings = [];
  if (isInsideRepo(outDir)) {
    warnings.push('警告：输出目录位于仓库内，提交前请勿将原始截图入库');
  }
  const frames = [];
  const startMs = Date.now();
  for (let i = 0; i < count; i++) {
    const targetMs = startMs + i * intervalMs;
    const wait = targetMs - Date.now();
    if (wait > 5) await new Promise(r => setTimeout(r, wait));
    const file = path.join(outDir, `frame-${String(i + 1).padStart(4, '0')}.png`);
    const cap = adbScreencap(serial, file);
    cap.elapsedSec = Number(((Date.now() - startMs) / 1000).toFixed(3));
    frames.push(cap);
  }
  let readings = null;
  if (!flags['no-ocr']) {
    const ocrResults = recognizeTrainingFrames(frames.map(f => f.path));
    readings = frames.map((f, i) => ({
      index: i + 1,
      capturedAt: f.capturedAt,
      elapsedSec: f.elapsedSec,
      ...ocrResults[i],
    }));
  }
  const report = {
    mode: 'adb-sample-readonly',
    serial,
    captureDir: outDir,
    count,
    intervalMs,
    warnings,
    frames: readings || frames,
  };
  writeFileSync(path.join(outDir, 'sample.json'), JSON.stringify(report, null, 2));
  return report;
}

function cmdRecord(flags) {
  if (!which('scrcpy')) throw new Error('未检测到 scrcpy，请先运行 brew install scrcpy');
  const serial = resolveSerial(flags.serial);
  const duration = Math.max(1, Math.min(180, Number(flags.duration ?? 25)));
  const fps = Math.max(5, Math.min(60, Number(flags.fps ?? 30)));
  const ocrFps = Math.max(0.2, Math.min(10, Number(flags['ocr-fps'] ?? 2)));
  const outDir = makeCaptureDir(flags.out);
  const warnings = [];
  if (isInsideRepo(outDir)) {
    warnings.push('警告：输出目录位于仓库内，提交前请勿将原始录屏入库');
  }
  const videoPath = path.join(outDir, 'training.mp4');
  // Strict read-only: --no-control disables all device input; --no-audio avoids audio permission issues.
  execFileSync(
    'scrcpy',
    [
      '-s', serial,
      '--no-control',
      '--no-audio',
      '--no-window',
      `--max-fps=${fps}`,
      `--time-limit=${duration}`,
      '--video-bit-rate=16M',
      `--record=${videoPath}`,
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] }
  );
  const report = {
    mode: 'scrcpy-record-readonly',
    serial,
    captureDir: outDir,
    videoPath,
    duration,
    fps,
    warnings,
  };
  if (!flags['no-ocr']) {
    const analyzed = analyzeVideo(videoPath, { origin: 0, fps: ocrFps, outDir: path.join(outDir, 'frames'), keepFrames: true });
    report.ocrFps = ocrFps;
    report.frameCount = analyzed.frames.length;
    report.frames = analyzed.frames;
    writeFileSync(path.join(outDir, 'recording-ocr.json'), JSON.stringify(report, null, 2));
  }
  return report;
}

function probeVideo(videoPath) {
  const out = execFileSync(
    'ffprobe',
    ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height,r_frame_rate,nb_frames,duration', '-of', 'json', videoPath],
    { encoding: 'utf8' }
  );
  const info = JSON.parse(out).streams?.[0] || {};
  return {
    width: Number(info.width) || 0,
    height: Number(info.height) || 0,
    fps: info.r_frame_rate || null,
    duration: Number(info.duration) || 0,
    nbFrames: Number(info.nb_frames) || 0,
  };
}

function analyzeVideo(videoPath, opts = {}) {
  const absVideo = path.resolve(videoPath);
  if (!existsSync(absVideo)) throw new Error('视频文件不存在：' + absVideo);
  if (!which('ffmpeg')) throw new Error('未检测到 ffmpeg');
  const meta = probeVideo(absVideo);
  const origin = Number(opts.origin ?? 0);
  const tmpDir = opts.outDir ? path.resolve(opts.outDir) : mkdtempSync(path.join(os.tmpdir(), 'bh2-video-ocr-'));
  mkdirSync(tmpDir, { recursive: true });

  try {
    let tasks = [];
    let evidenceData = null;

    if (opts.evidence) {
      evidenceData = JSON.parse(readFileSync(path.resolve(opts.evidence), 'utf8'));
      const observed = evidenceData.a06?.observed || [];
      tasks = observed.map((row, idx) => ({
        index: idx,
        originalSec: row[0],
        videoSec: Number((row[0] - origin).toFixed(4)),
        expected: {
          weapon: row[1],
          weaponAttack: row[2],
          attackSpeed: row[3],
          critRate: row[4],
          damageBonus: row[5],
        },
      }));
      // Also include the 20s endgame frame (~114.15s = 26.85s into sequence.mp4) when video reaches it
      if (meta.duration >= 26.8 && origin === 87.3) {
        tasks.push({
          index: tasks.length,
          originalSec: 114.15,
          videoSec: 26.85,
          expected: {
            weapon: 'rocket',
            gameSec: 20,
            totalDamage: '5805502000000000000000',
            maxSingleHit: '1240889000000000000000',
            hitCount: 15460,
          },
          tag: 'endgame-20s',
        });
      }
    } else if (opts.times) {
      const list = String(opts.times)
        .split(',')
        .map(s => Number(s.trim()))
        .filter(n => Number.isFinite(n));
      if (!list.length) throw new Error('--times 参数未包含有效秒数');
      tasks = list.map((t, idx) => {
        const videoSec = origin > 0 && t >= origin ? Number((t - origin).toFixed(4)) : t;
        const originalSec = origin > 0 && t >= origin ? t : Number((t + origin).toFixed(4));
        return { index: idx, originalSec, videoSec };
      });
    } else {
      const fps = Math.max(0.1, Math.min(30, Number(opts.fps ?? 1)));
      const step = 1 / fps;
      let idx = 0;
      for (let t = 0; t < meta.duration - 0.02; t += step) {
        tasks.push({
          index: idx++,
          originalSec: Number((origin + t).toFixed(3)),
          videoSec: Number(t.toFixed(3)),
        });
      }
    }

    const fpsMatch = String(meta.fps || '').match(/^(\d+(?:\.\d+)?)(?:\/(\d+(?:\.\d+)?))?$/);
    const numFps = fpsMatch ? Number(fpsMatch[1]) / Number(fpsMatch[2] || 1) : 0;
    const maxSeek = meta.nbFrames > 1 && numFps > 0
      ? Math.min(meta.duration - 0.035, (meta.nbFrames - 1) / numFps - 0.005)
      : Math.max(0, meta.duration - 0.035);

    const imgPaths = [];
    for (const task of tasks) {
      const aligned = numFps > 0 ? Math.round(task.videoSec * numFps) / numFps : task.videoSec;
      const clamped = Math.max(0, Math.min(maxSeek, aligned));
      task.seekSec = Number(clamped.toFixed(4));
      const framePath = path.join(tmpDir, `frame-${String(task.index).padStart(4, '0')}.png`);
      execFileSync(
        'ffmpeg',
        ['-y', '-v', 'error', '-ss', String(clamped), '-i', absVideo, '-frames:v', '1', framePath],
        { stdio: ['ignore', 'ignore', 'pipe'] }
      );
      task.framePath = framePath;
      imgPaths.push(framePath);
    }

    const readings = recognizeTrainingFrames(imgPaths);
    const frames = tasks.map((task, i) => {
      const r = readings[i];
      const entry = {
        originalSec: task.originalSec,
        videoSec: task.videoSec,
        ...(task.tag ? { tag: task.tag } : {}),
        resolution: r.resolution,
        panels: r.panels,
        fields: r.fields,
        warnings: r.warnings,
      };
      if (task.expected) {
        const checks = {};
        for (const [k, exp] of Object.entries(task.expected)) {
          if (k === 'weapon') continue;
          const got = r.fields[k]?.value ?? null;
          checks[k] = {
            expected: exp,
            observed: got,
            match: got === exp,
            raw: r.fields[k]?.raw ?? null,
            confidence: r.fields[k]?.confidence ?? null,
          };
        }
        entry.verification = checks;
      }
      return entry;
    });

    const summary = {
      videoPath: absVideo,
      meta,
      originSec: origin,
      frameCount: frames.length,
    };

    if (evidenceData) {
      let totalChecks = 0;
      let matchedChecks = 0;
      const mismatches = [];
      for (const f of frames) {
        if (!f.verification) continue;
        for (const [k, c] of Object.entries(f.verification)) {
          totalChecks++;
          if (c.match) matchedChecks++;
          else mismatches.push({ originalSec: f.originalSec, field: k, expected: c.expected, observed: c.observed, raw: c.raw });
        }
      }
      summary.verification = {
        totalChecks,
        matchedChecks,
        accuracy: totalChecks ? Number((matchedChecks / totalChecks).toFixed(4)) : 0,
        mismatches,
      };
    }

    return { ...summary, frames };
  } finally {
    if (!opts.keepFrames && !opts.outDir) {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  }
}

async function main() {
  const [command, ...rest] = process.argv.slice(2);
  if (!command || ['help', '--help', '-h'].includes(command)) {
    console.log(USAGE);
    return;
  }
  const { flags, positional } = parseFlags(rest);
  let output;
  switch (command) {
    case 'doctor':
      output = cmdDoctor();
      break;
    case 'shot':
      output = cmdShot(flags);
      break;
    case 'sample':
      output = await cmdSample(flags);
      break;
    case 'record':
      output = cmdRecord(flags);
      break;
    case 'ocr':
      if (!positional.length) throw new Error('用法：ocr <图片路径...>');
      output = recognizeTrainingFrames(positional);
      break;
    case 'video':
      if (!positional[0]) throw new Error('用法：video <视频路径> [--origin 87.3] [--evidence ... | --times ... | --fps N]');
      output = analyzeVideo(positional[0], {
        origin: flags.origin ?? (flags.evidence ? 87.3 : 0),
        times: flags.times,
        fps: flags.fps,
        evidence: flags.evidence,
        outDir: flags.out,
        keepFrames: Boolean(flags['keep-frames']),
      });
      break;
    default:
      throw new Error(`未知命令：${command}，请运行 node scripts/training-capture.mjs --help 查看用法`);
  }
  console.log(JSON.stringify(output, null, 2));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(err => {
    console.error(JSON.stringify({ error: err.message }));
    process.exitCode = 1;
  });
}
