// Atomic state file utility (read/write checkpoint.json safely)
const fs = require('fs');
const path = require('path');
const STATE_PATH = path.join(__dirname, '../state/checkpoint.json');

module.exports = {
  readState() {
    // TODO: Read file safely
    return JSON.parse(fs.readFileSync(STATE_PATH, 'utf8'));
  },
  writeState(data) {
    // TODO: Write atomically (write temp -> rename)
    fs.writeFileSync(STATE_PATH + '.tmp', JSON.stringify(data, null, 2));
    fs.renameSync(STATE_PATH + '.tmp', STATE_PATH);
  }
};
