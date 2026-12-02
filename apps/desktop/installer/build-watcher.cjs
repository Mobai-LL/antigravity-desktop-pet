const { execFileSync } = require('node:child_process');
const { mkdirSync } = require('node:fs');
const path = require('node:path');

const outputDir = path.resolve(__dirname, '../dist');
const compiler = path.join(process.env.SystemRoot || 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');

mkdirSync(outputDir, { recursive: true });
execFileSync(compiler, [
  '/nologo',
  '/target:winexe',
  '/optimize+',
  '/reference:System.Web.Extensions.dll',
  `/out:${path.join(outputDir, 'AntigravityPetWatcher.exe')}`,
  path.join(__dirname, 'AntigravityWatcher.cs')
], { stdio: 'inherit', windowsHide: true });
