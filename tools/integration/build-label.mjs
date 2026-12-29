import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

export const build='v'+JSON.parse(readFileSync(new URL('../../package.json',import.meta.url),'utf8')).version;

// Both the original pacing candidate and the integrated landscapes use the
// patched editor. Keep the two stock builds available as comparison inputs.
export function hasAdaptivePacer(label){
  if(label==='v0.10.0-rc.2'||label==='v0.11.0-rc.1')return false;
  assert.ok(['v0.10.0-rc.3','v0.11.0-rc.2',build].includes(label),'Unsupported build: '+label);
  return true;
}
