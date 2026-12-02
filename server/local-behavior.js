import fs from 'node:fs/promises';
import path from 'node:path';

const DEFAULT_OLLAMA_URL = (process.env.OLLAMA_BASE_URL || 'http://192.168.3.120:11434').replace(/\/+$/, '');
const DEFAULT_MODEL = process.env.OLLAMA_MODEL || 'hf.co/mradermacher/Huihui-Qwen3-VL-4B-Instruct-abliterated-GGUF:Q4_K_M';
const RULES_PATH = path.resolve(process.cwd(), '.local-assets/behavior-rules.json');

const DEFAULT_RULES = [
  {
    id: 'greet_warm',
    trigger: '当用户第一次打招呼或说你好时',
    behavior: '微笑轻轻歪头，眼神直视用户并轻微前倾表示欢迎',
    updatedAt: new Date().toISOString(),
  },
];

async function readRules() {
  try {
    const raw = await fs.readFile(RULES_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed;
  } catch {
    // Initialize with default rules on first run
  }
  await writeRules(DEFAULT_RULES);
  return [...DEFAULT_RULES];
}

async function writeRules(rules) {
  await fs.mkdir(path.dirname(RULES_PATH), {recursive: true});
  await fs.writeFile(RULES_PATH, JSON.stringify(rules, null, 2), 'utf8');
}

function clamp(v, min, max, fallback = 0) {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function jitter(base, span = 0.15) {
  return Number((base * (1 + (Math.random() * 2 - 1) * span)).toFixed(2));
}

function groundCuesFromTriggeredRules(emotion, cues, rules, triggeredIds) {
  const matched = rules.filter(r => triggeredIds.includes(r.id));
  if (!matched.length) return {emotion, cues};
  const text = matched.map(r => `${r.trigger} ${r.behavior}`).join(' ');
  const next = {...cues};
  let nextEmotion = emotion;

  if (/害羞|脸红|不好意思/.test(text)) {
    if (nextEmotion === 'neutral' || nextEmotion === 'happy') nextEmotion = 'shy';
    if (next.blush < 0.55) next.blush = clamp(jitter(0.78, 0.12), 0.55, 0.95);
  }
  if (/歪头|偏头/.test(text) && Math.abs(next.head_tilt) < 6) {
    const dir = next.head_tilt < 0 ? -1 : 1;
    next.head_tilt = clamp(Math.round(jitter(14, 0.18)) * dir, -20, 20);
  }
  if (/撇开视线|移开视线|躲避眼神|看别处|偷瞄/.test(text)) {
    if (Math.abs(next.gaze_x) < 0.35) next.gaze_x = clamp(jitter(-0.75, 0.15), -1, 1);
    if (Math.abs(next.head_yaw) < 5) next.head_yaw = clamp(Math.round(jitter(-11, 0.2)), -25, 25);
    if (/偷瞄|回看|看回来/.test(text) && next.gaze_return_ms < 500) {
      next.gaze_return_ms = Math.round(jitter(1300, 0.15));
    }
  }
  if (/低头/.test(text) && next.head_pitch > -5) {
    next.head_pitch = clamp(Math.round(jitter(-9, 0.2)), -18, 0);
  }
  if (/抬头/.test(text) && next.head_pitch < 5) {
    next.head_pitch = clamp(Math.round(jitter(9, 0.2)), 0, 18);
  }
  if (/前倾|凑近/.test(text) && next.body_lean < 0.12) {
    next.body_lean = clamp(jitter(0.28, 0.2), 0.1, 0.6);
  }
  if (/后缩|后退/.test(text) && next.body_lean > -0.1) {
    next.body_lean = clamp(jitter(-0.22, 0.2), -0.5, -0.1);
  }
  if (/点脚|雀跃|兴奋|开心/.test(text) && next.bounce < 0.15) {
    next.bounce = clamp(jitter(0.35, 0.25), 0.15, 0.7);
  }
  next.duration_ms = Math.max(next.duration_ms, 2800);
  return {emotion: nextEmotion, cues: next};
}

function normalizeResponse(raw, rules) {
  const cues = raw?.fast_cues || {};
  const voice = raw?.voice || {};
  const allowedEmotions = new Set(['neutral', 'happy', 'shy', 'thinking', 'surprised', 'tender', 'annoyed']);
  const baseEmotion = allowedEmotions.has(raw?.emotion) ? raw.emotion : 'neutral';

  const ruleOps = Array.isArray(raw?.rule_ops)
    ? raw.rule_ops
        .filter(op => op && (op.op === 'upsert' || op.op === 'delete'))
        .map(op => ({
          op: op.op,
          id: String(op.id || `rule_${Date.now()}`).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48),
          trigger: String(op.trigger || '').trim(),
          behavior: String(op.behavior || '').trim(),
        }))
        .filter(op => op.op === 'delete' || (op.trigger && op.behavior))
    : [];

  const validRuleIds = new Set(rules.map(r => r.id));
  const triggeredRuleIds = Array.isArray(raw?.triggered_rule_ids)
    ? raw.triggered_rule_ids.map(String).filter(id => validRuleIds.has(id))
    : [];

  const baseCues = {
    head_yaw: clamp(cues.head_yaw, -35, 35, 0),
    head_pitch: clamp(cues.head_pitch, -20, 20, 0),
    head_tilt: clamp(cues.head_tilt, -22, 22, 0),
    gaze_x: clamp(cues.gaze_x, -1, 1, 0),
    gaze_y: clamp(cues.gaze_y, -1, 1, 0),
    gaze_return_ms: clamp(cues.gaze_return_ms, 0, 4000, 0),
    blush: clamp(cues.blush, 0, 1, baseEmotion === 'shy' ? 0.75 : 0),
    body_lean: clamp(cues.body_lean, -1, 1, 0),
    bounce: clamp(cues.bounce, 0, 1, 0),
    duration_ms: clamp(cues.duration_ms, 1200, 5000, 2600),
  };

  const grounded = groundCuesFromTriggeredRules(baseEmotion, baseCues, rules, triggeredRuleIds);

  return {
    reply: String(raw?.reply || '嗯，我听到了。').trim(),
    emotion: grounded.emotion,
    voice: {
      rate: clamp(voice.rate, 0.7, 1.4, 1.0),
      pitch: clamp(voice.pitch, 0.7, 1.4, 1.05),
    },
    fast_cues: grounded.cues,
    triggered_rule_ids: triggeredRuleIds,
    rule_ops: ruleOps,
  };
}

function applyRuleOps(rules, ops) {
  let next = [...rules];
  const now = new Date().toISOString();
  for (const op of ops) {
    if (op.op === 'delete') {
      next = next.filter(r => r.id !== op.id);
    } else if (op.op === 'upsert') {
      const idx = next.findIndex(r => r.id === op.id);
      const entry = {
        id: op.id,
        trigger: op.trigger,
        behavior: op.behavior,
        updatedAt: now,
      };
      if (idx >= 0) next[idx] = entry;
      else next.push(entry);
    }
  }
  return next;
}

function buildSystemPrompt(rules, characterName) {
  const rulesText = rules.length
    ? rules.map(r => `- ${r.id}: 触发「${r.trigger}」=>「${r.behavior}」`).join('\n')
    : '无';

  return `你是实时3D角色「${characterName}」。
【已记住的行为习惯】
${rulesText}

规则：
1. reply 只能是开口说的中文口语(1~2句)，严禁写动作/神态/括号旁白！动作全放 fast_cues。
2. 命中已记住习惯时，把 id 放 triggered_rule_ids，并把规则里每个动作(如歪头→head_tilt, 害羞→emotion:"shy"+blush, 撇开视线→gaze_x+gaze_return_ms)都在 fast_cues 填上明显非0数值。
3. 仅当用户教导/修改/删除长期习惯时输出 rule_ops，否则省略或 []。
4. fast_cues 仅需输出非0项。严格返回合法JSON：
{"reply":"纯口语台词","emotion":"neutral|happy|shy|thinking|surprised|tender|annoyed","voice":{"rate":1.0,"pitch":1.05},"fast_cues":{"head_yaw":-35..35,"head_pitch":-20..20,"head_tilt":-22..22,"gaze_x":-1..1,"gaze_y":-1..1,"gaze_return_ms":0..3000,"blush":0..1,"body_lean":-1..1,"bounce":0..1,"duration_ms":1500..4000},"triggered_rule_ids":[],"rule_ops":[{"op":"upsert|delete","id":"英文id","trigger":"条件","behavior":"动作倾向"}]}`;
}

function simulateLocalFallback(message, rules, characterName) {
  const text = String(message || '').trim();
  const isTeaching = /(以后|下次|每次|记住|改成|不要再|别再).*(就|要|别|不)/.test(text);
  const ops = [];
  const triggered = [];

  let emotion = 'neutral';
  let blush = 0;
  let head_tilt = 4;
  let head_yaw = 0;
  let head_pitch = 0;
  let gaze_x = 0;
  let gaze_return_ms = 0;
  let body_lean = 0.1;
  let bounce = 0.05;
  let reply = `嗯，我在听呢。你说的是「${text.slice(0, 24)}」对吧？`;

  if (isTeaching) {
    const id = `custom_${Date.now().toString(36)}`;
    ops.push({
      op: 'upsert',
      id,
      trigger: text.split(/[就，,]/)[0].replace(/^(以后|下次|每次|记住)/, '').trim() || text,
      behavior: text,
    });
    reply = '好呀，我记住这个习惯啦！你看，像这样对吗？';
  }

  for (const r of rules) {
    const keywords = r.trigger.replace(/[当用户时的话你我就]/g, '').split(/[、，,或和\s]+/).filter(w => w.length >= 2);
    const hitName = r.trigger.includes('名字') && (text.toLowerCase().includes(characterName.toLowerCase()) || text.includes('祥子') || text.toLowerCase().includes('sakiko'));
    const hitKw = keywords.some(k => text.includes(k) || (text.length >= 2 && k.includes(text)));
    if (hitName || hitKw) {
      triggered.push(r.id);
    }
  }

  const cueText = [text, ...rules.filter(r => triggered.includes(r.id)).map(r => r.behavior)].join(' ');
  if (/害羞|脸红|夸|可爱|漂亮|喜欢/.test(cueText)) {
    emotion = 'shy';
    blush = 0.85;
    head_tilt = 15;
    head_yaw = -12;
    head_pitch = -6;
    gaze_x = -0.75;
    gaze_return_ms = 1100;
    body_lean = -0.18;
    if (!isTeaching) reply = '呀……突然这样说，我会不好意思的啦。';
  } else if (/歪头/.test(cueText)) {
    emotion = 'happy';
    head_tilt = 16;
    body_lean = 0.2;
    if (!isTeaching) reply = '嗯？像这样歪着头看你吗？';
  } else if (/开心|太棒|哈哈|好耶|你好|嗨/.test(cueText)) {
    emotion = 'happy';
    head_tilt = 10;
    bounce = 0.55;
    body_lean = 0.25;
    if (!isTeaching) reply = '你好呀！今天心情也很不错呢。';
  } else if (/生气|讨厌|哼/.test(cueText)) {
    emotion = 'annoyed';
    head_yaw = 18;
    gaze_x = 0.65;
    gaze_return_ms = 1400;
    if (!isTeaching) reply = '哼，我才没有生气呢。';
  } else if (/思考|想想|为什么/.test(cueText)) {
    emotion = 'thinking';
    head_pitch = 8;
    head_tilt = -9;
    gaze_x = 0.5;
    if (!isTeaching) reply = '唔……让我想一想哦。';
  }

  return normalizeResponse(
    {
      reply,
      emotion,
      voice: {rate: emotion === 'shy' ? 0.94 : 1.04, pitch: emotion === 'shy' ? 1.12 : 1.05},
      fast_cues: {
        head_yaw,
        head_pitch,
        head_tilt,
        gaze_x,
        gaze_y: emotion === 'shy' ? -0.25 : 0,
        gaze_return_ms,
        blush,
        body_lean,
        bounce,
        duration_ms: 2600,
      },
      triggered_rule_ids: triggered,
      rule_ops: ops,
    },
    rules,
  );
}

async function readJsonBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const text = Buffer.concat(chunks).toString('utf8');
  return text ? JSON.parse(text) : {};
}

