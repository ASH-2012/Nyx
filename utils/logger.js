// Logger: Append-only, timestamped log writer
const fs = require('fs');
const path = require('path');
const LOG_PATH = path.join(__dirname, '../runs/night-shift.log');

module.exports = {
  log(msg) {
    const line = `[${new Date().toISOString()}] ${msg}\n`;
    fs.appendFileSync(LOG_PATH, line);
  }
};
