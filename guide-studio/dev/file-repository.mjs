import fs from 'node:fs';
import path from 'node:path';
import { createMemoryRepository } from './memory-repository.mjs';

/**
 * memory repository 的文件持久化版本。
 * - 单进程本地使用；每次变更原子写（tmp + rename），并保留一份 .bak。
 * - 读取时不做缓存：所有状态在内存里，文件只是落盘。
 */
export function createFileRepository(BackendError, { file, initial = null } = {}) {
  if (!file) throw new Error('createFileRepository requires file');
  fs.mkdirSync(path.dirname(file), { recursive: true });

  let data = null;
  if (fs.existsSync(file)) {
    try {
      data = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      const broken = `${file}.broken-${Date.now()}`;
      fs.copyFileSync(file, broken);
      throw new Error(`数据文件损坏，已备份到 ${broken}`);
    }
  } else if (initial) {
    data = initial;
    writeAtomic(file, initial, { backup: false });
  }

  return createMemoryRepository(BackendError, {
    initial: data,
    onChange: state => writeAtomic(file, state),
  });
}

function writeAtomic(file, value, { backup = true } = {}) {
  const dir = path.dirname(file);
  fs.mkdirSync(dir, { recursive: true });
  const payload = JSON.stringify({ schema: 1, savedAt: new Date().toISOString(), ...value });
  const tmp = path.join(dir, `.${path.basename(file)}.${process.pid}.${Date.now()}.tmp`);
  fs.writeFileSync(tmp, payload);
  if (backup && fs.existsSync(file)) {
    try { fs.copyFileSync(file, `${file}.bak`); } catch { /* 备份失败不阻断保存 */ }
  }
  fs.renameSync(tmp, file);
}
