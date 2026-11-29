#!/usr/bin/env node

// Only old syntax here: the Node.js version is checked before the rest of
// ai-renamer is loaded, so an old version shows how to update
const readNodeVersionMessage = require('./cli/check-node-version')

const message = readNodeVersionMessage({ version: process.versions.node })

if (message) {
  console.log(message)
  process.exitCode = 1
} else {
  require('./cli/main')
}
