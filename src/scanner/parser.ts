import xml2js from 'xml2js';
import type { ParsedScript, ParsedOSMatch, ParsedPort, ParsedHost } from '../types/scan.js';

export type { ParsedScript, ParsedOSMatch, ParsedPort, ParsedHost };

export class NmapXmlParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'NmapXmlParseError';
  }
}

function extractStructuredText(node: any): string {
  if (!node) return '';
  if (typeof node === 'string') return node;
  if (Array.isArray(node)) {
    return node.map(extractStructuredText).filter(Boolean).join('\n');
  }
  if (typeof node === 'object') {
    const parts: string[] = [];
    if (typeof node._ === 'string' && node._.trim()) {
      parts.push(node.key ? `${node.key}: ${node._.trim()}` : node._.trim());
    }
    if (node.elem) {
      const elemText = extractStructuredText(node.elem);
      if (elemText) parts.push(elemText);
    }
    if (node.table) {
      const tableText = extractStructuredText(node.table);
      if (tableText) parts.push(tableText);
    }
    return parts.join('\n');
  }
  return '';
}

function parseScripts(scriptData: any): ParsedScript[] {
  if (!scriptData) return [];
  const scripts = (Array.isArray(scriptData) ? scriptData : [scriptData]).filter(Boolean);
  return scripts
    .map((s: any) => {
      const rawOutput = typeof s.output === 'string' && s.output.trim().length > 0
        ? s.output
        : extractStructuredText(s);
      return {
        id: String(s.id || 'script'),
        output: String(rawOutput || '')
      };
    })
    .filter((s) => s.output.trim().length > 0);
}

function parseOSMatches(osData: any): ParsedOSMatch[] {
  if (!osData || !osData.osmatch) return [];
  const matches = Array.isArray(osData.osmatch) ? osData.osmatch : [osData.osmatch];
  return matches.map((m: any) => ({
    name: String(m.name || 'Sistema Operacional Desconhecido'),
    accuracy: String(m.accuracy || '0')
  }));
}

export async function parseNmapXML(xml: string): Promise<ParsedHost[]> {
  if (!xml || typeof xml !== 'string' || !xml.trim()) {
    return [];
  }

  const xmlDeclIndex = xml.indexOf('<?xml');
  const nmapRunIndex = xml.indexOf('<nmaprun');
  const xmlStartIndex = xmlDeclIndex !== -1
    ? xmlDeclIndex
    : (nmapRunIndex !== -1 ? nmapRunIndex : xml.indexOf('<'));

  if (xmlStartIndex === -1) {
    throw new NmapXmlParseError('Conteúdo não contém tags XML válidas.');
  }

  const sanitizedXml = xml.substring(xmlStartIndex);

  let result: any;
  try {
    const parser = new xml2js.Parser({ explicitArray: false, mergeAttrs: true });
    result = await parser.parseStringPromise(sanitizedXml);
  } catch (e: any) {
    console.error('[PARSER TECHNICAL ERROR]', e?.message || e);
    throw new NmapXmlParseError(`Erro de sintaxe XML: ${e?.message || 'XML corrompido'}`);
  }

  if (!result || !result.nmaprun) {
    throw new NmapXmlParseError('Estrutura XML não contém o elemento <nmaprun>.');
  }

  if (!result.nmaprun.host) {
    return [];
  }

  const rawHosts = (Array.isArray(result.nmaprun.host)
    ? result.nmaprun.host
    : [result.nmaprun.host]).filter(Boolean);

  return rawHosts.map((host: any) => {
    let address = 'desconhecido';
    let mac = '';
    let vendor = '';

    if (host.address) {
      const addresses = (Array.isArray(host.address) ? host.address : [host.address]).filter(Boolean);
      for (const addr of addresses) {
        if (addr?.addrtype === 'ipv4' || addr?.addrtype === 'ipv6') {
          address = addr.addr || address;
        } else if (addr?.addrtype === 'mac') {
          mac = addr.addr || '';
          vendor = addr.vendor || '';
        }
      }
    }

    let hostname = '';
    if (host.hostnames && host.hostnames.hostname) {
      const hn = Array.isArray(host.hostnames.hostname)
        ? host.hostnames.hostname[0]
        : host.hostnames.hostname;
      hostname = hn?.name || '';
    }

    const status = host.status ? (host.status.state || 'unknown') : 'unknown';
    const reason = host.status ? (host.status.reason || '') : '';

    const osMatches = parseOSMatches(host.os);
    const hostScripts = host.hostscript
      ? (Array.isArray(host.hostscript)
          ? host.hostscript.flatMap((hs: any) => parseScripts(hs?.script))
          : parseScripts(host.hostscript.script))
      : [];

    let ports: ParsedPort[] = [];
    if (host.ports && host.ports.port) {
      const rawPorts = (Array.isArray(host.ports.port)
        ? host.ports.port
        : [host.ports.port]).filter(Boolean);

      ports = rawPorts.map((p: any) => ({
        port: String(p.portid || ''),
        protocol: String(p.protocol || 'tcp'),
        state: p.state ? String(p.state.state || 'unknown') : 'unknown',
        reason: p.state ? String(p.state.reason || '') : '',
        service: p.service ? String(p.service.name || 'desconhecido') : 'desconhecido',
        product: p.service ? p.service.product : undefined,
        version: p.service ? p.service.version : undefined,
        extraInfo: p.service ? p.service.extrainfo : undefined,
        scripts: p.script ? parseScripts(p.script) : []
      }));
    }

    return {
      address,
      status,
      reason,
      mac,
      vendor,
      hostname,
      ports,
      osMatches,
      hostScripts
    };
  });
}
