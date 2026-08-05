// run.js — lightweight supervisor so the /panel "Restart Bot" button actually
// restarts the process instead of just killing it, and the "Shut Down Bot"
// button can be brought back online without re-running `npm start`.
//
// SETUP: in package.json, change the "start" script from
//   "node index.js"
// to
//   "node run.js"
// Then keep using `npm start` exactly as before.
//
// How it works: this process spawns index.js as a child process (stdio
// "inherit" so you still see all its console output in the same terminal).
//   - Child exits with code 1 (the /panel "Restart Bot" button) -> this
//     supervisor immediately spawns a fresh child.
//   - Child exits with code 0 (the /panel "Shut Down Bot" button, a clean
//     shutdown) -> this supervisor stays alive but idle, and listens on the
//     console for you to type "start" + Enter to bring the bot back online.
//     No need to kill this process and re-run `npm start`.
//   - Child is killed by a signal (e.g. you closing the terminal) -> the
//     supervisor stops entirely, same as before.

const { spawn } = require('child_process');
const path = require('path');
const readline = require('readline');

const RESTART_DELAY_MS = 1000;

let child = null;
let isRunning = false;
let rl = null;

function startChild() {
  if (isRunning) {
    console.log('[run] Bot is already running.');
    return;
  }
  if (rl) {
    rl.close();
    rl = null;
  }

  isRunning = true;
  console.log('[run] Starting bot process...');
  child = spawn(process.execPath, [path.join(__dirname, 'index.js')], {
    stdio: 'inherit',
    env: process.env,
  });

  child.on('exit', (code, signal) => {
    isRunning = false;
    child = null;

    if (signal) {
      console.log(`[run] Bot process was killed by signal ${signal} — not restarting.`);
      return;
    }
    if (code === 0) {
      console.log('[run] Bot shut down cleanly (via /panel "Shut Down Bot").');
      listenForStartCommand();
      return;
    }
    console.log(`[run] Bot exited with code ${code} — restarting in ${RESTART_DELAY_MS}ms...`);
    setTimeout(startChild, RESTART_DELAY_MS);
  });
}

// Only active while the bot is shut down — avoids competing with the child's
// own inherited stdin while it's actually running.
function listenForStartCommand() {
  if (rl) return;
  console.log('[run] Type "start" + Enter here to bring the bot back online.');
  rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  rl.on('line', (line) => {
    const cmd = line.trim().toLowerCase();
    if (cmd === 'start') {
      startChild();
    } else if (cmd) {
      console.log('[run] Unknown command. Type "start" to bring the bot back online.');
    }
  });
}

startChild();

// Ctrl+C in this terminal — stop the supervisor entirely (whether the bot is
// currently running or sitting shut down). On most terminals (including
// Windows) this signal also reaches a running child directly, so it exits too.
process.on('SIGINT', () => {
  console.log('[run] Caught Ctrl+C — shutting down.');
  process.exit(0);
});
