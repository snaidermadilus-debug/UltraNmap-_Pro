export type ScanStatus = 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';

export type ScanSpeed = 'T2' | 'T3' | 'T4' | 'T5';

export type ScanProfileId =
  | 'discovery'
  | 'fast'
  | 'common'
  | 'top1000'
  | 'all'
  | 'services'
  | 'web'
  | 'http_enum'
  | 'ssl_audit'
  | 'vuln'
  | 'scripts'
  | 'smb_shares'
  | 'databases'
  | 'remote_access'
  | 'dns_mail'
  | 'iot_smart'
  | 'full_tcp'
  | 'aggressive'
  | 'os'
  | 'udp'
  | 'firewall'
  | 'stealth_evasion'
  | 'web_headers'
  | 'cms_stack'
  | 'containers_apis'
  | 'file_sharing'
  | 'proxy_vpn'
  | 'upnp_discovery'
  | 'voip_media'
  | 'printers_peripherals'
  | 'quick_top100'
  | 'ack_firewall'
  | 'web_discovery'
  | 'intranet_dev'
  | 'message_brokers'
  | 'ldap_ad'
  | 'netbios_windows'
  | 'network_infra'
  | 'industrial_scada'
  | 'game_servers'
  | 'deep_version'
  | 'xmas_stealth'
  | 'critical_cves'
  | 'ad_kerberos_ldap'
  | 'winrm_oob_mgmt'
  | 'tls_compliance'
  | 'http_auth_surface'
  | 'k8s_devops_infra'
  | 'perimeter_dns_smtp'
  | 'core_routing_mgmt'
  | 'forensic_version'
  | 'acl_bypass_fin'
  | 'ssl'
  | 'iot'
  | 'smb'
  | 'db'
  | 'stealth';

export const ALLOWED_PROFILES: readonly ScanProfileId[] = [
  'discovery', 'fast', 'common', 'top1000', 'all', 'services',
  'web', 'http_enum', 'ssl_audit', 'vuln', 'scripts',
  'smb_shares', 'databases', 'remote_access', 'dns_mail', 'iot_smart',
  'full_tcp', 'aggressive', 'os', 'udp', 'firewall', 'stealth_evasion',
  'web_headers', 'cms_stack', 'containers_apis', 'file_sharing', 'proxy_vpn',
  'upnp_discovery', 'voip_media', 'printers_peripherals', 'quick_top100', 'ack_firewall',
  'web_discovery', 'intranet_dev', 'message_brokers', 'ldap_ad', 'netbios_windows',
  'network_infra', 'industrial_scada', 'game_servers', 'deep_version', 'xmas_stealth',
  'critical_cves', 'ad_kerberos_ldap', 'winrm_oob_mgmt', 'tls_compliance', 'http_auth_surface',
  'k8s_devops_infra', 'perimeter_dns_smtp', 'core_routing_mgmt', 'forensic_version', 'acl_bypass_fin',
  'ssl', 'iot', 'smb', 'db', 'stealth'
] as const;

export const ALLOWED_SPEEDS: readonly ScanSpeed[] = ['T2', 'T3', 'T4', 'T5'] as const;

export interface ParsedScript {
  id: string;
  output: string;
}

export interface ParsedOSMatch {
  name: string;
  accuracy: string;
}

export interface ParsedPort {
  port: string;
  protocol: string;
  state: string;
  service: string;
  product?: string;
  version?: string;
  extraInfo?: string;
  reason?: string;
  scripts?: ParsedScript[];
}

export interface ParsedHost {
  address: string;
  status: string;
  reason?: string;
  mac?: string;
  vendor?: string;
  hostname?: string;
  ports: ParsedPort[];
  osMatches?: ParsedOSMatch[];
  hostScripts?: ParsedScript[];
}

export interface WebProbeResult {
  url: string;
  confirmed: boolean;
  status?: number;
  title?: string;
  server?: string;
  contentType?: string;
  error?: string;
  bodyTruncated?: boolean;
  tlsValid?: boolean;
}

export interface ScanJob {
  id: string;
  target: string;
  type: ScanProfileId | string;
  speed?: ScanSpeed | string;
  customPorts?: string | null;
  status: ScanStatus;
  queued_at: string;
  start_time: string | null;
  end_time: string | null;
  pid?: number;
  nmapCommand?: string;
  stdout?: string;
  stderr?: string;
  exit_code?: number | null;
  outputPath?: string | null;
  parsedData?: ParsedHost[];
  webResults?: WebProbeResult[];
  webProbePending?: boolean;
}

export interface LogEntry {
  time: string;
  level: 'INFO' | 'WARN' | 'ERROR';
  message: string;
}

export interface DbSchema {
  jobs: ScanJob[];
  logs: (LogEntry | string)[];
}

export interface LocalNetworkInfo {
  ip: string | null;
  interface: string | null;
  cidr: string | null;
  gateway: string | null;
  netmask: string | null;
  isRoot: boolean;
}

export interface SystemStatus {
  server: 'online' | 'offline';
  nmap: 'online' | 'offline';
  nmapVersion: string;
  isRoot: boolean;
}

export interface SystemEnvironment {
  platform: string;
  hostname: string;
  nodeVersion: string;
  nmapInstalled: boolean;
  nmapVersion: string;
  localNetwork: LocalNetworkInfo;
  executionMode: string;
  isRoot: boolean;
}
