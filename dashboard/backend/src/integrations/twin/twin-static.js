// Static serving of the Unity WebGL build at /twin.
// Default Unity settings (Gzip + Decompression Fallback, *.unityweb) need no special headers. Pre-compressed
// builds (*.br / *.gz without fallback) need Content-Encoding plus the inner content type. Always
// Cache-Control: no-cache so the newest build is picked up during development. No COOP/COEP (no threads).
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';

/** Content-Type of the file inside a .br / .gz / .unityweb wrapper (null = let express decide). */
export function innerContentType(file) {
  const f = file.replace(/\.(br|gz|unityweb)$/, '');
  if (f.endsWith('.wasm')) return 'application/wasm';
  if (f.endsWith('.js')) return 'application/javascript';
  if (f.endsWith('.data')) return 'application/octet-stream';
  if (f.endsWith('.json')) return 'application/json';
  return null;
}

export function setUnityHeaders(res, file) {
  if (file.endsWith('.br')) res.setHeader('Content-Encoding', 'br');
  else if (file.endsWith('.gz')) res.setHeader('Content-Encoding', 'gzip');
  const t = innerContentType(file);
  if (t) res.setHeader('Content-Type', t);
  res.setHeader('Cache-Control', 'no-cache');
}

/** @param {string} dir absolute path of the WebGL build */
export function twinBuild(dir) {
  return {
    dir,
    available: () => fs.existsSync(path.join(dir, 'index.html')),
    /** 'unity' when a Unity WebGL build (Build/ folder) is present, 'preview' for the three.js stand-in, null when empty. */
    kind: () => (fs.existsSync(path.join(dir, 'Build')) ? 'unity' : fs.existsSync(path.join(dir, 'index.html')) ? 'preview' : null),
  };
}

/**
 * Express middleware for /twin: 404 TWIN_NOT_BUILT (JSON) until a build exists, then static files.
 * @param {ReturnType<typeof twinBuild>} build
 */
export function twinStaticRouter(build) {
  const router = express.Router();
  router.use((_req, res, next) => {
    if (!build.available()) return res.status(404).json({ error: 'TWIN_NOT_BUILT', message: `No Unity WebGL build at ${build.dir}` });
    next();
  });
  router.use(express.static(build.dir, { setHeaders: setUnityHeaders }));
  return router;
}
