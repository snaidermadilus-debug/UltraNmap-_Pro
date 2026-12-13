import 'dotenv/config';
import express, { Request, Response, NextFunction } from 'express';
import { execSync, execFileSync } from 'child_process';
import http from 'http';
import os from 'os';
import crypto from 'crypto';
import path from 'path';
import fs from 'fs/promises';
import fsSync from 'fs';
import { fileURLToPath } from 'url';
import { readDb, updateDb, appendLog } from './src/db/db.js';
import { runScan, cancelScan, processQueue, validateTarget, validateCustomPorts, buildNmapArgs, isRoot, shutdownActiveScans } from './src/scanner/scanner.js';
import { resolveOutputPath, JOB_ID_REGEX } from './src/scanner/utils.js';
import { ALLOWED_PROFILES, ALLOWED_SPEEDS } from './src/types/scan.js';

// The mock nmap returns fabricated hosts, so it must never be enabled implicitly.
// It is only appended to the end of PATH (a real nmap always wins) when explicitly requested in development.
const fixturesBin = path.resolve('tests/fixtures/bin');
if (process.env.ULTRA_USE_MOCK_NMAP === '1') {
  const pathEntries = (process.env.PATH || '').split(path.delimiter);
  if (!pathEntries.includes(fixturesBin)) {
    process.env.PATH = [...pathEntries.filter(Boolean), fixturesBin].join(path.delimiter);
  }
}

