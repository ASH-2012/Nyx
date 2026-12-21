import { execSync } from 'child_process';
import { createOmega, agent, tool, runAgent } from '@future-agi/omega-sdk';
import ScoutAgent from './agents/scoutAgent.js';
import FixerAgent from './agents/fixerAgent.js';
import GatekeeperAgent from './agents/gatekeeperAgent.js';
import { readState, writeState, TASK_STATUS } from './utils/atomicState.js';
import { log } from './utils/logger.js';
import { TARGET_REPO_PATH } from './config/index.js';
import generateReport from './utils/reportGenerator.js';

const TASK_COOLDOWN_MS = 12000;
const sleep = ms => new Promise(r => setTimeout(r, ms));

function cleanTargetRepo(branchName) {
  try { execSync('git reset --hard', { cwd: TARGET_REPO_PATH, stdio: 'ignore' }); } catch {}
  try { execSync('git clean -fd', { cwd: TARGET_REPO_PATH, stdio: 'ignore' }); } catch {}
  try {
    execSync('git checkout master || git checkout main', { cwd: TARGET_REPO_PATH, stdio: 'ignore' });
  } catch {}
  if (branchName) {
    try { execSync(`git branch -D ${branchName}`, { cwd: TARGET_REPO_PATH, stdio: 'ignore' }); } catch {}
  }
}

function recoverDirtyTasks() {
  const state = readState();
  const dirtyTasks = state.tasks.filter(t => t.status === TASK_STATUS.IN_PROGRESS);
  if (dirtyTasks.length === 0) return;

  log('[SYSTEM] RESTART DETECTED', { system: true });
  for (const task of dirtyTasks) {
    log(`[RECOVERY] Resetting dirty repo and resuming task ${task.id}`, { recovery: true });
    cleanTargetRepo(`nyx/fix-${task.id}`);
    task.status = TASK_STATUS.PENDING;
    task.branch = null;
    task.updatedAt = new Date().toISOString();
  }
  writeState(state);
}

// --- Omega SDK Tool & Agent Definitions ---
const scoutTool = tool({
  name: 'scout_sonarqube',
  description: 'Fetch open SonarQube issues and queue new tasks into atomicState.',
  inputSchema: {},
  async execute() {
    await new ScoutAgent().run();
    return { ok: true };
  }
});

const fixerTool = tool({
  name: 'fix_issue',
  description: 'Run tiered Tirion (Gemini/Copilot) + local Ollama failover to patch the next PENDING task.',
  inputSchema: {},
  async execute() {
    const task = await new FixerAgent().run();
    return { ok: Boolean(task), taskId: task?.id || null };
  }
});

const gatekeeperTool = tool({
  name: 'verify_gatekeeper',
  description: 'Run the target repository test suite to verify or rollback the latest fix branch.',
  inputSchema: {},
  async execute() {
    await new GatekeeperAgent().run();
    return { ok: true };
  }
});

const nyxOrchestrator = agent({
  name: 'nyx-orchestrator',
  model: 'echo',
  instructions: 'Orchestrate crash-tolerant SonarQube remediation using scout_sonarqube, fix_issue, and verify_gatekeeper.',
  tools: [scoutTool, fixerTool, gatekeeperTool]
});

const omegaApp = createOmega({
  agents: [nyxOrchestrator],
  defaultAgent: 'nyx-orchestrator'
});

async function main() {
  let maxTasks = null;
  let durationHours = 0;
  for (const arg of process.argv.slice(2)) {
    if (arg.startsWith('--max-tasks=')) {
      maxTasks = Number.parseInt(arg.split('=')[1], 10);
    }
    if (arg.startsWith('--hours=')) {
      durationHours = Number.parseFloat(arg.split('=')[1]);
    }
  }

  recoverDirtyTasks();
  log(`[OMEGA] Orchestrator initialized (nyx-orchestrator)`);
  try {
    await scoutTool.execute({}, { app: omegaApp });
  } catch (err) {
    log(`[WARN] Initial SonarQube poll failed (${err.message}) — continuing with existing queue/retry.`);
  }

  const endTime = durationHours > 0 ? Date.now() + durationHours * 3600 * 1000 : 0;
  let processed = 0;
  while (true) {
    if (maxTasks && processed >= maxTasks) break;
    if (endTime && Date.now() >= endTime) {
      log(`[SYSTEM] Reached target shift duration (${durationHours}h). Wrapping up.`);
      break;
    }
    const state = readState();
    const task = state.tasks.find(t => t.status === TASK_STATUS.PENDING);
    if (!task) {
      if (endTime && Date.now() < endTime) {
        const remMin = Math.ceil((endTime - Date.now()) / 60000);
        log(`[HEARTBEAT] Queue clear. Polling SonarQube again in 10m (${remMin}m remaining in shift)...`);
        generateReport();
        await sleep(Math.min(600000, endTime - Date.now()));
        try {
          await scoutTool.execute({}, { app: omegaApp });
        } catch (err) {
          log(`[WARN] SonarQube poll failed (${err.message}) — will retry next cycle.`);
        }
        continue;
      }
      break;
    }

    processed++;
    try {
      await fixerTool.execute({}, { app: omegaApp });
      await gatekeeperTool.execute({}, { app: omegaApp });
    } catch (e) {
      log(`Error in main loop for task ${task.id}: ${e.message}`);
      cleanTargetRepo(`nyx/fix-${task.id}`);
      const freshState = readState();
      const failedTask = freshState.tasks.find(t => t.id === task.id);
      if (failedTask) {
        failedTask.retries = (failedTask.retries || 0) + 1;
        failedTask.error = e.message;
        failedTask.branch = null;
        failedTask.status = failedTask.retries >= 2 ? TASK_STATUS.ESCALATED : TASK_STATUS.PENDING;
        failedTask.updatedAt = new Date().toISOString();
        writeState(freshState);
      }
    }

    if (!maxTasks || processed < maxTasks) {
      log(`[SYSTEM] Cooling down ${TASK_COOLDOWN_MS / 1000}s before next task...`);
      await sleep(TASK_COOLDOWN_MS);
    }
  }

  await runAgent(nyxOrchestrator, `Night shift completed: processed ${processed} task(s).`);
  generateReport();
  log('Night shift complete.');
}

main().catch(e => {
  log(`Fatal error: ${e.message}`);
});
