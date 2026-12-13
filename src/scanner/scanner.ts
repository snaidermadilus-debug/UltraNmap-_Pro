import { spawn, execFileSync, ChildProcess } from 'child_process';
import fs from 'fs/promises';
import { readDb, updateDb, appendLog } from '../db/db.js';
import { parseNmapXML } from './parser.js';
import { probeWebBatch } from './webProbe.js';
import { resolveOutputPath, getOutputsDir } from './utils.js';
import type { ParsedHost, WebProbeResult } from '../types/scan.js';

const activeProcesses = new Map<string, ChildProcess>();
const cancelledJobs = new Set<string>();
const MAX_CONCURRENT_SCANS = 2;
let isQueueProcessing = false;
let needsRerun = false;

let cachedRawSocketSupport: boolean | null = null;

export function canUseRawSockets(): boolean {
  if (typeof process !== 'undefined' && process.env.FORCE_NON_ROOT === '1') return false;
  if (typeof process.getuid !== 'function' || process.getuid() !== 0) return false;
  if (cachedRawSocketSupport !== null) return cachedRawSocketSupport;

  try {
    execFileSync('nmap', ['--privileged', '-sS', '127.0.0.1', '-p', '80', '--max-retries', '0', '--host-timeout', '400ms'], {
      stdio: 'ignore',
      timeout: 1500
    });
    cachedRawSocketSupport = true;
  } catch {
    cachedRawSocketSupport = false;
  }
  return cachedRawSocketSupport;
}

export const isRoot = canUseRawSockets();

async function killProcessGroupGraceful(proc: ChildProcess): Promise<void> {
  const pid = proc.pid;
  if (!pid) return;

  try {
    process.kill(-pid, 'SIGTERM');
  } catch {
    try {
      proc.kill('SIGTERM');
    } catch {}
  }

  await new Promise((r) => setTimeout(r, 300));

  try {
    process.kill(pid, 0);
    try {
      process.kill(-pid, 'SIGKILL');
    } catch {
      try {
        proc.kill('SIGKILL');
      } catch {}
    }
  } catch {
    // Process already exited cleanly
  }
}

export function validateTarget(target: string): boolean {
  if (!target || typeof target !== 'string') return false;
  const clean = target.trim();
  if (!clean || clean.startsWith('-') || clean.length > 253) return false;

  // Check IPv4 or IPv4 CIDR
  const cidrMatch = clean.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})(?:\/(\d{1,2}))?$/);
  if (cidrMatch) {
    const [, o1, o2, o3, o4, prefixStr] = cidrMatch;
    if ([o1, o2, o3, o4].some((o) => o.length > 1 && o.startsWith('0'))) return false;
    const octets = [Number(o1), Number(o2), Number(o3), Number(o4)];
    if (octets.some((o) => Number.isNaN(o) || o < 0 || o > 255)) return false;

    // Reject unspecified 0.0.0.0 or global broadcast 255.255.255.255
    if (octets.every((o) => o === 0) || octets.every((o) => o === 255)) return false;

    if (prefixStr !== undefined) {
      const prefix = Number(prefixStr);
      // Reject /0 (entire IPv4 space)
      if (Number.isNaN(prefix) || prefix < 1 || prefix > 32) return false;
    }
    return true;
  }

  // Hostname validation: reject double dots, leading/trailing dots, starting/ending hyphens in labels
  if (clean.includes('..') || clean.startsWith('.') || clean.endsWith('.')) return false;

  const labels = clean.split('.');
  for (const label of labels) {
    if (!label || label.startsWith('-') || label.endsWith('-') || label.length > 63) {
      return false;
    }
  }

  const hostnameMatch = /^(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)*[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?$/;
  return hostnameMatch.test(clean);
}

export function validateCustomPorts(customPorts?: string): boolean {
  if (!customPorts || typeof customPorts !== 'string') return true;
  const clean = customPorts.trim();
  if (!clean) return true;

  if (clean.length > 2000) return false;

  const regex = /^[0-9]+(-[0-9]+)?(,[0-9]+(-[0-9]+)?)*$/;
  if (!regex.test(clean)) return false;

  const parts = clean.split(',');
  if (parts.length > 500) return false;

  for (const part of parts) {
    if (part.includes('-')) {
      const [startStr, endStr] = part.split('-').map(Number);
      if (Number.isNaN(startStr) || Number.isNaN(endStr) || startStr < 1 || endStr > 65535 || startStr > endStr) {
        return false;
      }
    } else {
      const p = Number(part);
      if (Number.isNaN(p) || p < 1 || p > 65535) return false;
    }
  }

  return true;
}

