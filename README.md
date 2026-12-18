# Nyx: Crash-Safe Autonomous Code Maintainer

See `/agents/`, `/utils/`, `/state/`, and `/runs/` for the core structure and crash-recovery design. Implements a 3-agent pipeline with atomic state, logging, and reporting.

## Setup
- Install Node.js
- `npm install @future-agi/omega-core @future-agi/omega-sdk @future-agi/omega-memory`
- Set up `.env` for `SONAR_TOKEN`, `TARGET_SONAR_PROJECT_KEY`, and `TARGET_REPO_PATH`

## Pipeline
- ScoutAgent → FixerAgent → GatekeeperAgent
- Full recovery from SIGKILL/crash with atomic checkpointing.
