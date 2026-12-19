#!/usr/bin/env node
/* Builds the single-file web preview: inlines engine.js into app.template.html -> index.html.
 * Usage: node build-preview.js            (writes web-preview/index.html)
 *        node build-preview.js --placeholder  (also copies it to ../WebGLBuild/index.html until the Unity build exists)
 */
'use strict';
const fs = require('fs'), path = require('path');
const dir = __dirname;
const tpl = fs.readFileSync(path.join(dir, 'app.template.html'), 'utf8');
const eng = fs.readFileSync(path.join(dir, 'engine.js'), 'utf8');
if (!tpl.includes('/*__ENGINE__*/')) throw new Error('placeholder missing');
const out = tpl.replace('/*__ENGINE__*/', () => eng);
fs.writeFileSync(path.join(dir, 'index.html'), out);
console.log('wrote index.html (' + Math.round(out.length / 1024) + ' KB)');
if (process.argv.includes('--placeholder')) {
  const wb = path.join(dir, '..', 'WebGLBuild');
  fs.mkdirSync(wb, { recursive: true });
  if (fs.existsSync(path.join(wb, 'Build'))) { console.log('WebGLBuild already contains a Unity build: not overwritten'); }
  else {
    fs.writeFileSync(path.join(wb, 'index.html'), out);
    fs.writeFileSync(path.join(wb, 'PLACEHOLDER-web-preview.txt'),
      'This folder currently holds the three.js web preview (same engine, same postMessage protocol).\n' +
      'FlowGuard > Build WebGL to WebGLBuild in Unity will replace index.html with the real Unity build.\n' +
      'Delete this file after the first Unity build.\n');
    console.log('copied to WebGLBuild/index.html (placeholder)');
  }
}
