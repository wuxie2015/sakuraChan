#!/usr/bin/env node
/**
 * Live2D QA Reviewer powered by Gemini Decision 1 (`gemini-decision-1`).
 * Evaluates labeled multi-state Live2D screenshots (or an uploaded video) against
 * a 20-question calibrated QA rubric via POST /v1beta/decisions.
 * Uses Node.js built-ins only (no external npm dependencies).
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const API_BASE = 'https://generativelanguage.googleapis.com';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_RUBRIC = path.resolve(__dirname, '../resources/rubric.json');

function parseArgs(argv) {
  const args = {images: [], video: null, rubric: DEFAULT_RUBRIC, resolution: 'high', apiKey: null, out: null, context: ''};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--image' || a === '-i') args.images.push(argv[++i]);
    else if (a === '--video' || a === '-v') args.video = argv[++i];
    else if (a === '--rubric') args.rubric = argv[++i];
    else if (a === '--resolution') args.resolution = argv[++i];
    else if (a === '--api-key') args.apiKey = argv[++i];
    else if (a === '--out' || a === '-o') args.out = argv[++i];
    else if (a === '--context') args.context = argv[++i];
    else if (!a.startsWith('-')) args.images.push(a);
  }
  return args;
}

async function resolveApiKey(cliKey) {
  if (cliKey) return cliKey.trim();
  if (process.env.GEMINI_API_KEY) return process.env.GEMINI_API_KEY.trim();
  try {
    const envText = await fs.readFile(path.resolve(process.cwd(), '.env.local'), 'utf8');
    const m = envText.match(/GEMINI_API_KEY=(.+)/);
    if (m) return m[1].trim().replace(/^["']|["']$/g, '');
  } catch {}
  return '';
}

function guessMime(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  return ({'.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime'})[ext] || 'image/png';
}

async function uploadVideo(videoPath, apiKey) {
  const buf = await fs.readFile(videoPath);
  const mimeType = guessMime(videoPath);
  const startRes = await fetch(`${API_BASE}/upload/v1beta/files`, {
    method: 'POST',
    headers: {
      'x-goog-api-key': apiKey,
      'X-Goog-Upload-Protocol': 'resumable',
      'X-Goog-Upload-Command': 'start',
      'X-Goog-Upload-Header-Content-Length': String(buf.length),
      'X-Goog-Upload-Header-Content-Type': mimeType,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({file: {display_name: path.basename(videoPath)}}),
  });
  if (!startRes.ok) throw new Error(`Upload init failed: HTTP ${startRes.status} ${await startRes.text()}`);
  const uploadUrl = startRes.headers.get('x-goog-upload-url');
  if (!uploadUrl) throw new Error('Files API did not return x-goog-upload-url');

  const upRes = await fetch(uploadUrl, {
    method: 'POST',
    headers: {'x-goog-api-key': apiKey, 'Content-Length': String(buf.length), 'X-Goog-Upload-Offset': '0', 'X-Goog-Upload-Command': 'upload, finalize'},
    body: buf,
  });
  if (!upRes.ok) throw new Error(`Upload failed: HTTP ${upRes.status} ${await upRes.text()}`);
  let fileObj = (await upRes.json()).file;
  for (let i = 0; i < 60; i++) {
    if (fileObj.state === 'ACTIVE') return {uri: fileObj.uri, mimeType};
    if (fileObj.state === 'FAILED') throw new Error(`File processing failed: ${JSON.stringify(fileObj)}`);
    await new Promise(r => setTimeout(r, 2000));
    const poll = await fetch(`${API_BASE}/v1beta/${fileObj.name}`, {headers: {'x-goog-api-key': apiKey}});
    const polled = await poll.json();
    fileObj = polled.file || polled;
  }
  throw new Error('Timed out waiting for uploaded video to become ACTIVE');
}

async function buildInputBlocks(args, apiKey) {
  const blocks = [{
    type: 'text',
    text: args.context || '以下是一位二次元虚拟角色（目标风格：原神 / 二次元赛璐璐 Live2D）在不同表情与视角状态下的实时 WebGL2 渲染截图。请作为严格的 Live2D 美术与绑定质检评审员逐项验收。',
  }];
  for (const spec of args.images) {
    const colon = spec.indexOf(':');
    const hasLabel = colon > 0 && !spec.startsWith('/') && !/^[A-Za-z]:\\/.test(spec);
    const label = hasLabel ? spec.slice(0, colon) : path.basename(spec);
    const filePath = hasLabel ? spec.slice(colon + 1) : spec;
    const data = (await fs.readFile(filePath)).toString('base64');
    blocks.push({type: 'text', text: `【状态画面：${label}】`});
    blocks.push({type: 'image', data, mime_type: guessMime(filePath), resolution: args.resolution});
  }
  if (args.video) {
    const {uri, mimeType} = await uploadVideo(args.video, apiKey);
    blocks.push({type: 'video', uri, mime_type: mimeType, resolution: args.resolution === 'high' ? 'medium' : args.resolution});
  }
  return blocks;
}

function evaluate(questions, result) {
  const answers = result.answers || {};
  const noulRows = [], choiceRows = [], scoreRows = [];
  const fails = [], warns = [], scoreFails = [];

  for (const [qid, qdef] of Object.entries(questions)) {
    const ans = answers[qid] || {};
    if (qdef.type === 'noul') {
      const p = Number(ans.noul ?? 0), c = Number(ans.confidence ?? 0);
      const status = p >= 0.50 ? 'FAIL' : p >= 0.25 ? 'WARN' : 'PASS';
      if (status === 'FAIL') fails.push({qid, p, instructions: qdef.instructions});
      else if (status === 'WARN') warns.push({qid, p, instructions: qdef.instructions});
      noulRows.push(`| \`${qid}\` | ${status} | ${p.toFixed(2)} | ${c.toFixed(2)} |`);
    } else if (qdef.type === 'choice') {
      const ch = ans.choice || 'N/A', c = Number(ans.confidence ?? 0);
      choiceRows.push(`| \`${qid}\` | \`${ch}\` | ${c.toFixed(2)} |`);
    } else if (qdef.type === 'score') {
      const sc = Number(ans.score ?? 0), c = Number(ans.confidence ?? 0);
      const probs = ans.probabilities || {};
      const top = Object.keys(probs).sort((a, b) => probs[b] - probs[a])[0] ?? '?';
      if (sc < 2.0) scoreFails.push({qid, sc, instructions: qdef.instructions});
      scoreRows.push(`| \`${qid}\` | **${sc.toFixed(2)} / 3.00** | Level ${top} | ${c.toFixed(2)} |`);
    }
  }

  const readiness = Number(answers.overall_live2d_readiness?.score ?? 0);
  const style = answers.art_style_category?.choice || 'unknown';
  const rig = answers.facial_rig_quality?.choice || 'unknown';
  const layers = answers.layer_integration?.choice || 'unknown';
  const styleOk = ['genshin_anime_live2d', 'classic_2d_cel'].includes(style);
  const rigOk = rig === 'clean_expressive';
  const layerOk = layers === 'seamless_live2d';

  let verdict = 'PASS';
  if (fails.length >= 2 || readiness < 1.5 || !styleOk || rig === 'broken_features' || layers === 'obvious_cutout') verdict = 'FAIL';
  else if (fails.length > 0 || scoreFails.length > 0 || readiness < 2.2 || !rigOk || !layerOk) verdict = 'NEEDS_REVISION';

  const lines = [
    '# Live2D QA Review Report (`gemini-decision-1`)',
    `- **Overall Verdict**: **${verdict}**`,
    `- **Readiness Score**: \`${readiness.toFixed(2)} / 3.00\` | **Style**: \`${style}\` | **Facial Rig**: \`${rig}\` | **Layers**: \`${layers}\``,
    '',
    '## 1. Defect Detection (`noul` — lower P(yes) is better)',
    '| Check | Status | P(yes) | Confidence |',
    '| :--- | :--- | :---: | :---: |',
    ...noulRows,
    '',
    '## 2. Classification (`choice`)',
    '| Dimension | Predicted Choice | Confidence |',
    '| :--- | :--- | :---: |',
    ...choiceRows,
    '',
    '## 3. Quality Scores (`score` — 0 to 3 scale)',
    '| Metric | Expected Score | Top Level | Confidence |',
    '| :--- | :---: | :---: | :---: |',
    ...scoreRows,
  ];
  if (fails.length) {
    lines.push('', '## Flagged Defects (P(yes) >= 0.50)');
    fails.forEach(f => lines.push(`- **\`${f.qid}\`** (\`P(yes)=${f.p.toFixed(2)}\`): ${f.instructions}`));
  }
  if (warns.length) {
    lines.push('', '## Borderline Warnings (0.25 <= P(yes) < 0.50)');
    warns.forEach(w => lines.push(`- **\`${w.qid}\`** (\`P(yes)=${w.p.toFixed(2)}\`): ${w.instructions}`));
  }
  if (scoreFails.length) {
    lines.push('', '## Sub-Threshold Scores (< 2.00)');
    scoreFails.forEach(s => lines.push(`- **\`${s.qid}\`** (\`${s.sc.toFixed(2)}/3.00\`): ${s.instructions}`));
  }
  if (result.usage) lines.push('', '## Token Usage', `- Total input tokens: \`${result.usage.total_input_tokens}\` | Output tokens: \`${result.usage.total_output_tokens}\``);
  return {verdict, markdown: lines.join('\n')};
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.images.length && !args.video) {
    console.error('Usage: node review_live2d.mjs --image "label:path.png" [--image ...] [--video clip.mp4] [--resolution high|medium|low] [--out report.json]');
    process.exit(2);
  }
  const apiKey = await resolveApiKey(args.apiKey);
  if (!apiKey) { console.error('Error: GEMINI_API_KEY not found in env or .env.local'); process.exit(3); }

  const questions = JSON.parse(await fs.readFile(args.rubric, 'utf8'));
  const input = await buildInputBlocks(args, apiKey);

  console.error(`Calling gemini-decision-1 (${Object.keys(questions).length} questions, ${args.images.length} images, resolution=${args.resolution})...`);
  const res = await fetch(`${API_BASE}/v1beta/decisions`, {
    method: 'POST',
    headers: {'x-goog-api-key': apiKey, 'Content-Type': 'application/json'},
    body: JSON.stringify({model: 'gemini-decision-1', input, questions}),
  });
  const text = await res.text();
  if (!res.ok) { console.error(`HTTP ${res.status}: ${text.slice(0, 1000)}`); process.exit(1); }
  const result = JSON.parse(text);

  if (args.out) {
    await fs.mkdir(path.dirname(path.resolve(args.out)), {recursive: true});
    await fs.writeFile(args.out, JSON.stringify(result, null, 2), 'utf8');
    console.error(`Saved raw JSON report: ${args.out}`);
  }
  const {verdict, markdown} = evaluate(questions, result);
  console.log(markdown);
  process.exit(verdict === 'PASS' ? 0 : 1);
}

main().catch(err => { console.error(err.message); process.exit(1); });
