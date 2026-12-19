import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isLocalRequest, twinDesktop } from '../src/integrations/twin/twin-desktop.js';

const req = (remoteAddress, fwd) => ({ socket: { remoteAddress }, headers: fwd ? { 'x-forwarded-for': fwd } : {} });

test('twin launch is only allowed from this computer', () => {
  assert.equal(isLocalRequest(req('127.0.0.1')), true);
  assert.equal(isLocalRequest(req('::1')), true);
  assert.equal(isLocalRequest(req('::ffff:127.0.0.1')), true);
  assert.equal(isLocalRequest(req('192.168.1.20')), false);
  assert.equal(isLocalRequest(req('127.0.0.1', '192.168.1.20')), false, 'a LAN client behind a local proxy is refused');
});

test('twin launch reports a missing build instead of starting anything', async () => {
  const d = twinDesktop('C:/does/not/exist/FlowGuardTwin.exe', { platform: 'linux' });
  assert.equal(d.available(), false);
  assert.deepEqual(await d.launch(), { launched: false, running: false, reason: 'not-built' });
});
