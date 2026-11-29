// Loaded before the rest of ai-renamer, so it only uses syntax old Node.js
// versions understand. Newer syntax like ?. would stop them with a syntax
// error before this message could be shown
const { engines } = require('../../package.json')

// The oldest version in package.json, like 22.13.0 in ">=22.13.0"
const minimum = engines.node
  .match(/(\d+)\.(\d+)\.(\d+)/)
  .slice(1)
  .map(Number)

const isOlder = ({ version }) => {
  const parts = String(version).replace(/^v/, '').split('.').map(Number)
  for (let index = 0; index < minimum.length; index++) {
    const part = parts[index] || 0
    if (part !== minimum[index]) return part < minimum[index]
  }
  return false
}

/*
  What to tell someone whose Node.js is too old for ai-renamer 2, with how
  to update it or keep using version 1. Nothing when the version is fine
*/
const readNodeVersionMessage = ({ version }) => {
  if (!isOlder({ version })) return null

  const needed = minimum.join('.')
  return [
    `🔴 ai-renamer 2 needs Node.js ${needed} or newer, you have ${version}`,
    'Update Node.js from https://nodejs.org, or keep using the old version with: npx ai-renamer@1 /path'
  ].join('\n')
}

module.exports = readNodeVersionMessage
