import http from 'http';
import fs from 'fs';
import path from 'path';
import { spawn, execSync } from 'child_process';
import { fileURLToPath } from 'url';
import { readState, writeState, TASK_STATUS } from './utils/atomicState.js';
import { TARGET_REPO_PATH } from './config/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 3333;

let activeChild = null;
let lastKilledAt = null;
let activeStage = 'idle';
let activeTier = 'Standby';
const sseClients = new Set();
const recentLogs = [];

function broadcast(event, data) {
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of sseClients) {
    try { res.write(payload); } catch {}
  }
}

function pushLog(line) {
  const clean = line.trim();
  if (!clean) return;
  recentLogs.push(clean);
  if (recentLogs.length > 200) recentLogs.shift();

  if (/ScoutAgent started/i.test(clean)) activeStage = 'scout';
  else if (/\[RECOVERY\]/i.test(clean)) activeStage = 'state';
  else if (/\[OMEGA\]/i.test(clean)) activeStage = 'omega';
  else if (/FixerAgent started|\[FIXER\]/i.test(clean)) activeStage = 'fixer';
  else if (/GatekeeperAgent started|\[GATEKEEPER\]/i.test(clean)) activeStage = 'gatekeeper';
  else if (/Night shift complete/i.test(clean)) activeStage = 'idle';

  if (/gemini-3\.5-flash-lite/i.test(clean)) activeTier = 'Gemini 3.5 Flash-Lite (Cloud)';
  else if (/gemini-3\.1-flash-lite/i.test(clean)) activeTier = 'Gemini 3.1 Flash-Lite (Cloud)';
  else if (/github-copilot/i.test(clean)) activeTier = 'GitHub Copilot (Backup)';
  else if (/local Ollama/i.test(clean)) activeTier = 'Local RTX 4070 Ollama (Offline)';

  broadcast('log', { line: clean, stage: activeStage, tier: activeTier });
}

function getSummary(state) {
  const tasks = state.tasks || [];
  const counts = {
    total: tasks.length,
    done: tasks.filter(t => t.status === TASK_STATUS.DONE).length,
    pending: tasks.filter(t => t.status === TASK_STATUS.PENDING).length,
    inProgress: tasks.filter(t => t.status === TASK_STATUS.IN_PROGRESS).length,
    escalated: tasks.filter(t => t.status === TASK_STATUS.ESCALATED).length,
    merged: tasks.filter(t => t.status === 'MERGED').length
  };

  let headline = `Nyx has ${counts.total} tracked SonarQube issues on Express.js.`;
  if (activeChild) {
    headline = `Night shift is active (${activeTier}) — autonomously patching and verifying against 1,290 tests.`;
  } else if (counts.inProgress > 0) {
    headline = `Crash detected! ${counts.inProgress} task was interrupted mid-flight. Click "Start / Resume Shift" to trigger automatic atomic recovery.`;
  } else if (counts.done > 0 || counts.merged > 0) {
    headline = `Completed ${counts.done + counts.merged} verified fix(es) with 1,290 passing tests, safely escalated ${counts.escalated}, and ${counts.pending} remaining in queue.`;
  }

  return {
    running: Boolean(activeChild),
    pid: activeChild?.pid || null,
    activeStage,
    activeTier,
    lastKilledAt,
    counts,
    headline,
    tasks
  };
}

function readBody(req) {
  return new Promise(resolve => {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      try { resolve(JSON.parse(body || '{}')); } catch { resolve({}); }
    });
  });
}