function sendJson(res, status, data) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(data));
}

async function checkOllama(baseUrl) {
  try {
    const res = await fetch(`${baseUrl}/api/tags`, {signal: AbortSignal.timeout(4000)});
    if (!res.ok) return {online: false, models: [], modelDetails: {}};
    const data = await res.json();
    const list = Array.isArray(data.models) ? data.models : [];
    const models = list.map(m => m.name);
    const modelDetails = Object.fromEntries(list.map(m => [m.name, m]));
    return {online: true, models, modelDetails};
  } catch {
    return {online: false, models: [], modelDetails: {}};
  }
}

export function localBehaviorMiddleware() {
  return async (req, res, next) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (!url.pathname.startsWith('/api/behavior')) return next();

    try {
      if (req.method === 'GET' && url.pathname === '/api/behavior/status') {
        const baseUrl = (url.searchParams.get('ollamaUrl') || DEFAULT_OLLAMA_URL).replace(/\/+$/, '');
        const status = await checkOllama(baseUrl);
        const rules = await readRules();
        const preferredModel = status.models.includes(DEFAULT_MODEL)
          ? DEFAULT_MODEL
          : (status.models.find(m => m.toLowerCase().includes('qwen3-vl-4b'))
            || status.models.find(m => m.toLowerCase().includes('qwen'))
            || status.models[0]
            || DEFAULT_MODEL);
        return sendJson(res, 200, {
          ollamaUrl: baseUrl,
          online: status.online,
          models: status.models,
          recommendedModel: preferredModel,
          rulesCount: rules.length,
        });
      }

      if (req.method === 'GET' && url.pathname === '/api/behavior/rules') {
        const rules = await readRules();
        return sendJson(res, 200, {rules});
      }

      if (req.method === 'POST' && url.pathname === '/api/behavior/rules') {
        const body = await readJsonBody(req);
        const rules = await readRules();
        const nextRules = applyRuleOps(rules, [
          {
            op: 'upsert',
            id: body.id || `rule_${Date.now().toString(36)}`,
            trigger: String(body.trigger || '').trim(),
            behavior: String(body.behavior || '').trim(),
          },
        ]);
        await writeRules(nextRules);
        return sendJson(res, 200, {rules: nextRules});
      }

      if (req.method === 'DELETE' && url.pathname.startsWith('/api/behavior/rules/')) {
        const id = decodeURIComponent(url.pathname.slice('/api/behavior/rules/'.length));
        const rules = await readRules();
        const nextRules = rules.filter(r => r.id !== id);
        await writeRules(nextRules);
        return sendJson(res, 200, {rules: nextRules});
      }

      if (req.method === 'POST' && url.pathname === '/api/behavior/chat') {
        const body = await readJsonBody(req);
        const message = String(body.message || '').trim();
        const history = Array.isArray(body.history) ? body.history.slice(-8) : [];
        const characterName = String(body.characterName || '祥子');
        const baseUrl = String(body.ollamaUrl || DEFAULT_OLLAMA_URL).replace(/\/+$/, '');
        const model = String(body.model || DEFAULT_MODEL).trim();
        const useMock = Boolean(body.useMock);

        if (!message) return sendJson(res, 400, {error: '消息不能为空'});

        const rules = await readRules();
        const startedAt = Date.now();
        let result;
        let engine = 'ollama';

        if (useMock) {
          engine = 'mock';
          result = simulateLocalFallback(message, rules, characterName);
        } else {
          const ollamaStatus = await checkOllama(baseUrl);
          if (!ollamaStatus.online) {
            return sendJson(res, 503, {
              error: `未检测到本地 Ollama 服务（${baseUrl}）。请在终端运行 ollama serve，或勾选“离线模拟模式”先体验动作与记忆。`,
              code: 'OLLAMA_OFFLINE',
            });
          }
          const activeModel = ollamaStatus.models.includes(model)
            ? model
            : (ollamaStatus.models.find(m => m.startsWith(model.split(':')[0])) || ollamaStatus.models[0]);

          if (!activeModel) {
            return sendJson(res, 503, {
              error: `Ollama 已启动，但尚未下载模型。请先运行：ollama pull ${DEFAULT_MODEL}`,
              code: 'OLLAMA_NO_MODEL',
            });
          }

          const systemPrompt = buildSystemPrompt(rules, characterName);
          const messages = [
            {role: 'system', content: systemPrompt},
            ...history.map(h => ({role: h.role === 'assistant' ? 'assistant' : 'user', content: String(h.content || '')})),
            {role: 'user', content: message},
          ];

          const supportsThinking = Array.isArray(ollamaStatus.modelDetails?.[activeModel]?.capabilities)
            && ollamaStatus.modelDetails[activeModel].capabilities.includes('thinking');
          const chatPayload = {
            model: activeModel,
            messages,
            format: 'json',
            stream: false,
            keep_alive: '15m',
            options: {temperature: 0.65, num_predict: 260},
          };
          if (supportsThinking) chatPayload.think = false;

          const ollamaRes = await fetch(`${baseUrl}/api/chat`, {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify(chatPayload),
          });

          if (!ollamaRes.ok) {
            const errText = await ollamaRes.text();
            return sendJson(res, 502, {error: `Ollama 返回错误: ${errText.slice(0, 200)}`});
          }

          const data = await ollamaRes.json();
          const content = data?.message?.content || '{}';
          let parsed;
          try {
            parsed = JSON.parse(content);
          } catch {
            const match = content.match(/\{[\s\S]*\}/);
            parsed = match ? JSON.parse(match[0]) : {reply: content};
          }
          result = normalizeResponse(parsed, rules);
          engine = `ollama:${activeModel}`;
        }

        let updatedRules = rules;
        if (result.rule_ops.length > 0) {
          updatedRules = applyRuleOps(rules, result.rule_ops);
          await writeRules(updatedRules);
        }

        return sendJson(res, 200, {
          ...result,
          rules: updatedRules,
          engine,
          latency_ms: Date.now() - startedAt,
        });
      }

      return sendJson(res, 404, {error: '未知的行为接口路径'});
    } catch (error) {
      return sendJson(res, 500, {error: error?.message || '行为服务内部错误'});
    }
  };
}
