import { execSync, spawnSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { readState, writeState, TASK_STATUS } from '../utils/atomicState.js';
import { log } from '../utils/logger.js';
import { TARGET_REPO_PATH } from '../config/index.js';

const OLLAMA_URL = process.env.OLLAMA_URL || 'http://localhost:11434/api/chat';
const OLLAMA_MODEL = process.env.OLLAMA_MODEL || 'qwen2.5-coder:7b';

const HEAVY_MODELS = [];

const STANDARD_MODELS = [
  { provider: 'google', model: 'gemini-3.5-flash-lite', timeout: 180000 },
  { provider: 'google', model: 'gemini-3.1-flash-lite', timeout: 180000 },
  { provider: 'github-copilot', model: 'gpt-5.4-nano', timeout: 180000 },
  { provider: 'github-copilot', model: 'gpt-4o-mini', timeout: 180000 }
];

function stripPrefix(fname) {
  const idx = fname.indexOf(':');
  return idx === -1 ? fname : fname.substring(idx + 1);
}

function getModelChain(task) {
  const severity = (task.severity || '').toUpperCase();
  const isHard = (task.retries || 0) > 0 || severity === 'BLOCKER' || severity === 'CRITICAL';
  return isHard ? [...HEAVY_MODELS, ...STANDARD_MODELS] : STANDARD_MODELS;
}

function tryTirionChain(prompt, task) {
  const chain = getModelChain(task);
  for (const { provider, model, timeout } of chain) {
    log(`[FIXER] Trying Tirion (${provider}/${model})`);
    const res = spawnSync(
      'tirion',
      [
        '--build-provider-profile', provider,
        '--build-base-model', model,
        '--access', 'workspace',
        '--prompt-permission-mode', 'auto-approve-ask',
        '--max-model-requests', '4',
        '--prompt', prompt
      ],
      { cwd: TARGET_REPO_PATH, timeout, encoding: 'utf8', shell: false }
    );

    if (res.error) {
      log(`[FIXER] ${provider}/${model} error: ${res.error.message}`);
      continue;
    }

    const combined = `${res.stdout || ''}\n${res.stderr || ''}`;
    if (res.status !== 0) {
      const isQuota = /429|RESOURCE_EXHAUSTED|rate limit|too many requests|quota/i.test(combined);
      log(`[FIXER] ${provider}/${model} ${isQuota ? 'quota/rate-limited' : `exited ${res.status}`}, failing over...`);
      continue;
    }

    const dirty = execSync('git status --porcelain', { cwd: TARGET_REPO_PATH }).toString().trim();
    if (dirty) {
      log(`[FIXER] ${provider}/${model} applied patch via Tirion.`);
      return true;
    }
    log(`[FIXER] ${provider}/${model} exited 0 but left no diff, failing over...`);
  }
  return false;
}

async function patchWithLocalOllama(filePath, task) {
  const absPath = path.join(TARGET_REPO_PATH, filePath);
  const original = fs.readFileSync(absPath, 'utf8');

  log(`[FIXER] All cloud tiers exhausted; failing over to local Ollama (${OLLAMA_MODEL}) on ${filePath}`);
  let res;
  try {
    res = await fetch(OLLAMA_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: OLLAMA_MODEL,
      stream: false,
      options: { temperature: 0.1 },
      messages: [
        {
          role: 'system',
          content: 'You are a precise JavaScript code fixer. Return ONLY the complete, updated file contents inside a single ```javascript code block. Make the minimal change required to fix the reported SonarQube issue without breaking tests.'
        },
        {
          role: 'user',
          content: `File: ${filePath}\nLine: ${task.line}\nRule: ${task.rule}\nIssue: ${task.message}\n\nCurrent file:\n\`\`\`javascript\n${original}\n\`\`\``
        }
      ]
    })
  });
  } catch {
    log(`[FIXER] Local Ollama not reachable at ${OLLAMA_URL} (skipping local fallback)`);
    return false;
  }

  if (!res.ok) {
    throw new Error(`Ollama HTTP ${res.status}: ${await res.text()}`);
  }

  const data = await res.json();
  const content = data?.message?.content || '';
  const match = content.match(/```(?:javascript|js)?\n([\s\S]*?)```/);
  const updated = match ? match[1] : null;

  if (!updated || updated.trim() === original.trim()) {
    throw new Error('Local Ollama produced no usable file diff.');
  }

  fs.writeFileSync(absPath, updated, 'utf8');
  log(`[FIXER] Local Ollama patched ${filePath}`);
}

export default class FixerAgent {
  async run() {
    log('FixerAgent started');
    const state = readState();
    const task = state.tasks.find(t => t.status === TASK_STATUS.PENDING);
    if (!task) {
      log('No PENDING tasks for FixerAgent');
      return null;
    }

    task.status = TASK_STATUS.IN_PROGRESS;
    task.updatedAt = new Date().toISOString();
    writeState(state);

    const file = stripPrefix(task.file);
    const fixBranch = `nyx/fix-${task.id}`;

    try {
      const status = execSync('git status --porcelain', { cwd: TARGET_REPO_PATH }).toString().trim();
      if (status.length > 0) {
        throw new Error('Working tree dirty!');
      }

      try { execSync("git checkout master || git checkout main", { cwd: TARGET_REPO_PATH, stdio: "ignore" }); } catch {}
      try { execSync(`git branch -D ${fixBranch}`, { cwd: TARGET_REPO_PATH, stdio: 'ignore' }); } catch {}
      execSync(`git checkout -b ${fixBranch}`, { cwd: TARGET_REPO_PATH, stdio: 'ignore' });

      const prompt = `Fix ONLY the SonarQube rule ${task.rule} in file ${file} at line ${task.line}: ${task.message}. Do NOT run shell commands or npm test (tests are verified separately). Apply the minimal edit and finish immediately.`;
      const patchedByTirion = tryTirionChain(prompt, task);

      if (!patchedByTirion) {
        await patchWithLocalOllama(file, task);
      }

      execSync(`git add -- "${file}"`, { cwd: TARGET_REPO_PATH });
      const changed = execSync('git diff --cached --name-only', { cwd: TARGET_REPO_PATH }).toString().trim();
      if (!changed) throw new Error('No files changed after full failover chain.');

      execSync(`git commit -m "[nyx] Fix ${task.id}: ${task.rule} on ${file}:${task.line}"`, {
        cwd: TARGET_REPO_PATH,
        stdio: 'ignore'
      });

      task.branch = fixBranch;
      task.updatedAt = new Date().toISOString();
      writeState(state);
      log(`FixerAgent committed task ${task.id} in branch ${fixBranch}`);
      return task;
    } catch (e) {
      log(`FixerAgent error for task ${task.id}: ${e.message}`);
      throw e;
    }
  }
}
