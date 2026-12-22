import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  extractHudReading,
  locateHudLayout,
  parseDecimalWithUnit,
  parseGroupedInteger,
  parseRatioPair,
  recognizeTrainingFrames,
} from './training-ocr.mjs';
import { parseAdbDevices } from '../scripts/training-capture.mjs';

test('训练室识别 · 数值解析保留大数字符串与单位，容错千分位句点', () => {
  assert.deepEqual(parseGroupedInteger('127,770,872'), { value: 127770872, unit: '' });
  assert.deepEqual(parseGroupedInteger('473,503.808'), { value: 473503808, unit: '' });
  assert.deepEqual(parseGroupedInteger('109,554.272%', { stripPercent: true }), { value: 109554272, unit: '%' });
  assert.deepEqual(
    parseGroupedInteger('5,805,502,000,000,000,000,000', { keepString: true }),
    { value: '5805502000000000000000', unit: '' }
  );
  assert.deepEqual(
    parseGroupedInteger('2,225,863,433,897,639,936', { keepString: true }),
    { value: '2225863433897639936', unit: '' }
  );
  assert.deepEqual(parseDecimalWithUnit('6.2/秒', '/秒'), { value: 6.2, unit: '/秒' });
  assert.deepEqual(parseDecimalWithUnit('10.0/秒', '/秒'), { value: 10, unit: '/秒' });
  assert.deepEqual(parseRatioPair('129/129'), { current: 129, max: 129 });
  assert.deepEqual(parseRatioPair('1/19609'), { current: 1, max: 19609 });
});

function makeSyntheticObservations(arScale = 1.0) {
  // Simulates anchor observations shifted/scaled for arbitrary resolutions (e.g. 16:9 vs 20:9).
  const sx = x => x * arScale;
  return [
    { text: 'HP', confidence: 1, box: { x: sx(0.045), y: 0.02, w: sx(0.033), h: 0.044 } },
    { text: '281/129', confidence: 0.3, box: { x: sx(0.347), y: 0.017, w: sx(0.086), h: 0.041 } },
    { text: '• 当前属性', confidence: 0.5, box: { x: sx(0.192), y: 0.258, w: sx(0.07), h: 0.038 } },
    { text: '武器攻击为', confidence: 0.5, box: { x: sx(0.198), y: 0.31, w: sx(0.072), h: 0.038 } },
    { text: '攻速', confidence: 1, box: { x: sx(0.198), y: 0.371, w: sx(0.033), h: 0.038 } },
    { text: '移速', confidence: 1, box: { x: sx(0.198), y: 0.432, w: sx(0.033), h: 0.038 } },
    { text: '瀑击率', confidence: 0.3, box: { x: sx(0.198), y: 0.495, w: sx(0.047), h: 0.038 } },
    { text: '豪击伤害', confidence: 0.3, box: { x: sx(0.198), y: 0.558, w: sx(0.06), h: 0.038 } },
    { text: '份署提升', confidence: 0.3, box: { x: sx(0.2), y: 0.624, w: sx(0.056), h: 0.036 } },
    { text: '473,503.808', confidence: 1, box: { x: sx(0.336), y: 0.312, w: sx(0.091), h: 0.038 } },
    { text: '5.4/秒', confidence: 1, box: { x: sx(0.381), y: 0.372, w: sx(0.047), h: 0.037 } },
    { text: '1,500', confidence: 0.5, box: { x: sx(0.384), y: 0.436, w: sx(0.042), h: 0.037 } },
    { text: '122%', confidence: 1, box: { x: sx(0.384), y: 0.498, w: sx(0.042), h: 0.034 } },
    { text: '281%', confidence: 1, box: { x: sx(0.384), y: 0.561, w: sx(0.042), h: 0.034 } },
    { text: '109,554.272%', confidence: 0.5, box: { x: sx(0.323), y: 0.625, w: sx(0.103), h: 0.038 } },
    { text: '紧积造成伤書值', confidence: 0.5, box: { x: 0.78, y: 0.318, w: 0.102, h: 0.038 } },
    { text: '时间', confidence: 1, box: { x: 0.916, y: 0.318, w: 0.03, h: 0.038 } },
    { text: '5,805,502,000,000,000,000,000', confidence: 0.5, box: { x: 0.656, y: 0.364, w: 0.223, h: 0.037 } },
    { text: '20', confidence: 1, box: { x: 0.925, y: 0.362, w: 0.022, h: 0.034 } },
    { text: '单次最高伤害', confidence: 1, box: { x: 0.769, y: 0.402, w: 0.088, h: 0.038 } },
    { text: '总伤害次数', confidence: 1, box: { x: 0.873, y: 0.401, w: 0.074, h: 0.038 } },
    { text: '1,240,889,000,000,000,000,000', confidence: 1, box: { x: 0.655, y: 0.449, w: 0.225, h: 0.037 } },
    { text: '15460', confidence: 1, box: { x: 0.898, y: 0.449, w: 0.047, h: 0.032 } },
  ];
}

