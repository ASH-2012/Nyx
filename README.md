# Nyx — Crash-Tolerant Autonomous Code Remediation

**Nyx** is an unattended, multi-agent code remediation system built with **Tirion**, orchestrated by **`@future-agi/omega-sdk`**, and verified against **SonarQube** and **Express.js (1,290 unit tests)**.

## Judge's 2-Minute Pull-the-Plug Test

No GPU or local Ollama installation is required (local failover is skipped gracefully if Ollama is not running).

    # 1. One-command setup (clones Express.js into ./sandbox/express and installs deps)
    npm run setup
    # Add your SONAR_TOKEN and TARGET_SONAR_PROJECT_KEY to .env

    # 2. Start a shift in the background and kill it mid-task with SIGKILL (-9)
    node index.js --max-tasks=2 &
    NYX_PID=$!
    until grep -q '"status": "IN_PROGRESS"' state/checkpoint.json; do sleep 0.5; done
    kill -9 $NYX_PID

    # 3. Restart Nyx — watch automatic recovery with ZERO repeated DONE tasks
    node index.js --max-tasks=1

**Expected result:**
1. Logs immediately print `[SYSTEM] RESTART DETECTED` -> `[RECOVERY] Resetting dirty repo and resuming task ...`.
2. Dirty git working trees and orphaned `nyx/fix-*` branches are cleaned automatically.
3. Previously `DONE` tasks are **never repeated**; only the interrupted task resumes, passes all **1,290 Express.js tests**, and clears the post-patch static gate.

## Launch Mission Control UI

    npm run ui
    # Open http://localhost:3333

* **3 Live Agent Avatars (Scout, Fixer, Gate)** reacting in real time to shift state and failover tiers.
* **Human-in-the-Loop Diff Review:** Inspect syntax-highlighted `git diff`s and click **Approve & Merge** or **Reject**.
* **Live Repo Map & Execution Timeline:** Zero-dependency Node `http` + Server-Sent Events (SSE) backend.

## Architecture

Nyx uses **`@future-agi/omega-sdk`** as the agent-handoff and governance backbone across three specialized roles:

1. **ScoutAgent (`scout_sonarqube`)** — Queries SonarQube for open issues, deduplicates against prior runs, and queues actionable tasks.
2. **FixerAgent (`fix_issue`)** — Isolates each fix on a dedicated `nyx/fix-*` branch and invokes **Tirion** (`--max-model-requests 4`) with automatic 4-tier failover:
   * `google/gemini-3.5-flash-lite`
   * `google/gemini-3.1-flash-lite`
   * `github-copilot/gpt-5.4-nano` -> `gpt-4o-mini`
   * Optional local GPU failover: `Ollama (qwen2.5-coder:7b)`
3. **GatekeeperAgent (`verify_gatekeeper`)** — Closed-loop verification:
   * Runs the full **1,290-test Express.js suite** (`npm test`).
   * Runs a **post-patch syntax + Sonar/Tirion static verification check** on the modified file.
   * Automatically rolls back and deletes failing branches so `master` is never broken.
4. **OS / Git Crash Hygiene** — Pairs Omega state progression with atomic checkpointing and startup `git reset --hard` / branch cleanup so a `SIGKILL` (exit code `137`) never leaves a corrupted repository.

## AI Tools Used (Besides Tirion)
- **Orchestration:** `@future-agi/omega-sdk`
- **Runtime Models:** Google Gemini (`gemini-3.5-flash-lite`, `gemini-3.1-flash-lite`), GitHub Copilot (`gpt-5.4-nano`, `gpt-4o-mini`), and local Ollama (`qwen2.5-coder:7b`)
- **Development Assistance:** Gemini (architecture review, debugging, and documentation)