function asyncHandler(fn: (req: Request, res: Response, next: NextFunction) => Promise<any>) {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

function getCliArg(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  if (idx !== -1 && idx + 1 < process.argv.length) {
    return process.argv[idx + 1];
  }
  const prefix = `${flag}=`;
  const eqArg = process.argv.find((a) => a.startsWith(prefix));
  return eqArg ? eqArg.slice(prefix.length) : undefined;
}

function isNmapProcess(pid: number): boolean {
  try {
    const cmdline = fsSync.readFileSync(`/proc/${pid}/cmdline`, 'utf-8');
    return /(^|\/)nmap\0/.test(cmdline) || cmdline.includes('fixtures/bin/nmap');
  } catch {
    return false;
  }
}

function killOrphanScan(pid: unknown) {
  if (typeof pid !== 'number' || !Number.isInteger(pid) || pid <= 1) return;
  if (!isNmapProcess(pid)) return;
  try {
    process.kill(-pid, 'SIGKILL');
  } catch {
    try {
      process.kill(pid, 'SIGKILL');
    } catch {}
  }
}

function netmaskToPrefix(netmask: string): number {
  if (!netmask || typeof netmask !== 'string') return 24;
  const parts = netmask.split('.').map(Number);
  if (parts.length !== 4 || parts.some((p) => Number.isNaN(p) || p < 0 || p > 255)) return 24;

  let count = 0;
  for (const n of parts) {
    const bin = (n >>> 0).toString(2);
    for (const char of bin) {
      if (char === '1') count++;
    }
  }
  return count >= 0 && count <= 32 ? count : 24;
}

function prefixToNetmask(prefix: number): string {
  if (prefix < 0 || prefix > 32) return '255.255.255.0';
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  return [
    (mask >>> 24) & 0xff,
    (mask >>> 16) & 0xff,
    (mask >>> 8) & 0xff,
    mask & 0xff
  ].join('.');
}

function calculateCidr(ip: string | null, prefixOrNetmask: string | number): string | null {
  if (!ip || typeof ip !== 'string') return null;
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((p) => Number.isNaN(p) || p < 0 || p > 255)) return null;
  if (ip.startsWith('127.')) return null;

  let prefix = 24;
  if (typeof prefixOrNetmask === 'number') {
    prefix = prefixOrNetmask;
  } else if (typeof prefixOrNetmask === 'string') {
    prefix = netmaskToPrefix(prefixOrNetmask);
  }

  if (prefix < 0 || prefix > 32) return null;

  const maskNum = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  const ipNum = (((parts[0] << 24) >>> 0) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0;
  const netNum = (ipNum & maskNum) >>> 0;

  const netParts = [
    (netNum >>> 24) & 0xff,
    (netNum >>> 16) & 0xff,
    (netNum >>> 8) & 0xff,
    netNum & 0xff
  ];

  return `${netParts.join('.')}/${prefix}`;
}

export function getLocalNetworkInfo() {
  let ip: string | null = null;
  let interfaceName: string | null = null;
  let cidr: string | null = null;
  let gateway: string | null = null;
  let netmask: string | null = null;

  try {
    let routeOutput = '';
    try {
      routeOutput = execSync('ip -j route show default 2>/dev/null || ip route show default 2>/dev/null', { timeout: 2000 }).toString();
    } catch {}

    let defaultIfaceName: string | null = null;
    if (routeOutput.trim().startsWith('[')) {
      const routeJson = JSON.parse(routeOutput);
      defaultIfaceName = routeJson?.[0]?.dev || null;
      if (routeJson?.[0]?.gateway) {
        gateway = routeJson[0].gateway;
      }
    } else if (routeOutput) {
      const match = routeOutput.match(/default\s+via\s+([0-9.]+)\s+dev\s+([^\s]+)/i);
      if (match) {
        gateway = match[1];
        defaultIfaceName = match[2];
      }
    }

    let addrOutput = '';
    try {
      addrOutput = execSync('ip -j addr show 2>/dev/null || ip addr show 2>/dev/null', { timeout: 2000 }).toString();
    } catch {}

    if (addrOutput.trim().startsWith('[')) {
      const addrJson = JSON.parse(addrOutput);
      const targetIface = defaultIfaceName
        ? addrJson.find((i: any) => i.ifname === defaultIfaceName)
        : null;

      if (targetIface && targetIface.addr_info) {
        const v4 = targetIface.addr_info.find((a: any) => a.family === 'inet' && !a.local.startsWith('127.'));
        if (v4 && v4.local) {
          ip = v4.local;
          interfaceName = targetIface.ifname;
          const prefix = v4.prefixlen ?? 24;
          netmask = prefixToNetmask(prefix);
          cidr = calculateCidr(ip, prefix);
        }
      }

      if (!ip) {
        for (const iface of addrJson) {
          if (iface.ifname !== 'lo' && iface.addr_info) {
            const v4 = iface.addr_info.find((a: any) => a.family === 'inet' && !a.local.startsWith('127.'));
            if (v4 && v4.local) {
              ip = v4.local;
              interfaceName = iface.ifname;
              const prefix = v4.prefixlen ?? 24;
              netmask = prefixToNetmask(prefix);
              cidr = calculateCidr(ip, prefix);
              break;
            }
          }
        }
      }
    } else if (addrOutput) {
      const matches = Array.from(addrOutput.matchAll(/inet\s+([0-9.]+)\/([0-9]+).+?dev\s+([^\s]+)/g));
      for (const m of matches) {
        const candidateIp = m[1];
        const prefix = Number(m[2]);
        const ifName = m[3];
        if (!candidateIp.startsWith('127.')) {
          ip = candidateIp;
          interfaceName = ifName;
          netmask = prefixToNetmask(prefix);
          cidr = calculateCidr(ip, prefix);
          break;
        }
      }
    }
  } catch {}

  // Cross-platform fallback via os.networkInterfaces() (Android/Termux non-root, macOS, Windows)
  if (!ip) {
    try {
      const ifaces = os.networkInterfaces();
      for (const [ifName, entries] of Object.entries(ifaces)) {
        if (!entries || ifName === 'lo') continue;
        for (const entry of entries) {
          if (entry.family === 'IPv4' && !entry.internal && entry.address && !entry.address.startsWith('127.')) {
            ip = entry.address;
            interfaceName = ifName;
            netmask = entry.netmask || '255.255.255.0';
            cidr = calculateCidr(ip, netmask);
            break;
          }
        }
        if (ip) break;
      }
    } catch {}
  }

  return {
    ip: ip || null,
    interface: interfaceName || null,
    cidr: cidr || null,
    gateway: gateway || null,
    netmask: netmask || null,
    isRoot
  };
}

function getNmapStatus(): { installed: boolean; version: string } {
  try {
    const versionOutput = execFileSync('nmap', ['--version'], {
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 2000
    }).toString();
    return {
      installed: true,
      version: versionOutput.split('\n')[0].trim() || 'Instalado'
    };
  } catch {
    return {
      installed: false,
      version: 'Não instalado'
    };
  }
}

export async function startServer() {
  const PORT_RAW = getCliArg('--port') || process.env.PORT || '3000';
  const PORT = Number(PORT_RAW);
  if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) {
    console.error(`[ERRO DE CONFIGURAÇÃO] Porta inválida: '${PORT_RAW}'. Informe um número entre 1 e 65535.`);
    process.exit(1);
  }

  // Default HOST to loopback 127.0.0.1 so server is never accidentally exposed on external interfaces
  const HOST = (getCliArg('--host') || process.env.HOST || '127.0.0.1').trim();
  const apiToken = (process.env.ULTRA_API_TOKEN || '').trim();
  const allowInsecureBind = process.env.ALLOW_INSECURE_BIND === '1';

  const isLocalHost = HOST === '127.0.0.1' || HOST === 'localhost' || HOST === '::1';
  if (!isLocalHost && !apiToken && !allowInsecureBind) {
    console.error(`[ERRO DE SEGURANÇA] Tentativa de escuta na interface externa '${HOST}' sem ULTRA_API_TOKEN configurado.`);
    console.error(`Para proteger o servidor, configure ULTRA_API_TOKEN ou use HOST=127.0.0.1. Para autorizar explicitamente em laboratório privado sem token, defina ALLOW_INSECURE_BIND=1.`);
    process.exit(1);
  }

  let orphanCount = 0;
  await updateDb((db) => {
    if (Array.isArray(db.jobs)) {
      db.jobs.forEach((job) => {
        if (job.webProbePending) {
          delete job.webProbePending;
        }
        if (job.status === 'running' || job.status === 'queued') {
          if (job.status === 'running') killOrphanScan(job.pid);
          job.status = 'failed';
          job.stderr = 'Servidor foi reiniciado durante a execução do scan.';
          job.end_time = new Date().toISOString();
          orphanCount++;
        }
      });
    }
  });

  if (orphanCount > 0) {
    await appendLog('WARN', `${orphanCount} auditoria(s) interrompida(s) por reinicialização do servidor foram finalizadas como failed.`);
  }
  await appendLog('INFO', `Servidor Ultra Nmap Pro iniciado em http://${HOST}:${PORT} (${apiToken ? 'API protegida por token' : 'modo local/sem token'}).`);

  processQueue().catch(console.error);

  const app = express();
  app.use(express.json({ limit: '1mb' }));

  // JSON Body Parse Error Handler
  app.use((err: any, _req: Request, res: Response, next: NextFunction) => {
    if (err instanceof SyntaxError && 'body' in err) {
      return res.status(400).json({ success: false, error: 'Payload JSON malformado na requisição.' });
    }
    next(err);
  });

  // Optional API Token Verification Middleware
  app.use('/api', (req, res, next) => {
    if (apiToken) {
      const authHeader = req.headers['authorization'];
      const tokenHeader = req.headers['x-api-token'];
      const bearerToken = authHeader && authHeader.startsWith('Bearer ') ? authHeader.substring(7) : null;
      const providedToken = (tokenHeader && typeof tokenHeader === 'string') ? tokenHeader : bearerToken;

      if (!providedToken) {
        return res.status(401).json({ success: false, error: 'Acesso não autorizado: Token de API não fornecido.' });
      }

      const bufProvided = Buffer.from(providedToken);
      const bufExpected = Buffer.from(apiToken);
      if (bufProvided.length !== bufExpected.length || !crypto.timingSafeEqual(bufProvided, bufExpected)) {
        return res.status(401).json({ success: false, error: 'Acesso não autorizado: Token de API inválido.' });
      }
    }
    next();
  });

  app.get('/api/status', (_req, res) => {
    const nmap = getNmapStatus();
    res.json({
      success: true,
      data: {
        server: 'online',
        nmap: nmap.installed ? 'online' : 'offline',
        nmapVersion: nmap.version,
        isRoot
      }
    });
  });

  app.get('/api/system/environment', (_req, res) => {
    const nmap = getNmapStatus();
    const netInfo = getLocalNetworkInfo();

    res.json({
      success: true,
      data: {
        platform: process.platform,
        hostname: os.hostname(),
        nodeVersion: process.version,
        nmapInstalled: nmap.installed,
        nmapVersion: nmap.version,
        localNetwork: netInfo,
        executionMode: 'local',
        isRoot
      }
    });
  });

  app.get('/api/network', (_req, res) => {
    try {
      const netInfo = getLocalNetworkInfo();
      res.json({ success: true, data: netInfo });
    } catch (e: any) {
      res.status(500).json({ success: false, error: e?.message || 'Falha ao detectar rede local.' });
    }
  });

  app.post('/api/network/scan', asyncHandler(async (req, res) => {
    if (req.body && (typeof req.body !== 'object' || Array.isArray(req.body))) {
      return res.status(400).json({ success: false, error: 'Payload do body inválido.' });
    }

    if (!getNmapStatus().installed) {
      await appendLog('WARN', 'Solicitação de varredura de rede bloqueada: binário nmap não instalado.');
      return res.status(503).json({
        success: false,
        error: 'Binário Nmap não está instalado ou acessível no servidor. Instale o Nmap para executar descobertas de rede.'
      });
    }

    const netInfo = getLocalNetworkInfo();
    let targetCidr = (req.body && typeof req.body.cidr === 'string') ? req.body.cidr.trim() : null;

    if (!targetCidr && netInfo.cidr) {
      targetCidr = netInfo.cidr;
    }

    if (!targetCidr || !validateTarget(targetCidr)) {
      return res.status(400).json({
        success: false,
        error: 'Não foi possível detectar a rede local. Informe um CIDR válido (ex: 192.168.1.0/24).'
      });
    }

    const id = crypto.randomUUID();
    await updateDb((db) => {
      db.jobs.push({
        id,
        target: targetCidr!,
        type: 'discovery',
        status: 'queued',
        queued_at: new Date().toISOString(),
        start_time: null,
        end_time: null
      });
    });

    await appendLog('INFO', `Varredura de rede agendada (${id.slice(0, 8)}): ${targetCidr}`);
    runScan(id, targetCidr, 'discovery').catch(console.error);

    res.json({ success: true, data: { id, target: targetCidr } });
  }));

  app.post('/api/scans/preview', (req, res) => {
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
      return res.status(400).json({ success: false, error: 'Payload do body inválido.' });
    }

    const { target, type, speed, customPorts } = req.body;
    if (!target || typeof target !== 'string' || !target.trim()) {
      return res.status(400).json({ success: false, error: 'Alvo é obrigatório para a pré-visualização.' });
    }

    const t = target.trim();
    if (!validateTarget(t)) {
      return res.status(400).json({ success: false, error: 'Endereço de alvo inválido.' });
    }

    const profile = type && typeof type === 'string' && (ALLOWED_PROFILES as readonly string[]).includes(type) ? type : 'fast';
    const isStealthProfile = profile === 'stealth' || profile === 'stealth_evasion' || profile === 'acl_bypass_fin';
    const defaultTiming = isStealthProfile ? 'T2' : (profile === 'xmas_stealth' ? 'T3' : 'T4');
    const timing = speed && typeof speed === 'string' && (ALLOWED_SPEEDS as readonly string[]).includes(speed) ? speed : defaultTiming;
    if (customPorts !== undefined && customPorts !== null && (typeof customPorts !== 'string' || !validateCustomPorts(customPorts))) {
      return res.status(400).json({
        success: false,
        error: 'Formato de portas customizadas inválido (use portas entre 1 e 65535, ex: 80,443 ou 1-1000).'
      });
    }
    const validPorts = typeof customPorts === 'string' && customPorts.trim() ? customPorts.trim() : undefined;

    const args = buildNmapArgs(profile, t, timing, validPorts);
    const command = `nmap ${args.join(' ')}`;
    res.json({ success: true, data: { command } });
  });

  app.post('/api/scans', asyncHandler(async (req, res) => {
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
      return res.status(400).json({ success: false, error: 'Payload do body inválido.' });
    }

    if (!getNmapStatus().installed) {
      await appendLog('WARN', 'Solicitação de auditoria bloqueada: binário nmap não instalado.');
      return res.status(503).json({
        success: false,
        error: 'Binário Nmap não está instalado ou acessível no servidor. Instale o Nmap para executar auditorias.'
      });
    }

    const { target, type, speed, customPorts } = req.body;

    if (!target || typeof target !== 'string' || !type || typeof type !== 'string') {
      return res.status(400).json({ success: false, error: 'Alvo e perfil de scan são obrigatórios.' });
    }

    const cleanTarget = target.trim();
    if (!validateTarget(cleanTarget)) {
      return res.status(400).json({
        success: false,
        error: 'Endereço de alvo inválido. Use um IPv4, CIDR ou Hostname válido sem opções do Nmap.'
      });
    }

    if (!(ALLOWED_PROFILES as readonly string[]).includes(type)) {
      return res.status(400).json({ success: false, error: 'Perfil de scan inválido.' });
    }

    if (speed && (typeof speed !== 'string' || !(ALLOWED_SPEEDS as readonly string[]).includes(speed))) {
      return res.status(400).json({ success: false, error: 'Velocidade de timing inválida (T2 a T5).' });
    }

    if (customPorts && (typeof customPorts !== 'string' || !validateCustomPorts(customPorts))) {
      return res.status(400).json({
        success: false,
        error: 'Formato de portas customizadas inválido (use portas entre 1 e 65535, ex: 80,443 ou 1-1000).'
      });
    }

    const id = crypto.randomUUID();
    const isStealthProfile = type === 'stealth' || type === 'stealth_evasion' || type === 'acl_bypass_fin';
    const defaultSpeed = isStealthProfile ? 'T2' : (type === 'xmas_stealth' ? 'T3' : 'T4');
    const finalSpeed = speed || defaultSpeed;
    const finalCustomPorts = customPorts ? customPorts.trim() : null;

    await updateDb((db) => {
      db.jobs.push({
        id,
        target: cleanTarget,
        type,
        speed: finalSpeed,
        customPorts: finalCustomPorts,
        status: 'queued',
        queued_at: new Date().toISOString(),
        start_time: null,
        end_time: null
      });
    });

    await appendLog('INFO', `Scan agendado (${id.slice(0, 8)}): alvo=${cleanTarget}, perfil=${type}, timing=${finalSpeed}.`);
    runScan(id, cleanTarget, type, finalSpeed, finalCustomPorts || undefined).catch(console.error);

    res.json({ success: true, data: { id } });
  }));

  app.get('/api/scans/:id/raw', asyncHandler(async (req, res) => {
    const rawId = req.params.id;
    if (!rawId || !JOB_ID_REGEX.test(rawId)) {
      return res.status(400).json({ success: false, error: 'ID de scan inválido.' });
    }

    const db = await readDb();
    const job = db.jobs.find((j) => j.id === rawId);
    if (!job) {
      return res.status(404).json({ success: false, error: 'Job não encontrado.' });
    }

    const safePath = resolveOutputPath(job.id);
    if (!safePath) {
      return res.status(400).json({ success: false, error: 'Caminho de saída inválido.' });
    }

    try {
      const rawContent = await fs.readFile(safePath, 'utf-8');
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      return res.send(rawContent);
    } catch {
      return res.status(404).json({ success: false, error: 'Arquivo de saída XML não encontrado.' });
    }
  }));

  app.get('/api/scans/:id', asyncHandler(async (req, res) => {
    const rawId = req.params.id;
    if (!rawId || !JOB_ID_REGEX.test(rawId)) {
      return res.status(400).json({ success: false, error: 'ID de scan inválido.' });
    }

    const db = await readDb();
    const job = db.jobs.find((j) => j.id === rawId);
    if (!job) return res.status(404).json({ success: false, error: 'Job não encontrado.' });

    res.json({
      success: true,
      data: {
        ...job,
        parsedData: job.parsedData || [],
        webResults: job.webResults || []
      }
    });
  }));

  app.delete('/api/scans/:id', asyncHandler(async (req, res) => {
    const rawId = req.params.id;
    if (!rawId || !JOB_ID_REGEX.test(rawId)) {
      return res.status(400).json({ success: false, error: 'ID de scan inválido.' });
    }

    let deleteError: { status: number; message: string } | null = null;
    await updateDb((database) => {
      const job = database.jobs.find((j) => j.id === rawId);
      if (!job) {
        deleteError = { status: 404, message: 'Job não encontrado.' };
        return;
      }
      if (job.status === 'running' || job.status === 'queued') {
        deleteError = { status: 400, message: 'Não é possível excluir auditorias ativas ou na fila.' };
        return;
      }
      database.jobs = database.jobs.filter((j) => j.id !== rawId);
    });

    if (deleteError) {
      const err = deleteError as { status: number; message: string };
      return res.status(err.status).json({ success: false, error: err.message });
    }

    res.json({ success: true });
  }));

  app.delete('/api/history', asyncHandler(async (_req, res) => {
    let removedCount = 0;
    await updateDb((database) => {
      const activeJobs = database.jobs.filter((j) => j.status === 'running' || j.status === 'queued');
      removedCount = database.jobs.length - activeJobs.length;
      database.jobs = activeJobs;
    });

    await appendLog('INFO', `Histórico limpo (${removedCount} registro(s) removido(s)).`);
    res.json({ success: true, removedCount });
  }));

  app.post('/api/scans/:id/cancel', asyncHandler(async (req, res) => {
    const rawId = req.params.id;
    if (!rawId || !JOB_ID_REGEX.test(rawId)) {
      return res.status(400).json({ success: false, error: 'ID de scan inválido.' });
    }

    const db = await readDb();
    const job = db.jobs.find((j) => j.id === rawId);
    if (!job) {
      return res.status(404).json({ success: false, error: 'Job não encontrado.' });
    }
    if (job.status !== 'running' && job.status !== 'queued') {
      return res.status(400).json({ success: false, error: 'Somente auditorias ativas ou na fila podem ser canceladas.' });
    }

    const cancelled = await cancelScan(rawId);
    if (!cancelled) {
      return res.status(400).json({ success: false, error: 'A auditoria já foi finalizada antes do cancelamento.' });
    }
    res.json({ success: true });
  }));

  app.get('/api/history', asyncHandler(async (_req, res) => {
    const db = await readDb();
    const sorted = [...db.jobs].sort((a, b) => {
      const timeA = new Date(a.queued_at || a.start_time || 0).getTime();
      const timeB = new Date(b.queued_at || b.start_time || 0).getTime();
      return timeB - timeA;
    });
    res.json({ success: true, data: sorted });
  }));

  app.get('/api/logs', asyncHandler(async (_req, res) => {
    const db = await readDb();
    res.json({ success: true, data: db.logs || [] });
  }));

  // Catch-all 404 for undefined /api routes
  app.all('/api/*', (req, res) => {
    res.status(404).json({
      success: false,
      error: `Endpoint da API não encontrado: ${req.method} ${req.path}`
    });
  });

  // Global error handler for /api
  app.use('/api', (err: any, _req: Request, res: Response, next: NextFunction) => {
    console.error('[API Error]', err);
    if (res.headersSent) return next(err);
    res.status(err.status || 500).json({
      success: false,
      error: err.message || 'Erro interno no servidor de auditoria.'
    });
  });

  const server = http.createServer(app);

  if (process.env.NODE_ENV === 'production') {
    const distIndex = path.resolve('dist/index.html');
    try {
      await fs.access(distIndex);
    } catch {
      console.error('Rode npm run build antes de npm start');
      process.exit(1);
    }

    app.use(express.static(path.resolve('dist')));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api')) return next();
      res.sendFile(distIndex);
    });
  } else {
    try {
      const { createServer: createViteServer } = await import('vite');
      const hmrDisabled = process.env.DISABLE_HMR === 'true';
      const vite = await createViteServer({
        server: {
          middlewareMode: true,
          hmr: hmrDisabled ? false : { server }
        },
        appType: 'spa'
      });
      app.use(vite.middlewares);
    } catch (e) {
      console.warn('Vite dev middleware initialization skipped, serving dist:', e);
      app.use(express.static(path.resolve('dist')));
      app.get('*', (req, res, next) => {
        if (req.path.startsWith('/api')) return next();
        res.sendFile(path.resolve('dist/index.html'));
      });
    }
  }

  server.listen(PORT, HOST, () => {
    console.log(`Server running at http://${HOST}:${PORT}`);
  });

  server.on('error', (err: NodeJS.ErrnoException) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`[ERRO DE INICIALIZAÇÃO] Porta ${PORT} já está em uso em ${HOST}.`);
    } else if (err.code === 'EACCES') {
      console.error(`[ERRO DE INICIALIZAÇÃO] Sem permissão para escutar na porta ${PORT}. Use uma porta >= 1024.`);
    } else {
      console.error('[ERRO NO SERVIDOR HTTP]', err);
    }
    process.exit(1);
  });

  let shuttingDown = false;
  const gracefulShutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[SHUTDOWN] Recebido sinal ${signal}, encerrando processos ativos...`);
    await shutdownActiveScans().catch(console.error);
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 2000).unref();
  };

  process.once('SIGINT', () => { gracefulShutdown('SIGINT'); });
  process.once('SIGTERM', () => { gracefulShutdown('SIGTERM'); });
}

const currentFile = fileURLToPath(import.meta.url);
const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(currentFile);
if (isDirectRun) {
  startServer().catch(console.error);
}
