import { useState, useEffect } from 'react';
import {
  Search, Play, RefreshCw, Wifi, Monitor, Zap, ShieldAlert, Cpu,
  Terminal, Globe, Lock, Server, ShieldCheck, Database, Camera,
  Flame, Radio, AlertTriangle, Info, KeyRound, Mail, Layers,
  Shield, Code2, Box, FolderOpen, Network, PhoneCall, Printer, Gauge,
  FolderSearch, GitBranch, Share2, Users, MonitorCog, Router, Factory,
  Gamepad2, Microscope, Crosshair, X,
  Bug, Key, Sliders, FileKey, Fingerprint, Container, Send, Waypoints, Radar, ShieldOff
} from 'lucide-react';
import { apiFetch } from '../utils/api';
import type { LocalNetworkInfo, ScanProfileId, ScanSpeed } from '../types/scan';

interface ScannerProps {
  setActiveTab: (tab: string) => void;
  onSelectJob: (id: string) => void;
  initialTarget?: string;
}

const ROOT_PROFILES: readonly ScanProfileId[] = ['firewall', 'udp', 'os', 'aggressive', 'stealth_evasion', 'ack_firewall', 'xmas_stealth', 'acl_bypass_fin'];

const allProfiles: { id: ScanProfileId; name: string; flag: string; desc: string; icon: any }[] = [
  { id: 'fast', name: 'RÁPIDO', flag: '-F', desc: '100 portas mais comuns', icon: Zap },
  { id: 'common', name: 'TOP 100', flag: '--top-ports 100', desc: 'Top 100 portas TCP', icon: Server },
  { id: 'quick_top100', name: 'TOP 100 + VER', flag: '--top-ports 100 -sV --version-light', desc: 'Top 100 críticas + versão', icon: Gauge },
  { id: 'deep_version', name: 'VERSÃO PROFUNDA', flag: '--top-ports 250 -sV --version-intensity 9', desc: 'Fingerprinting intenso 250p', icon: Microscope },
  { id: 'top1000', name: 'TOP 1000', flag: '--top-ports 1000', desc: 'Top 1000 portas TCP', icon: Server },
  { id: 'all', name: 'TODAS', flag: '-p-', desc: 'Todas as 65.535 portas TCP', icon: Flame },
  { id: 'services', name: 'SERVIÇOS', flag: '-sV', desc: 'Detecção de versões', icon: Cpu },
  { id: 'web', name: 'WEB', flag: '-p 80,443,8080... -sV', desc: 'Portas HTTP/HTTPS comuns', icon: Globe },
  { id: 'http_enum', name: 'HTTP & WAF', flag: '-sV --script http-*', desc: 'Enumeração web e WAF', icon: Globe },
  { id: 'web_headers', name: 'WEB OWASP', flag: '-sV --script http-security-*', desc: 'Cabeçalhos, CORS e git', icon: Shield },
  { id: 'web_discovery', name: 'WEB BACKUPS', flag: '-sV --script http-enum...', desc: 'Diretórios e backups web', icon: FolderSearch },
  { id: 'cms_stack', name: 'CMS & STACK', flag: '-sV --script http-generator...', desc: 'WordPress, Drupal e PHP', icon: Code2 },
  { id: 'intranet_dev', name: 'DEV & CI/CD', flag: '-sV -p 80..9090 --script http-git', desc: 'Repositórios, painéis e CI', icon: GitBranch },
  { id: 'ssl_audit', name: 'SSL / TLS', flag: '-sV --script ssl-*', desc: 'Cifras, certs e Heartbleed', icon: Lock },
  { id: 'vuln', name: 'VULNERABILIDADES', flag: '-sV --script vuln', desc: 'Auditoria NSE de CVEs', icon: ShieldAlert },
  { id: 'scripts', name: 'SCRIPTS NSE', flag: '-sC', desc: 'Scripts NSE padrão', icon: Terminal },
  { id: 'containers_apis', name: 'DOCKER & APIS', flag: '-sV --script docker-version...', desc: 'Containers e portas de API', icon: Box },
  { id: 'message_brokers', name: 'MENSAGERIA', flag: '-sV -p 1883,5672,9092,15672', desc: 'MQTT, RabbitMQ e Kafka', icon: Share2 },
  { id: 'smb_shares', name: 'SMB / SHARES', flag: '-sV --script smb-*', desc: 'Windows, SMB e shares', icon: Server },
  { id: 'netbios_windows', name: 'MSRPC & WINRM', flag: '-sV -p 135..5986 --script smb-*', desc: 'Dialetos SMB, RPC e WinRM', icon: MonitorCog },
  { id: 'ldap_ad', name: 'AD & LDAP', flag: '-sV -p 88,389,636,3268,3269', desc: 'Active Directory e Kerberos', icon: Users },
  { id: 'file_sharing', name: 'FTP / NFS / RSYNC', flag: '-sV --script ftp/nfs/rsync', desc: 'Compartilhamento de arquivos', icon: FolderOpen },
  { id: 'databases', name: 'BANCOS DE DADOS', flag: '-sV --script *-info', desc: 'MySQL, PG, Mongo, Redis', icon: Database },
  { id: 'remote_access', name: 'ACESSO REMOTO', flag: '-sV --script ssh/rdp', desc: 'SSH, RDP, VNC e FTP', icon: KeyRound },
  { id: 'dns_mail', name: 'DNS & E-MAIL', flag: '-sV --script dns/smtp', desc: 'DNS, SMTP, IMAP e POP3', icon: Mail },
  { id: 'proxy_vpn', name: 'PROXY & VPN', flag: '-sV --script *-open-proxy', desc: 'Proxies abertos e PPTP', icon: Network },
  { id: 'network_infra', name: 'INFRA REDE', flag: '-sV -p 23,179,830,2000,8291', desc: 'Roteadores, BGP e MikroTik', icon: Router },
  { id: 'iot_smart', name: 'IOT / CÂMERAS', flag: '-sV --script rtsp/http', desc: 'RTSP, MQTT e embarcados', icon: Camera },
  { id: 'industrial_scada', name: 'SCADA / CLPS', flag: '-sV -p 102,502,4840,44818', desc: 'Modbus, Siemens S7 e OPC', icon: Factory },
  { id: 'upnp_discovery', name: 'UPNP & DLNA', flag: '-sV --script upnp-info...', desc: 'UPnP, DLNA e Zeroconf', icon: Radio },
  { id: 'voip_media', name: 'VOIP & STREAM', flag: '-sV --script sip/rtsp', desc: 'Telefonia SIP e RTSP', icon: PhoneCall },
  { id: 'printers_peripherals', name: 'IMPRESSORAS', flag: '-sV -p 80,443,515,631,9100', desc: 'Impressoras e periféricos', icon: Printer },
  { id: 'game_servers', name: 'JOGOS & VOZ', flag: '-sV -p 25565,27015,7777,9987', desc: 'Minecraft, Source e TeamSpeak', icon: Gamepad2 },
  { id: 'full_tcp', name: 'FULL TCP (65K)', flag: '-p- -sV --version-intensity 5', desc: 'Varredura TCP completa', icon: Layers },
  { id: 'discovery', name: 'DESCOBERTA', flag: '-sn', desc: 'Hosts ativos na rede', icon: Search },
  { id: 'aggressive', name: 'AGRESSIVO', flag: '-A', desc: 'OS, versão e scripts', icon: ShieldAlert },
  { id: 'os', name: 'SISTEMA OP.', flag: '-O', desc: 'Detecção de OS', icon: Terminal },
  { id: 'udp', name: 'UDP', flag: '-sU', desc: 'DNS, NTP, SNMP e mDNS', icon: Radio },
  { id: 'firewall', name: 'FIREWALL', flag: '-sA', desc: 'Análise de regras ACK', icon: ShieldCheck },
  { id: 'ack_firewall', name: 'ACK FIREWALL', flag: '-sA -T4 --reason', desc: 'Mapeamento ACK + motivo', icon: ShieldCheck },
  { id: 'stealth_evasion', name: 'EVASÃO STEALTH', flag: '-sS -f --data-length 24 -T2', desc: 'Fragmentação e timing lento', icon: Lock },
  { id: 'xmas_stealth', name: 'XMAS STEALTH', flag: '-sX -T3 --reason', desc: 'Scan FIN/PSH/URG stealth', icon: Crosshair },
  { id: 'critical_cves', name: 'CVES CRÍTICAS', flag: '-sV --script ms17-010/shellshock', desc: 'Triagem de CVEs críticas e RCE', icon: Bug },
  { id: 'ad_kerberos_ldap', name: 'AD KERBEROS/LDAP', flag: '-sV -p 53..3269 --script krb5/ldap', desc: 'Active Directory, Kerberos e LDAP', icon: Key },
  { id: 'winrm_oob_mgmt', name: 'OOB & WINRM', flag: '-sV -p 135,623,5985..47001', desc: 'Gerência IPMI/BMC e WinRM', icon: Sliders },
  { id: 'tls_compliance', name: 'CONFORMIDADE TLS', flag: '-sV -p 443..8443 --script ssl-*', desc: 'Cifras, DH params e chaves fracas', icon: FileKey },
  { id: 'http_auth_surface', name: 'AUTH & VHOSTS', flag: '-sV -p 80..9000 --script http-auth*', desc: 'Superfície auth, VHosts e redirects', icon: Fingerprint },
  { id: 'k8s_devops_infra', name: 'K8S & DEVOPS', flag: '-sV -p 2375..10250 --script docker*', desc: 'Kubernetes, Docker API e CI/CD', icon: Container },
  { id: 'perimeter_dns_smtp', name: 'DNS AXFR & SMTP', flag: '-sV -p 25,53,465,587 --script dns/smtp', desc: 'Transferência DNS e SMTP relay', icon: Send },
  { id: 'core_routing_mgmt', name: 'CORE & BGP/SSH', flag: '-sV -p 22,23,161,179..8291', desc: 'Core de rede, BGP e SSH hostkeys', icon: Waypoints },
  { id: 'forensic_version', name: 'FORENSE (INT. 9)', flag: '--top-ports 300 -sV --reason', desc: 'Fingerprinting intenso 300p', icon: Radar },
  { id: 'acl_bypass_fin', name: 'BYPASS ACL (FIN)', flag: '-sF -f --source-port 53 -T2', desc: 'Bypass de ACL/Firewall porta 53', icon: ShieldOff },
];