export function buildNmapArgs(type: string, target: string, speed?: string, customPorts?: string): string[] {
  let args: string[] = [];
  const cleanTarget = target.trim();
  const timing = speed && ['T2', 'T3', 'T4', 'T5'].includes(speed.toUpperCase())
    ? `-${speed.toUpperCase()}`
    : ((type === 'stealth' || type === 'stealth_evasion' || type === 'acl_bypass_fin') ? '-T2' : (type === 'xmas_stealth' ? '-T3' : '-T4'));

  const forceNonRoot = typeof process !== 'undefined' && process.env.FORCE_NON_ROOT === '1';
  const effectiveIsRoot = isRoot && !forceNonRoot;

  switch (type) {
    case 'discovery':
      if (!effectiveIsRoot) {
        args = ['-sn', '-PS21,22,23,80,443,445,554,8080', cleanTarget];
      } else {
        args = ['-sn', cleanTarget];
      }
      break;
    case 'aggressive':
      args = ['-Pn', timing, '-A', cleanTarget];
      break;
    case 'vuln':
      args = ['-Pn', timing, '-sV', '--script', 'vuln', cleanTarget];
      break;
    case 'scripts':
      args = ['-Pn', timing, '-sC', cleanTarget];
      break;
    case 'http_enum':
      args = ['-Pn', timing, '-sV', '-p', '80,443,3000,5000,8000,8080,8443,8888', '--script', 'http-headers,http-methods,http-robots.txt,http-server-header,http-waf-detect', cleanTarget];
      break;
    case 'databases':
    case 'db':
      args = ['-Pn', timing, '-sV', '-p', '1433,1521,3306,5432,6379,9200,27017', '--script', 'banner,mysql-info,mongodb-info,redis-info', cleanTarget];
      break;
    case 'iot_smart':
    case 'iot':
      args = ['-Pn', timing, '-sV', '-p', '22,23,80,81,443,554,1883,5000,8000,8080,8443,8883,9000', '--script', 'banner,http-title,rtsp-methods', cleanTarget];
      break;
    case 'smb_shares':
    case 'smb':
      args = ['-Pn', timing, '-sV', '-p', '135,139,445', '--script', 'smb-os-discovery,smb-enum-shares,smb-security-mode,smb2-security-mode', cleanTarget];
      break;
    case 'ssl_audit':
    case 'ssl':
      args = ['-Pn', timing, '-sV', '-p', '443,8443,993,995,465,587', '--script', 'ssl-enum-ciphers,ssl-cert,ssl-heartbleed', cleanTarget];
      break;
    case 'remote_access':
      args = ['-Pn', timing, '-sV', '-p', '21,22,23,3389,5900,5901', '--script', 'ssh2-enum-algos,ssh-auth-methods,rdp-enum-encryption,vnc-info', cleanTarget];
      break;
    case 'dns_mail':
      args = ['-Pn', timing, '-sV', '-p', '25,53,110,143,465,587,993,995', '--script', 'dns-recursion,smtp-commands,smtp-open-relay', cleanTarget];
      break;
    case 'full_tcp':
      args = ['-Pn', timing, '-p-', '-sV', '--version-intensity', '5', cleanTarget];
      break;
    case 'firewall':
      args = ['-Pn', timing, '-sA', cleanTarget];
      break;
    case 'stealth':
      args = ['-Pn', timing, '-sS', cleanTarget];
      break;
    case 'stealth_evasion':
      args = ['-Pn', '-sS', '-f', '--data-length', '24', '-T2', cleanTarget];
      break;
    case 'web_headers':
      args = ['-Pn', timing, '-sV', '-p', '80,443,3000,5000,8000,8080,8443', '--script', 'http-security-headers,http-cors,http-cookie-flags,http-trace,http-git', cleanTarget];
      break;
    case 'cms_stack':
      args = ['-Pn', timing, '-sV', '-p', '80,443,8080,8443', '--script', 'http-generator,http-php-version,http-wordpress-enum,http-drupal-enum,http-devframework', cleanTarget];
      break;
    case 'containers_apis':
      args = ['-Pn', timing, '-sV', '-p', '80,443,2375,2376,3000,4000,5000,8000,8080,8443,9000,9090', '--script', 'banner,http-title,docker-version', cleanTarget];
      break;
    case 'file_sharing':
      args = ['-Pn', timing, '-sV', '-p', '21,111,873,2049', '--script', 'ftp-anon,ftp-syst,nfs-showmount,nfs-ls,rsync-list-modules', cleanTarget];
      break;
    case 'proxy_vpn':
      args = ['-Pn', timing, '-sV', '-p', '1080,1194,1723,3128,8080,8118,8888', '--script', 'banner,http-open-proxy,socks-open-proxy,pptp-version', cleanTarget];
      break;
    case 'upnp_discovery':
      args = ['-Pn', timing, '-sV', '-p', '1900,2869,5000,5353,8200', '--script', 'upnp-info,dns-service-discovery,banner', cleanTarget];
      break;
    case 'voip_media':
      args = ['-Pn', timing, '-sV', '-p', '554,1935,5060,5061,8554', '--script', 'sip-methods,rtsp-methods,banner', cleanTarget];
      break;
    case 'printers_peripherals':
      args = ['-Pn', timing, '-sV', '-p', '80,443,515,631,9100', '--script', 'banner,http-title', cleanTarget];
      break;
    case 'quick_top100':
      args = ['-Pn', timing, '--top-ports', '100', '-sV', '--version-light', cleanTarget];
      break;
    case 'ack_firewall':
      args = ['-Pn', '-sA', '-T4', '--reason', cleanTarget];
      break;
    case 'web_discovery':
      args = ['-Pn', timing, '-sV', '-p', '80,443,3000,5000,8000,8080,8443', '--script', 'http-enum,http-backup-finder,http-config-backup', cleanTarget];
      break;
    case 'intranet_dev':
      args = ['-Pn', timing, '-sV', '-p', '80,443,3000,4000,5000,8000,8080,8081,8443,9000,9090', '--script', 'http-title,http-git,http-svn-info,banner', cleanTarget];
      break;
    case 'message_brokers':
      args = ['-Pn', timing, '-sV', '-p', '1883,5672,61613,8883,9092,15672', '--script', 'mqtt-subscribe,amqp-info,banner,http-title', cleanTarget];
      break;
    case 'ldap_ad':
      args = ['-Pn', timing, '-sV', '-p', '88,389,636,3268,3269', '--script', 'ldap-rootdse,banner', cleanTarget];
      break;
    case 'netbios_windows':
      args = ['-Pn', timing, '-sV', '-p', '135,139,445,5985,5986', '--script', 'smb-protocols,smb2-capabilities,msrpc-enum,http-title', cleanTarget];
      break;
    case 'network_infra':
      args = ['-Pn', timing, '-sV', '-p', '23,179,830,2000,8291', '--script', 'banner,telnet-ntlm-info', cleanTarget];
      break;
    case 'industrial_scada':
      args = ['-Pn', timing, '-sV', '-p', '102,502,1911,2404,4840,20000,44818', '--script', 'modbus-discover,s7-info,enip-info,banner', cleanTarget];
      break;
    case 'game_servers':
      args = ['-Pn', timing, '-sV', '-p', '25565,27015,7777,9987', '--script', 'banner,murmur-version,teamspeak2-version,ventrilo-info,quake3-info', cleanTarget];
      break;
    case 'deep_version':
      args = ['-Pn', timing, '--top-ports', '250', '-sV', '--version-intensity', '9', cleanTarget];
      break;
    case 'xmas_stealth':
      args = ['-Pn', '-sX', '-T3', '--reason', cleanTarget];
      break;
    case 'critical_cves':
      args = ['-Pn', timing, '-sV', '--script', 'smb-vuln-ms17-010,http-shellshock,ssl-poodle,ssl-ccs-injection,rdp-vuln-ms12-020', cleanTarget];
      break;
    case 'ad_kerberos_ldap':
      args = ['-Pn', timing, '-sV', '-p', '53,88,135,389,445,464,636,3268,3269', '--script', 'ldap-rootdse,ldap-search,krb5-enum-users,msrpc-enum', cleanTarget];
      break;
    case 'winrm_oob_mgmt':
      args = ['-Pn', timing, '-sV', '-p', '135,623,5985,5986,47001', '--script', 'http-auth,http-ntlm-info,banner', cleanTarget];
      break;
    case 'tls_compliance':
      args = ['-Pn', timing, '-sV', '-p', '443,636,989,990,992,993,995,8443', '--script', 'ssl-enum-ciphers,ssl-dh-params,ssl-known-key,ssl-cert', cleanTarget];
      break;
    case 'http_auth_surface':
      args = ['-Pn', timing, '-sV', '-p', '80,443,3000,4000,5000,8000,8080,8443,9000', '--script', 'http-auth-finder,http-methods,http-ntlm-info,http-open-redirect,http-vhosts', cleanTarget];
      break;
    case 'k8s_devops_infra':
      args = ['-Pn', timing, '-sV', '-p', '2375,2376,2379,4243,6443,8080,8081,8443,9090,9100,10250', '--script', 'banner,http-title,http-git,docker-version', cleanTarget];
      break;
    case 'perimeter_dns_smtp':
      args = ['-Pn', timing, '-sV', '-p', '25,53,465,587', '--script', 'dns-zone-transfer,dns-nsid,smtp-enum-users,smtp-ntlm-info,smtp-open-relay', cleanTarget];
      break;
    case 'core_routing_mgmt':
      args = ['-Pn', timing, '-sV', '-p', '22,23,161,179,830,2000,8291', '--script', 'banner,ssh-hostkey,telnet-ntlm-info', cleanTarget];
      break;
    case 'forensic_version':
      args = ['-Pn', timing, '--top-ports', '300', '-sV', '--version-intensity', '9', '--reason', cleanTarget];
      break;
    case 'acl_bypass_fin':
      args = ['-Pn', '-sF', '-f', '--source-port', '53', '-T2', '--reason', cleanTarget];
      break;
    case 'fast':
      args = ['-Pn', timing, '-F', cleanTarget];
      break;
    case 'common':
      args = ['-Pn', timing, '--top-ports', '100', cleanTarget];
      break;
    case 'top1000':
      args = ['-Pn', timing, '--top-ports', '1000', cleanTarget];
      break;
    case 'all':
      args = ['-Pn', timing, '-p-', cleanTarget];
      break;
    case 'services':
      args = ['-Pn', timing, '-sV', cleanTarget];
      break;
    case 'web':
      args = ['-Pn', timing, '-p', '80,443,8080,8443,8000,8888,3000,5000', '-sV', cleanTarget];
      break;
    case 'os':
      args = ['-Pn', timing, '-O', cleanTarget];
      break;
    case 'udp':
      args = ['-Pn', timing, '-sU', '-p', '53,123,161,1900,5353', cleanTarget];
      break;
    default:
      args = ['-Pn', timing, '-F', cleanTarget];
      break;
  }

  // If running unprivileged (not root): swap -sS to -sT, ensure -sT on compatible TCP profiles, and add --unprivileged
  if (!effectiveIsRoot) {
    const sSIndex = args.indexOf('-sS');
    if (sSIndex !== -1) {
      args[sSIndex] = '-sT';
    } else if (
      type !== 'discovery' &&
      !args.includes('-sT') &&
      !args.includes('-sU') &&
      !args.includes('-sA') &&
      !args.includes('-sX') &&
      !args.includes('-sF') &&
      !args.includes('-O') &&
      !args.includes('-A')
    ) {
      args.unshift('-sT');
    }
    if (!args.includes('--unprivileged')) {
      args.unshift('--unprivileged');
    }
  }

  // Handle custom ports override if provided (and not host discovery)
  if (customPorts && customPorts.trim() && type !== 'discovery') {
    const cleanedPorts = customPorts.trim();
    const pIndex = args.indexOf('-p');
    if (pIndex !== -1) {
      args[pIndex + 1] = cleanedPorts;
    } else {
      const topPortsIndex = args.indexOf('--top-ports');
      const fIndex = args.indexOf('-F');
      const pDashIndex = args.indexOf('-p-');
      if (topPortsIndex !== -1) {
        args.splice(topPortsIndex, 2, '-p', cleanedPorts);
      } else if (fIndex !== -1) {
        args.splice(fIndex, 1, '-p', cleanedPorts);
      } else if (pDashIndex !== -1) {
        args.splice(pDashIndex, 1, '-p', cleanedPorts);
      } else {
        const targetIndex = args.indexOf(cleanTarget);
        if (targetIndex !== -1) {
          args.splice(targetIndex, 0, '-p', cleanedPorts);
        } else {
          args.push('-p', cleanedPorts);
        }
      }
    }
  }

  args.push('-oX', '-');
  return args;
}

