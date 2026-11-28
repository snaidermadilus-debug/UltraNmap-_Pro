import path from 'path';
import fs from 'fs';
import os from 'os';

export const JOB_ID_REGEX = /^[A-Za-z0-9-]{1,64}$/;

export function getDataDir(): string {
  if (process.env.ULTRA_DATA_DIR) {
    return path.resolve(process.env.ULTRA_DATA_DIR);
  }
  if (process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME) {
    return path.join(os.tmpdir(), 'ultra-nmap-data');
  }
  return path.resolve('data');
}

export function getOutputsDir(): string {
  return path.resolve(getDataDir(), 'outputs');
}

export function resolveOutputPath(id: string): string | null {
  if (!id || typeof id !== 'string') return null;
  if (!JOB_ID_REGEX.test(id)) return null;

  const outputsDir = getOutputsDir();
  const resolvedPath = path.resolve(outputsDir, `${id}.xml`);

  if (!resolvedPath.startsWith(outputsDir + path.sep)) {
    return null;
  }

  try {
    if (fs.existsSync(resolvedPath)) {
      const real = fs.realpathSync(resolvedPath);
      if (!real.startsWith(outputsDir + path.sep) && real !== outputsDir) {
        return null;
      }
    }
  } catch (e) {
    return null;
  }

  return resolvedPath;
}

export function isVulnerableOutput(text?: string): boolean {
  if (!text || typeof text !== 'string') return false;
  const upper = text.toUpperCase();

  // Negative indicators: override positive matches
  if (upper.includes('NOT VULNERABLE') || upper.includes("COULDN'T FIND ANY") || upper.includes("COULD NOT FIND ANY")) {
    return false;
  }

  // Positive indicators
  if (upper.includes('STATE: VULNERABLE') || upper.includes('STATE: LIKELY VULNERABLE')) {
    return true;
  }

  // Line starting with VULNERABLE:
  const lines = text.split('\n');
  for (const line of lines) {
    const trimmedUpper = line.trim().toUpperCase();
    if (trimmedUpper.startsWith('VULNERABLE:')) {
      return true;
    }
  }

  return false;
}