export default function Scanner({ setActiveTab, onSelectJob, initialTarget }: ScannerProps) {
  const [target, setTarget] = useState(initialTarget || '');
  const [selectedProfile, setSelectedProfile] = useState<ScanProfileId>('fast');
  const [profileQuery, setProfileQuery] = useState('');
  const [speed, setSpeed] = useState<ScanSpeed>('T4');
  const [customPorts, setCustomPorts] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [networkError, setNetworkError] = useState<string | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [netInfo, setNetInfo] = useState<LocalNetworkInfo | null>(null);
  const [previewCommand, setPreviewCommand] = useState('nmap -Pn -T4 -F 192.168.1.1 -oX -');

  useEffect(() => {
    if (initialTarget) {
      setTarget(initialTarget);
    }

    let mounted = true;
    apiFetch<LocalNetworkInfo>('/api/network').then((res) => {
      if (!mounted || res.aborted) return;
      if (res.success && res.data) {
        setNetInfo(res.data);
        setNetworkError(null);
      } else {
        setNetworkError(res.error || 'Não foi possível consultar interface de rede.');
      }
    });

    return () => {
      mounted = false;
    };
  }, [initialTarget]);

  // Dynamic preview with 300ms debounce & AbortController
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      const res = await apiFetch<{ command: string }>('/api/scans/preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          target: target.trim() || '192.168.1.1',
          type: selectedProfile,
          speed,
          customPorts: customPorts.trim() || undefined
        })
      });

      if (res.aborted) return;

      if (res.success && res.data?.command) {
        setPreviewCommand(res.data.command);
        setPreviewError(null);
      } else {
        setPreviewError(res.error || 'Erro ao gerar pré-visualização do comando.');
      }
    }, 300);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [target, selectedProfile, speed, customPorts]);

  const handleSelectProfile = (id: ScanProfileId) => {
    setSelectedProfile(id);
    if (id === 'stealth' || id === 'stealth_evasion' || id === 'acl_bypass_fin') {
      setSpeed('T2');
    } else if (id === 'xmas_stealth') {
      setSpeed('T3');
    } else if (id === 'ack_firewall') {
      setSpeed('T4');
    }
  };

  const normalizedProfileQuery = profileQuery.trim().toLowerCase();
  const filteredProfiles = normalizedProfileQuery
    ? allProfiles.filter((p) =>
        p.name.toLowerCase().includes(normalizedProfileQuery) ||
        p.desc.toLowerCase().includes(normalizedProfileQuery) ||
        p.flag.toLowerCase().includes(normalizedProfileQuery) ||
        p.id.toLowerCase().includes(normalizedProfileQuery)
      )
    : allProfiles;

  const startScan = async () => {
    if (loading) return;
    const cleanTarget = target.trim();
    if (!cleanTarget) {
      setErrorMsg('Informe um endereço IP, CIDR ou Hostname.');
      return;
    }
    setErrorMsg('');
    setLoading(true);

    try {
      const res = await apiFetch<{ id: string }>('/api/scans', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          target: cleanTarget,
          type: selectedProfile,
          speed,
          customPorts: customPorts.trim() || undefined
        }),
      });

      if (res.success && res.data?.id) {
        onSelectJob(res.data.id);
      } else {
        setErrorMsg(res.error || 'Falha ao agendar auditoria.');
      }
    } catch (e: any) {
      setErrorMsg('Erro de conexão com o servidor: ' + (e?.message || 'Falha desconhecida'));
    } finally {
      setLoading(false);
    }
  };

  const isRoot = netInfo?.isRoot || false;
  const isCloudOrAp = Boolean(netInfo?.ip?.startsWith('169.254.') || netInfo?.cidr?.endsWith('/32'));
  const hasDetectedCidr = Boolean(netInfo?.cidr && netInfo.cidr !== 'não detectado' && netInfo.cidr !== '127.0.0.1/32');

  return (
    <div className="p-4 space-y-4 text-zinc-100 pb-28 max-w-2xl mx-auto font-mono">
      {/* Header */}
      <div className="flex justify-between items-center border-b border-zinc-800 pb-2">
        <h2 className="text-base font-black tracking-widest text-emerald-400 uppercase flex items-center gap-1.5">
          <Search size={16} /> CONFIGURAR SCANNER
        </h2>

        {hasDetectedCidr && netInfo?.cidr && (
          <span className="text-[10px] text-cyan-400 bg-cyan-950/60 border border-cyan-800 px-2 py-0.5 rounded-lg font-bold">
            REDE {netInfo.cidr}
          </span>
        )}
      </div>

      {networkError && (
        <div role="alert" className="bg-rose-950/70 border border-rose-800 p-2.5 rounded-xl flex items-center justify-between text-[11px] text-rose-200 font-sans">
          <div className="flex items-center gap-2">
            <AlertTriangle size={15} className="text-rose-400 shrink-0" />
            <span>{networkError}</span>
          </div>
          <button onClick={() => setNetworkError(null)} className="text-zinc-400 hover:text-white px-1 cursor-pointer">✕</button>
        </div>
      )}

      {/* Cloud/Termux Network Warning Banner */}
      {isCloudOrAp && (
        <div className="bg-cyan-950/60 border border-cyan-800 p-3 rounded-xl flex items-center gap-2.5 text-[11px] text-cyan-200 font-sans">
          <AlertTriangle size={18} className="text-cyan-400 shrink-0" />
          <span>Servidor executando em nuvem/container. Para auditar seu Wi-Fi residencial ou de escritório, instale e execute no Termux ou máquina local.</span>
        </div>
      )}

      {/* Target Input Area */}
      <div className="bg-zinc-950 p-3 rounded-xl border border-zinc-800 space-y-2">
        <div className="flex justify-between items-center text-[10px] font-bold text-zinc-400">
          <span>ALVO (IP / HOSTNAME / CIDR)</span>
          {netInfo?.ip && netInfo.ip !== 'não detectado' && (
            <span className="text-zinc-500">IP LOCAL: {netInfo.ip}</span>
          )}
        </div>

        <input
          type="text"
          value={target}
          onChange={(e) => {
            setTarget(e.target.value);
            if (errorMsg) setErrorMsg('');
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              startScan();
            }
          }}
          placeholder="Ex: 192.168.1.1 ou 192.168.1.0/24 ou scanme.nmap.org"
          className="w-full bg-zinc-900 p-3 rounded-lg border border-zinc-700 text-emerald-400 font-mono text-xs focus:border-emerald-500 focus:outline-none"
        />

        {/* Quick Action Target Fill Buttons */}
        <div className="grid grid-cols-2 gap-1.5 text-[10px] font-bold pt-1">
          <button
            onClick={() => setActiveTab('network')}
            className="p-2 bg-zinc-900 hover:bg-zinc-800 text-cyan-400 border border-cyan-800 rounded-lg flex items-center justify-center gap-1 uppercase transition-colors cursor-pointer"
          >
            <Wifi size={12} /> MINHA REDE
          </button>

          <button
            onClick={() => netInfo?.ip && netInfo.ip !== 'não detectado' && setTarget(netInfo.ip)}
            disabled={!netInfo?.ip || netInfo.ip === 'não detectado'}
            className="p-2 bg-zinc-900 hover:bg-zinc-800 text-emerald-400 border border-emerald-800 rounded-lg flex items-center justify-center gap-1 disabled:opacity-40 uppercase transition-colors cursor-pointer"
          >
            <Monitor size={12} /> MEU IP
          </button>
        </div>
      </div>

      {/* Custom Ports Input (Optional) */}
      <div className="bg-zinc-950 p-3 rounded-xl border border-zinc-800 space-y-1.5">
        <div className="text-[10px] font-bold text-zinc-400 flex justify-between">
          <span>PORTAS ESPECÍFICAS (OPCIONAL)</span>
          {customPorts && <span className="text-emerald-400">ATIVADO</span>}
        </div>
        <input
          type="text"
          value={customPorts}
          onChange={(e) => setCustomPorts(e.target.value)}
          placeholder="Ex: 80,443,8080 ou 1-1000"
          className="w-full bg-zinc-900 p-2.5 rounded-lg border border-zinc-700 text-cyan-300 font-mono text-xs focus:border-cyan-500 focus:outline-none"
        />
      </div>

      {/* Speed Timing Selector */}
      <div className="bg-zinc-950 p-3 rounded-xl border border-zinc-800 space-y-2">
        <span className="text-[10px] font-bold text-zinc-400 block uppercase">VELOCIDADE NMAP (-T2 a -T5)</span>
        <div className="grid grid-cols-4 gap-1.5 text-[10px] font-bold">
          {([
            { id: 'T2', name: 'T2 (STEALTH)' },
            { id: 'T3', name: 'T3 (NORMAL)' },
            { id: 'T4', name: 'T4 (RÁPIDO)' },
            { id: 'T5', name: 'T5 (INSANO)' },
          ] as { id: ScanSpeed; name: string }[]).map((s) => {
            const isSelected = speed === s.id;
            return (
              <button
                key={s.id}
                onClick={() => setSpeed(s.id)}
                className={`py-2 px-1 rounded-lg border text-center transition-all cursor-pointer ${
                  isSelected
                    ? 'bg-emerald-400 text-black border-emerald-400 font-black shadow-sm'
                    : 'bg-zinc-900 text-zinc-400 border-zinc-800 hover:text-white'
                }`}
              >
                {s.name}
              </button>
            );
          })}
        </div>
      </div>

      {/* Non-root Discovery Note */}
      {!isRoot && selectedProfile === 'discovery' && (
        <div className="bg-purple-950/40 border border-purple-800/80 p-3 rounded-xl flex items-center gap-2 text-[11px] text-purple-200 font-sans">
          <Info size={16} className="text-purple-400 shrink-0" />
          <span>Sem privilégios raw sockets: o Nmap utiliza sondagem TCP SYN nas portas mais comuns para identificar hosts ativos.</span>
        </div>
      )}

      {/* Full TCP duration & timeout notice */}
      {selectedProfile === 'full_tcp' && (
        <div className="bg-cyan-950/50 border border-cyan-800/70 p-3 rounded-xl flex items-center gap-2 text-[11px] text-cyan-200 font-sans">
          <Info size={16} className="text-cyan-400 shrink-0" />
          <span>Varredura completa das 65.535 portas com detecção intensa de versões (15–120 min em redes reais; timeout automático de 120 min).</span>
        </div>
      )}

      {/* Stealth Evasion / ACK Firewall root notice */}
      {!isRoot && selectedProfile === 'stealth_evasion' && (
        <div className="bg-amber-950/50 border border-amber-800/80 p-3 rounded-xl flex items-center gap-2 text-[11px] text-amber-200 font-sans">
          <AlertTriangle size={16} className="text-amber-400 shrink-0" />
          <span>Sem root: o Nmap substitui -sS por -sT (--unprivileged), mas fragmentação (-f) exige privilégios root/CAP_NET_RAW no sistema.</span>
        </div>
      )}

      {!isRoot && selectedProfile === 'ack_firewall' && (
        <div className="bg-amber-950/50 border border-amber-800/80 p-3 rounded-xl flex items-center gap-2 text-[11px] text-amber-200 font-sans">
          <AlertTriangle size={16} className="text-amber-400 shrink-0" />
          <span>Sem root: a sondagem TCP ACK (-sA) exige privilégios root/CAP_NET_RAW para enviar pacotes raw.</span>
        </div>
      )}

      {!isRoot && selectedProfile === 'xmas_stealth' && (
        <div className="bg-amber-950/50 border border-amber-800/80 p-3 rounded-xl flex items-center gap-2 text-[11px] text-amber-200 font-sans">
          <AlertTriangle size={16} className="text-amber-400 shrink-0" />
          <span>Sem root: a varredura Xmas (-sX) exige privilégios root/CAP_NET_RAW para enviar flags TCP customizadas.</span>
        </div>
      )}

      {!isRoot && selectedProfile === 'acl_bypass_fin' && (
        <div className="bg-amber-950/50 border border-amber-800/80 p-3 rounded-xl flex items-center gap-2 text-[11px] text-amber-200 font-sans">
          <AlertTriangle size={16} className="text-amber-400 shrink-0" />
          <span>Sem root: o bypass FIN com fragmentação (-sF -f --source-port 53) exige privilégios root/CAP_NET_RAW no sistema.</span>
        </div>
      )}

      {!isRoot && selectedProfile === 'aggressive' && (
        <div className="bg-amber-950/50 border border-amber-800/80 p-3 rounded-xl flex items-center gap-2 text-[11px] text-amber-200 font-sans">
          <AlertTriangle size={16} className="text-amber-400 shrink-0" />
          <span>Sem root: o Nmap executa -sT -sV -sC, porém detecção de OS (-O) e traceroute exigem privilégios root/CAP_NET_RAW.</span>
        </div>
      )}

      {/* Scrollable Profiles Grid (2 Columns) */}
      <div className="space-y-2">
        <div className="flex justify-between items-center text-[10px] font-bold text-zinc-400">
          <span>
            PERFIS DE AUDITORIA ({normalizedProfileQuery ? `${filteredProfiles.length} / ${allProfiles.length}` : allProfiles.length})
          </span>
          <span className="text-zinc-500">DESLIZE PARA VER MAIS ↓</span>
        </div>

        {/* Compact Quick Search */}
        <div className="relative">
          <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500 pointer-events-none" />
          <input
            type="text"
            value={profileQuery}
            onChange={(e) => setProfileQuery(e.target.value)}
            placeholder="Filtrar perfil por nome, porta ou serviço..."
            aria-label="Filtrar perfis de auditoria"
            className="w-full bg-zinc-950 pl-8 pr-8 py-2 rounded-xl border border-zinc-800 text-[11px] text-zinc-200 placeholder-zinc-500 focus:border-emerald-500 focus:outline-none font-sans"
          />
          {profileQuery && (
            <button
              type="button"
              onClick={() => setProfileQuery('')}
              aria-label="Limpar filtro de perfis"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-white p-0.5 cursor-pointer"
            >
              <X size={13} />
            </button>
          )}
        </div>

        {filteredProfiles.length === 0 ? (
          <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-4 text-center text-[11px] text-zinc-500 font-sans">
            Nenhum perfil encontrado para "{profileQuery}".
          </div>
        ) : (
          <div className="max-h-72 overflow-y-auto grid grid-cols-2 gap-2 pr-1 scrollbar-thin">
            {filteredProfiles.map((p) => {
              const isSelected = selectedProfile === p.id;
              const Icon = p.icon;
              const requiresRoot = ROOT_PROFILES.includes(p.id);
              const badgeLabel = requiresRoot ? 'ROOT' : 'CONNECT';

              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => handleSelectProfile(p.id)}
                  className={`p-2.5 rounded-xl border text-left transition-all flex flex-col justify-between gap-1 relative cursor-pointer min-w-0 ${
                    isSelected
                      ? 'bg-emerald-400 text-black border-emerald-400 font-bold shadow-md shadow-emerald-500/20'
                      : 'bg-zinc-950 border-zinc-800 hover:border-zinc-700 text-zinc-300'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1 min-w-0">
                    <div className="flex items-center gap-1.5 text-[11px] font-black min-w-0 truncate">
                      <Icon size={13} className={isSelected ? 'text-black shrink-0' : 'text-emerald-400 shrink-0'} />
                      <span className="truncate">{p.name}</span>
                    </div>

                    <span
                      className={`text-[8px] font-bold px-1.5 py-0.5 rounded border shrink-0 ${
                        isSelected
                          ? (requiresRoot ? 'bg-black text-amber-300 border-black' : 'bg-black text-emerald-300 border-black')
                          : (requiresRoot ? 'bg-amber-950/80 text-amber-300 border-amber-800' : 'bg-emerald-950/70 text-emerald-300 border-emerald-800/80')
                      }`}
                    >
                      {badgeLabel}
                    </span>
                  </div>

                  <div className={`text-[10px] leading-tight truncate font-sans ${isSelected ? 'text-zinc-950 font-semibold' : 'text-zinc-400'}`}>
                    {p.desc}
                  </div>

                  <div className={`text-[9px] truncate font-mono ${isSelected ? 'text-zinc-900 font-bold' : 'text-zinc-500'}`}>
                    {p.flag}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Real-time Final Command Preview Card */}
      <div className="bg-zinc-950 p-3 rounded-xl border border-zinc-800 space-y-1.5">
        <span className="text-[9px] font-bold text-zinc-500 uppercase tracking-widest block">
          COMANDO NMAP PREVISTO:
        </span>
        <div className="p-2 bg-black rounded-lg border border-zinc-800 text-emerald-400 font-mono text-[11px] overflow-x-auto whitespace-nowrap">
          {previewCommand}
        </div>
        {previewError && (
          <p role="alert" className="text-[10px] text-amber-300 font-sans pt-0.5">
            {previewError}
          </p>
        )}
      </div>

      {/* Legal Authorization Warning Banner */}
      <div className="bg-amber-950/40 border border-amber-800/60 p-2.5 rounded-xl flex items-center gap-2 text-[10px] text-amber-200 font-sans">
        <AlertTriangle size={16} className="text-amber-400 shrink-0" />
        <span>Aviso: Execute auditorias apenas em redes, servidores e dispositivos com autorização expressa.</span>
      </div>

      {/* Server Error Message Prominently Displayed Above Action Button */}
      {errorMsg && (
        <div role="alert" className="p-3 bg-rose-950/90 border border-rose-800 text-rose-200 text-xs rounded-xl font-bold font-mono text-center">
          {errorMsg}
        </div>
      )}

      {/* Main Action Button */}
      <button
        onClick={startScan}
        disabled={loading}
        className="w-full bg-emerald-400 hover:bg-emerald-300 text-black p-3.5 rounded-xl font-black text-xs flex items-center justify-center gap-2 shadow-xl shadow-emerald-950/50 active:scale-95 transition-all tracking-wider uppercase cursor-pointer disabled:opacity-50"
      >
        {loading ? (
          <span className="flex items-center gap-2">
            <RefreshCw size={16} className="animate-spin" />
            INICIANDO AUDITORIA...
          </span>
        ) : (
          <>
            <Play size={16} fill="currentColor" /> INICIAR SCAN
          </>
        )}
      </button>
    </div>
  );
}