function enrichPermissionOrRuntimeError(rawStderr: string): string {
  const lower = rawStderr.toLowerCase();
  let output = rawStderr;

  if (
    lower.includes('requires root privileges') ||
    lower.includes('root privileges') ||
    lower.includes('requires root') ||
    lower.includes('operation not permitted') ||
    lower.includes('permission denied')
  ) {
    output += '\n\n[ERRO DE PERMISSÃO] Este perfil ou recurso requer privilégios elevados (root/CAP_NET_RAW). Execute como root ou escolha um perfil compatível sem root (ex: Rápido, Web, Serviços, Top 1000).';
  } else if (lower.includes('address family not supported') || lower.includes('convert source address')) {
    output += '\n\n[ERRO DE CAPABILIDADE DE REDE] O ambiente atual não permite envio de pacotes raw no kernel. Utilize perfis unprivileged (ex: Rápido, Web, Serviços, Top 1000).';
  }

  return output;
}

export async function processQueue(): Promise<void> {
  if (isQueueProcessing) {
    needsRerun = true;
    return;
  }
  isQueueProcessing = true;

  try {
    while (true) {
      const db = await readDb();
      const runningJobs = db.jobs.filter((j) => j.status === 'running');

      if (runningJobs.length >= MAX_CONCURRENT_SCANS) break;

      const queuedJobs = db.jobs
        .filter((j) => j.status === 'queued')
        .sort((a, b) => {
          const tA = new Date(a.queued_at || a.start_time || 0).getTime();
          const tB = new Date(b.queued_at || b.start_time || 0).getTime();
          return tA - tB;
        });

      if (queuedJobs.length === 0) break;
      const queuedJob = queuedJobs[0];

      if (activeProcesses.has(queuedJob.id)) {
        break;
      }

      if (cancelledJobs.has(queuedJob.id)) {
        await updateDb((database) => {
          const j = database.jobs.find((job) => job.id === queuedJob.id);
          if (j && j.status === 'queued') {
            j.status = 'cancelled';
            j.end_time = new Date().toISOString();
          }
        });
        cancelledJobs.delete(queuedJob.id);
        continue;
      }

      let claimed = false;
      await updateDb((database) => {
        const j = database.jobs.find((job) => job.id === queuedJob.id);
        if (j && j.status === 'queued' && !cancelledJobs.has(queuedJob.id)) {
          j.status = 'running';
          j.start_time = new Date().toISOString();
          claimed = true;
        }
      });

      if (!claimed) continue;

      startJobExecution(
        queuedJob.id,
        queuedJob.target,
        queuedJob.type,
        queuedJob.speed,
        queuedJob.customPorts || undefined
      ).catch(async (err) => {
        console.error('[START JOB FATAL ERROR]', err);
        await updateDb((database) => {
          const j = database.jobs.find((item) => item.id === queuedJob.id);
          if (j && j.status === 'running') {
            j.status = 'failed';
            j.stderr = `Erro inesperado ao iniciar scan: ${err?.message || String(err)}`;
            j.end_time = new Date().toISOString();
          }
        });
        processQueue().catch(console.error);
      });
    }
  } finally {
    isQueueProcessing = false;
    if (needsRerun) {
      needsRerun = false;
      processQueue().catch(console.error);
    }
  }
}