function sendJson(res, status, obj) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(obj));
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);

  if (req.method === 'GET' && url.pathname === '/') {
    const html = fs.readFileSync(path.join(__dirname, 'public', 'index.html'), 'utf8');
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end(html);
  }

  if (req.method === "GET" && url.pathname === "/api/report") {
    const p = path.join(__dirname, "runs", "morning-report.md");
    const content = fs.existsSync(p) ? fs.readFileSync(p, "utf8") : "No morning report generated yet.";
    return sendJson(res, 200, { content });
  }

  if (req.method === "GET" && url.pathname === "/api/state") {
    const state = readState();
    return sendJson(res, 200, { ...getSummary(state), logs: recentLogs.slice(-80) });
  }

  if (req.method === 'GET' && url.pathname === '/api/stream') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive'
    });
    res.write(`event: init\ndata: ${JSON.stringify(getSummary(readState()))}\n\n`);
    sseClients.add(res);
    req.on('close', () => sseClients.delete(res));
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/start') {
    if (activeChild) return sendJson(res, 409, { error: 'Nyx is already running.' });
    const body = await readBody(req);
    const maxTasks = Math.max(1, Math.min(20, Number(body.maxTasks) || 2));

    activeStage = 'omega';
    activeTier = 'Initializing...';
    activeChild = spawn('node', ['index.js', `--max-tasks=${maxTasks}`], {
      cwd: __dirname,
      env: process.env
    });

    pushLog(`[UI] Started Nyx night shift (max-tasks=${maxTasks}, PID=${activeChild.pid})`);

    activeChild.stdout.on('data', d => d.toString().split('\n').forEach(pushLog));
    activeChild.stderr.on('data', d => d.toString().split('\n').forEach(pushLog));
    activeChild.on('close', (code, signal) => {
      pushLog(`[UI] Worker exited (code=${code}, signal=${signal || 'none'})`);
      activeChild = null;
      activeStage = signal === 'SIGKILL' ? 'crashed' : 'idle';
      broadcast('state', getSummary(readState()));
    });

    broadcast('state', getSummary(readState()));
    return sendJson(res, 200, { ok: true, pid: activeChild.pid });
  }

  if (req.method === 'POST' && url.pathname === '/api/kill') {
    if (!activeChild) return sendJson(res, 400, { error: 'No running Nyx worker to kill.' });
    const pid = activeChild.pid;
    activeChild.kill('SIGKILL');
    lastKilledAt = new Date().toISOString();
    activeStage = 'crashed';
    pushLog(`[CHAOS] Sent SIGKILL (-9) to PID ${pid}! Simulating sudden power loss.`);
    broadcast('state', getSummary(readState()));
    return sendJson(res, 200, { ok: true, killedPid: pid });
  }

  if (req.method === 'GET' && url.pathname === '/api/diff') {
    const branch = url.searchParams.get('branch');
    if (!branch || !/^nyx\/fix-[a-zA-Z0-9_-]+$/.test(branch)) {
      return sendJson(res, 400, { error: 'Invalid branch name.' });
    }
    try {
      execSync(`git rev-parse --verify ${branch}`, { cwd: TARGET_REPO_PATH, stdio: 'ignore' });
      const diff = execSync(`git diff master...${branch}`, { cwd: TARGET_REPO_PATH, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
      return sendJson(res, 200, { branch, diff: diff || '(No diff found — branch may already be merged or deleted.)' });
    } catch (e) {
      return sendJson(res, 404, { error: `Could not read diff for ${branch}: ${e.message}` });
    }
  }

  if (req.method === 'POST' && url.pathname === '/api/approve') {
    const { taskId, branch } = await readBody(req);
    try {
      execSync('git checkout master || git checkout main', { cwd: TARGET_REPO_PATH, stdio: 'ignore' });
      execSync(`git merge --no-ff ${branch} -m "Merge verified Nyx fix ${taskId}"`, { cwd: TARGET_REPO_PATH, stdio: 'ignore' });
      execSync(`git branch -D ${branch}`, { cwd: TARGET_REPO_PATH, stdio: 'ignore' });
      const state = readState();
      const task = state.tasks.find(t => t.id === taskId);
      if (task) {
        task.status = 'MERGED';
        task.updatedAt = new Date().toISOString();
        writeState(state);
      }
      pushLog(`[HUMAN] Approved and merged ${branch} into master.`);
      broadcast('state', getSummary(readState()));
      return sendJson(res, 200, { ok: true });
    } catch (e) {
      return sendJson(res, 500, { error: e.message });
    }
  }

  if (req.method === 'POST' && url.pathname === '/api/reject') {
    const { taskId, branch } = await readBody(req);
    try {
      execSync('git checkout master || git checkout main', { cwd: TARGET_REPO_PATH, stdio: 'ignore' });
      if (branch) {
        try { execSync(`git branch -D ${branch}`, { cwd: TARGET_REPO_PATH, stdio: 'ignore' }); } catch {}
      }
      const state = readState();
      const task = state.tasks.find(t => t.id === taskId);
      if (task) {
        task.status = TASK_STATUS.ESCALATED;
        task.error = 'Rejected by human reviewer';
        task.branch = null;
        task.updatedAt = new Date().toISOString();
        writeState(state);
      }
      pushLog(`[HUMAN] Rejected ${branch || taskId} and cleaned branch.`);
      broadcast('state', getSummary(readState()));
      return sendJson(res, 200, { ok: true });
    } catch (e) {
      return sendJson(res, 500, { error: e.message });
    }
  }

  sendJson(res, 404, { error: 'Not found' });
});

server.listen(PORT, () => {
  console.log(`Nyx Mission Control running at http://localhost:${PORT}`);
});
