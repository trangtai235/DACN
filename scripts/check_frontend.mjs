import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
const walk=dir=>fs.readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(path.join(dir,e.name)):[path.join(dir,e.name)]);
// Include static imports, re-exports and lazy imports such as import('./core/demo.js').
const relativeImport = /(?:\bfrom\s*|\bimport\s*(?:\(\s*)?)['"](\.\.?\/[^'"]+)['"]/g;

function checkModules(root) {
  const modules = new Map();
  for (const file of walk(root).filter(f => f.endsWith('.js'))) {
    const result = spawnSync(process.execPath, ['--check', file], {encoding: 'utf8'});
    if (result.error) throw result.error;
    if (result.status !== 0) throw new Error(result.stderr || 'Syntax check failed: ' + file);
    const imports = [];
    for (const [, specifier] of fs.readFileSync(file, 'utf8').matchAll(relativeImport)) {
      const target = path.resolve(path.dirname(file), specifier.split(/[?#]/)[0]);
      if (!fs.existsSync(target)) throw new Error('Missing module: ' + file + ' -> ' + specifier);
      imports.push(target);
    }
    modules.set(path.resolve(file), imports);
  }

  const entry = path.resolve(root, 'app.js');
  if (!modules.has(entry)) throw new Error('Missing entry point: ' + entry);
  const reachable = new Set([entry]);
  for (const file of reachable) {
    for (const target of modules.get(file) ?? []) reachable.add(target);
  }
  const unused = [...modules.keys()].filter(file => !reachable.has(file));
  if (unused.length) throw new Error('Modules unreachable from ' + entry + ':\n' + unused.join('\n'));
  return modules.size;
}

const checked = checkModules('frontend/src') + checkModules('dist/assets');
console.log('Verified syntax, relative imports and reachability for ' + checked + ' source/build modules.');