export async function runScan(jobId: string, target: string, type: string, speed?: string, customPorts?: string): Promise<void> {
  if (!validateTarget(target) || !validateCustomPorts(customPorts)) {
    await updateDb((db) => {
      const job = db.jobs.find((j) => j.id === jobId);
      if (job) {
        job.status = 'failed';
        job.stderr = 'Alvo ou porta customizada inválida.';
        job.end_time = new Date().toISOString();
      }
    });
    await appendLog('WARN', `Scan ${jobId.slice(0, 8)} rejeitado: alvo/portas inválidas (${target}).`);
    return;
  }

  await processQueue();
}

async function startJobExecution(jobId: string, target: string, type: string, speed?: string, customPorts?: string): Promise<void> {
  if (activeProcesses.has(jobId)) {
    return;
  }

  const db = await readDb();
  const job = db.jobs.find((j) => j.id === jobId);
  if (!job || job.status !== 'running' || cancelledJobs.has(jobId)) {
    cancelledJobs.delete(jobId);
    processQueue().catch(console.error);
    return;
  }

  const args = buildNmapArgs(job.type || type, job.target || target, job.speed || speed, job.customPorts || customPorts);
  let nmapAvailable = false;

  try {
    execFileSync('nmap', ['--version'], { env: process.env, stdio: 'ignore', timeout: 2000 });
    nmapAvailable = true;
  } catch {
    nmapAvailable = false;
  }

  if (!nmapAvailable) {
    cancelledJobs.delete(jobId);
    const msg = 'Nmap não encontrado no PATH do sistema. Instale o pacote nmap para executar auditorias.';
    await updateDb((database) => {
      const j = database.jobs.find((item) => item.id === jobId);
      if (j && j.status !== 'cancelled') {
        j.status = 'failed';
        j.stderr = msg;
        j.end_time = new Date().toISOString();
      }
    });
    await appendLog('ERROR', `Falha no scan ${jobId.slice(0, 8)}: ${msg}`);
    processQueue().catch(console.error);
    return;
  }

  if (cancelledJobs.has(jobId)) {
    cancelledJobs.delete(jobId);
    processQueue().catch(console.error);
    return;
  }

  const fullCommand = `nmap ${args.join(' ')}`;
  console.log(`[SCAN RUN] ID: ${jobId} | Target: ${target} | Command: ${fullCommand}`);

  let nmap: ChildProcess;
  try {
    nmap = spawn('nmap', args, { detached: true, windowsHide: true });
  } catch (spawnErr: any) {
    cancelledJobs.delete(jobId);
    const errMsg = `Falha ao iniciar processo Nmap: ${spawnErr?.message || String(spawnErr)}`;
    await updateDb((database) => {
      const j = database.jobs.find((item) => item.id === jobId);
      if (j && j.status !== 'cancelled') {
        j.status = 'failed';
        j.stderr = errMsg;
        j.end_time = new Date().toISOString();
      }
    });
    await appendLog('ERROR', `Erro ao spawnar nmap (${jobId.slice(0, 8)}): ${errMsg}`);
    processQueue().catch(console.error);
    return;
  }

  if (cancelledJobs.has(jobId)) {
    cancelledJobs.delete(jobId);
    await killProcessGroupGraceful(nmap);
    processQueue().catch(console.error);
    return;
  }

  activeProcesses.set(jobId, nmap);

  let finished = false;
  let stdout = '';
  let stderr = '';
  let isTruncated = false;
  let isStderrTruncated = false;
  let timedOut = false;
  const MAX_STDOUT_BYTES = 5 * 1024 * 1024; // 5 MB
  const MAX_STDERR_BYTES = 256 * 1024; // 256 KB

  const effectiveProfile = job.type || type;
  const defaultTimeoutMin = effectiveProfile === 'full_tcp' ? 120 : 30;
  const timeoutMin = process.env.SCAN_TIMEOUT_MIN ? Number(process.env.SCAN_TIMEOUT_MIN) : defaultTimeoutMin;
  const timeoutMs = (Number.isNaN(timeoutMin) || timeoutMin <= 0 ? defaultTimeoutMin : timeoutMin) * 60 * 1000;

  const timer = setTimeout(async () => {
    console.warn(`[SCAN TIMEOUT] Job ID ${jobId} excedeu ${timeoutMin} min.`);
    if (finished) return;
    finished = true;
    timedOut = true;
    stderr += `\nTimeout de execução excedido (${timeoutMin} min).`;
    activeProcesses.delete(jobId);
    cancelledJobs.delete(jobId);
    await killProcessGroupGraceful(nmap);

    let savedTimeoutPath: string | null = null;
    if (stdout) {
      const outputPath = resolveOutputPath(jobId);
      if (outputPath) {
        try {
          await fs.mkdir(getOutputsDir(), { recursive: true });
          await fs.writeFile(outputPath, stdout, 'utf-8');
          savedTimeoutPath = outputPath;
        } catch (e) {
          console.error('[OUTPUT WRITE ERROR]', e);
        }
      }
    }

    await updateDb((database) => {
      const currentJob = database.jobs.find((j) => j.id === jobId);
      if (currentJob && currentJob.status !== 'cancelled') {
        currentJob.status = 'failed';
        currentJob.outputPath = savedTimeoutPath;
        delete currentJob.stdout;
        currentJob.stderr = stderr.trim();
        currentJob.end_time = new Date().toISOString();
      }
    });
    await appendLog('WARN', `Scan ${jobId.slice(0, 8)} (${target}) atingiu timeout de ${timeoutMin} min.`);
    processQueue().catch(console.error);
  }, timeoutMs);

  nmap.stdout?.setEncoding('utf8');
  nmap.stderr?.setEncoding('utf8');

  nmap.stdout?.on('data', (data) => {
    if (stdout.length < MAX_STDOUT_BYTES) {
      stdout += data.toString();
      if (stdout.length >= MAX_STDOUT_BYTES && !isTruncated) {
        isTruncated = true;
        stdout = stdout.substring(0, MAX_STDOUT_BYTES);
        stderr += '\nAviso: Saída do Nmap excedeu o limite de 5MB e foi truncada.';
      }
    }
  });

  nmap.stderr?.on('data', (data) => {
    if (stderr.length < MAX_STDERR_BYTES) {
      stderr += data.toString();
      if (stderr.length >= MAX_STDERR_BYTES && !isStderrTruncated) {
        isStderrTruncated = true;
        stderr = stderr.substring(0, MAX_STDERR_BYTES) + '\nAviso: Saída stderr truncada após 256KB.';
      }
    }
  });

  nmap.on('error', async (err: NodeJS.ErrnoException) => {
    if (finished) return;
    finished = true;
    clearTimeout(timer);
    activeProcesses.delete(jobId);

    if (err.code === 'ENOENT') {
      stderr += '\nNmap não encontrado no PATH do sistema.';
    } else if (err.code === 'EACCES') {
      stderr += '\nSem permissão para executar o binário Nmap.';
    } else {
      stderr += `\nErro de execução no processo Nmap: ${err.message}`;
    }

    await updateDb((database) => {
      const currentJob = database.jobs.find((j) => j.id === jobId);
      if (currentJob && currentJob.status !== 'cancelled' && !cancelledJobs.has(jobId)) {
        currentJob.status = 'failed';
        currentJob.stderr = stderr.trim();
        currentJob.end_time = new Date().toISOString();
      }
    });
    cancelledJobs.delete(jobId);
    await appendLog('ERROR', `Erro no processo nmap (${jobId.slice(0, 8)}): ${err.message}`);
    processQueue().catch(console.error);
  });

  nmap.on('close', async (code, signal) => {
    if (finished) return;
    finished = true;
    clearTimeout(timer);
    activeProcesses.delete(jobId);

    if (timedOut) {
      stderr += `\nTimeout de execução excedido (${timeoutMin} min).`;
    } else if (signal && code === null) {
      stderr += `\nProcesso Nmap encerrado inesperadamente pelo sinal ${signal}.`;
    }

    stderr = enrichPermissionOrRuntimeError(stderr);

    let parsedData: ParsedHost[] = [];
    let xmlParseFailed = false;
    if (code === 0 && stdout && !timedOut) {
      try {
        parsedData = await parseNmapXML(stdout);
      } catch (e: any) {
        xmlParseFailed = true;
        console.error('[PARSER ERROR ON CLOSE]', e);
        stderr += `\n[ERRO DE ANÁLISE XML] Falha ao interpretar a saída do Nmap: ${e?.message || 'XML inválido'}`;
      }
    }

    // Save full XML output to outputs directory
    let savedOutputPath: string | null = null;
    if (stdout) {
      const outputPath = resolveOutputPath(jobId);
      if (outputPath) {
        try {
          await fs.mkdir(getOutputsDir(), { recursive: true });
          await fs.writeFile(outputPath, stdout, 'utf-8');
          savedOutputPath = outputPath;
        } catch (e: any) {
          console.error('[OUTPUT WRITE ERROR]', e);
          stderr += `\nAviso: Não foi possível gravar arquivo XML de saída (${e?.message || 'erro de disco'}).`;
        }
      }
    }

    const isSuccess = code === 0 && !timedOut && !xmlParseFailed;
    const probeTasks: { target: string; port: string; protocol: string }[] = [];
    if (isSuccess) {
      for (const host of parsedData) {
        for (const portObj of host.ports || []) {
          if (portObj.state === 'open') {
            const svc = (portObj.service || '').toLowerCase();
            const pNum = Number(portObj.port);
            const isWebPort = [80, 443, 8080, 8443, 8000, 8888, 3000, 5000].includes(pNum);
            const isWebService = svc.includes('http') || svc.includes('ssl') || svc.includes('web');

            if (isWebService || isWebPort) {
              const protocol = (svc.includes('https') || svc.includes('ssl') || pNum === 443 || pNum === 8443) ? 'https' : 'http';
              probeTasks.push({ target: host.address, port: portObj.port, protocol });
            }
          }
        }
      }
    }

    let shouldProbe = false;
    let finalStatus: 'completed' | 'failed' | 'cancelled' = isSuccess ? 'completed' : 'failed';

    await updateDb((database) => {
      const currentJob = database.jobs.find((j) => j.id === jobId);
      if (currentJob) {
        if (currentJob.status === 'cancelled' || cancelledJobs.has(jobId)) {
          currentJob.status = 'cancelled';
          if (!currentJob.end_time) currentJob.end_time = new Date().toISOString();
          delete currentJob.webProbePending;
          delete currentJob.stdout;
          finalStatus = 'cancelled';
          return;
        }
        currentJob.status = finalStatus;
        currentJob.outputPath = savedOutputPath;
        currentJob.stderr = stderr.trim();
        currentJob.exit_code = code;
        currentJob.parsedData = parsedData;
        currentJob.end_time = new Date().toISOString();
        delete currentJob.stdout;
        shouldProbe = isSuccess && probeTasks.length > 0;
        if (shouldProbe) currentJob.webProbePending = true;
      }
    });

    if (finalStatus === 'completed') {
      await appendLog('INFO', `Scan ${jobId.slice(0, 8)} (${target}) concluído com sucesso (${parsedData.length} host(s)).`);
    } else if (finalStatus === 'failed') {
      await appendLog('WARN', `Scan ${jobId.slice(0, 8)} (${target}) falhou (exit=${code ?? signal ?? 'err'}).`);
    }

    cancelledJobs.delete(jobId);
    // Advance queue immediately once nmap finishes, without blocking behind HTTP web probes
    processQueue().catch(console.error);

    if (shouldProbe) {
      let webResults: WebProbeResult[] = [];
      try {
        webResults = await probeWebBatch(probeTasks);
      } catch (e) {
        console.error('[WEB PROBE POST-PROCESS ERROR]', e);
      }
      await updateDb((database) => {
        const currentJob = database.jobs.find((j) => j.id === jobId);
        if (currentJob) {
          currentJob.webResults = webResults;
          delete currentJob.webProbePending;
        }
      });
    }
  });

  await updateDb((database) => {
    const j = database.jobs.find((item) => item.id === jobId);
    if (j) {
      j.pid = nmap.pid;
      j.nmapCommand = fullCommand;
      if (!j.start_time) {
        j.start_time = new Date().toISOString();
      }
    }
  });
}

export async function cancelScan(jobId: string): Promise<boolean> {
  cancelledJobs.add(jobId);

  let wasCancelled = false;
  await updateDb((database) => {
    const job = database.jobs.find((j) => j.id === jobId);
    if (job && (job.status === 'running' || job.status === 'queued')) {
      job.status = 'cancelled';
      job.end_time = new Date().toISOString();
      delete job.webProbePending;
      wasCancelled = true;
    }
  });

  if (!wasCancelled) {
    cancelledJobs.delete(jobId);
    return false;
  }

  const proc = activeProcesses.get(jobId);
  if (proc) {
    activeProcesses.delete(jobId);
    await killProcessGroupGraceful(proc);
  }

  await appendLog('INFO', `Scan ${jobId.slice(0, 8)} cancelado pelo usuário.`);
  processQueue().catch(console.error);
  return true;
}

export async function shutdownActiveScans(): Promise<void> {
  const entries = Array.from(activeProcesses.entries());
  activeProcesses.clear();
  await Promise.all(
    entries.map(async ([jobId, proc]) => {
      cancelledJobs.add(jobId);
      await killProcessGroupGraceful(proc);
    })
  );
}