test('训练室识别 · 锚点动态定位适配 16:9 / 20:9 分辨率并择优合并双通道结果', () => {
  for (const [w, h, scale] of [[1280, 588, 1.0], [1920, 1080, 1.12], [2400, 1080, 0.98]]) {
    const obs = makeSyntheticObservations(scale);
    const layout = locateHudLayout(obs, w, h);
    assert.equal(layout.statsPanel?.detected, true);
    assert.equal(layout.statsPanel?.anchorCount, 6);
    assert.equal(layout.damagePanel?.detected, true);
    assert.equal(layout.damagePanel?.anchorCount, 4);
    assert.equal(layout.hudTop?.detected, true);
  }

  const pass1 = {
    path: '/tmp/mock.png',
    width: 1920,
    height: 1080,
    observations: makeSyntheticObservations(1.0),
  };
  const pass2 = {
    path: '/tmp/mock.png',
    width: 1920,
    height: 1080,
    crops: [
      { key: 'weaponAttack', observations: [{ text: '473,503,808', confidence: 1, box: { x: 0, y: 0, w: 1, h: 1 } }] },
      { key: 'damageBonus', observations: [{ text: '109,554,272%', confidence: 1, box: { x: 0, y: 0, w: 1, h: 1 } }] },
      { key: 'ammo', observations: [{ text: '81/129', confidence: 1, box: { x: 0, y: 0, w: 1, h: 1 } }] },
      { key: 'gameSec', observations: [{ text: '9', confidence: 0.5, box: { x: 0, y: 0, w: 1, h: 1 } }] },
    ],
  };

  const reading = extractHudReading(pass1, pass2);
  assert.equal(reading.fields.weaponAttack.value, 473503808);
  assert.equal(reading.fields.weaponAttack.raw, '473,503,808');
  assert.equal(reading.fields.attackSpeed.value, 5.4);
  assert.equal(reading.fields.attackSpeed.unit, '/秒');
  assert.equal(reading.fields.critRate.value, 122);
  assert.equal(reading.fields.critRate.unit, '%');
  assert.equal(reading.fields.damageBonus.value, 109554272);
  assert.equal(reading.fields.damageBonus.unit, '%');
  // Pass 2 clean "81/129" overrides Pass 1 icon-polluted "281/129"
  assert.equal(reading.fields.ammo.current, 81);
  assert.equal(reading.fields.ammo.max, 129);
  // High-confidence Pass 1 gameSec (20) overrides lower-confidence isolated Pass 2 crop (9)
  assert.equal(reading.fields.gameSec.value, 20);
  assert.equal(reading.fields.gameSec.unit, '秒');
  assert.equal(reading.fields.totalDamage.value, '5805502000000000000000');
  assert.equal(reading.fields.maxSingleHit.value, '1240889000000000000000');
  assert.equal(reading.fields.hitCount.value, 15460);
});

test('训练室采集 · adb devices -l 解析支持多设备与未授权状态', () => {
  const sample = `List of devices attached
R5CT123456A            device usb:1-1 product:dm1qzh model:SM_S9110 device:dm1q transport_id:1
192.168.1.88:5555      unauthorized transport_id:2
emulator-5554          offline transport_id:3
`;
  const devices = parseAdbDevices(sample);
  assert.equal(devices.length, 3);
  assert.equal(devices[0].serial, 'R5CT123456A');
  assert.equal(devices[0].state, 'device');
  assert.equal(devices[0].model, 'SM_S9110');
  assert.equal(devices[1].state, 'unauthorized');
  assert.equal(devices[2].state, 'offline');
});

test('训练室识别 · sequence.mp4 关键帧端到端核对（01:30.865 与 01:47.102）', { skip: process.platform !== 'darwin' }, () => {
  const video = path.resolve('public/a06/sequence.mp4');
  if (!existsSync(video)) return;
  const tmpDir = mkdtempSync(path.join(os.tmpdir(), 'bh2-ocr-test-'));
  try {
    const f1 = path.join(tmpDir, 't_90_865.png');
    const f2 = path.join(tmpDir, 't_107_102.png');
    execFileSync('ffmpeg', ['-y', '-v', 'error', '-ss', '3.565', '-i', video, '-frames:v', '1', f1]);
    execFileSync('ffmpeg', ['-y', '-v', 'error', '-ss', '19.802', '-i', video, '-frames:v', '1', f2]);
    const [r1, r2] = recognizeTrainingFrames([f1, f2]);
    assert.equal(r1.fields.weaponAttack.value, 127770872);
    assert.equal(r1.fields.attackSpeed.value, 6.2);
    assert.equal(r1.fields.critRate.value, 14);
    assert.equal(r1.fields.damageBonus.value, 6618594);
    assert.equal(r1.fields.ammo.current, 129);
    assert.equal(r1.fields.ammo.max, 129);

    assert.equal(r2.fields.weaponAttack.value, 473503808);
    assert.equal(r2.fields.attackSpeed.value, 5.4);
    assert.equal(r2.fields.critRate.value, 122);
    assert.equal(r2.fields.damageBonus.value, 109554272);
    assert.equal(r2.fields.gameSec.value, 13);
    assert.equal(r2.fields.totalDamage.value, '3270020000000000000000');
    assert.equal(r2.fields.maxSingleHit.value, '2225863433897639936');
    assert.equal(r2.fields.hitCount.value, 10448);
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
});
