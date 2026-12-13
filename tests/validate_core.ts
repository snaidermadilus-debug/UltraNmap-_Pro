import http from 'http';
import https from 'https';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execSync } from 'child_process';

// 1. Create temporary directory for tests to isolate ULTRA_DATA_DIR
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ultra-nmap-test-'));
process.env.ULTRA_DATA_DIR = tempDir;

async function validate() {
  console.log("=== EXECUTANDO SUÍTE DE TESTES DE ARQUITETURA E VALIDAÇÃO REAL ===");
  let failed = false;

  const assert = (condition: boolean, label: string) => {
    if (condition) {
      console.log(`   - ${label}: PASS`);
    } else {
      console.log(`   - ${label}: FAIL`);
      failed = true;
    }
  };

  try {
    // Dynamic imports after ULTRA_DATA_DIR is set
    const { readDb, updateDb, writeDb } = await import('../src/db/db.js');
    const { runScan, buildNmapArgs, validateTarget, validateCustomPorts, processQueue } = await import('../src/scanner/scanner.js');
    const { parseNmapXML } = await import('../src/scanner/parser.js');
    const { probeWeb } = await import('../src/scanner/webProbe.js');
    const { getLocalNetworkInfo } = await import('../server.js');
    const { isVulnerableOutput, resolveOutputPath } = await import('../src/scanner/utils.js');
    const { runParserTest } = await import('../test_parser.js');

    // Run standalone test_parser asserts
    await runParserTest();

    // 1. Target Validation Tests
    console.log("\n1. Validando alvos:");
    assert(validateTarget('192.168.1.8'), "IPv4 válido (192.168.1.8)");
    assert(validateTarget('192.168.1.0/24'), "CIDR válido (192.168.1.0/24)");
    assert(validateTarget('localhost'), "Hostname válido (localhost)");
    assert(validateTarget('valid-host.com'), "Hostname válido (valid-host.com)");
    assert(!validateTarget('-iL'), "Opção de comando (-iL) deve ser rejeitada");
    assert(!validateTarget('--privileged'), "Opção de comando (--privileged) deve ser rejeitada");
    assert(!validateTarget('999.999.999.999'), "IPv4 inválido (999.999.999.999) deve ser rejeitado");
    assert(!validateTarget('300.1.1.1/99'), "CIDR inválido (300.1.1.1/99) deve ser rejeitado");
    assert(!validateTarget('127.0.0.1; rm -rf'), "Injeção de comando deve ser rejeitada");
    assert(!validateTarget('abc..def'), "Host com ponto duplo (abc..def) deve ser rejeitado");
    assert(!validateTarget('abc.-def'), "Label começando com hífen (abc.-def) deve ser rejeitado");
    assert(!validateTarget('abc-.def'), "Label terminando com hífen (abc-.def) deve ser rejeitado");
    assert(!validateTarget('-def'), "Host começando com hífen (-def) deve ser rejeitado");
    assert(!validateTarget('def-'), "Host terminando com hífen (def-) deve ser rejeitado");
    assert(!validateTarget('.abc'), "Host começando com ponto (.abc) deve ser rejeitado");
    assert(!validateTarget('abc.'), "Host terminando com ponto (abc.) deve ser rejeitado");
    assert(!validateTarget('0.0.0.0'), "Endereço 0.0.0.0 deve ser rejeitado");
    assert(!validateTarget('255.255.255.255'), "Broadcast 255.255.255.255 deve ser rejeitado");
    assert(!validateTarget('192.168.1.0/0'), "CIDR /0 deve ser rejeitado");
    assert(!validateTarget('010.0.0.1'), "IPv4 com zero à esquerda (octal) deve ser rejeitado");

    // 2. Custom Ports Validation Tests
    console.log("\n2. Validando portas customizadas:");
    assert(validateCustomPorts('1-1000'), "Intervalo de portas válido (1-1000)");
    assert(validateCustomPorts('80,443,8080'), "Lista de portas válida (80,443,8080)");
    assert(!validateCustomPorts('80 --script x'), "Injeção no campo de porta ('80 --script x') deve ser rejeitada");
    assert(!validateCustomPorts('0'), "Porta zero ('0') deve ser rejeitada");
    assert(!validateCustomPorts('70000'), "Porta acima de 65535 ('70000') deve ser rejeitada");

    // 3. Vulnerability Output Detection Tests
    console.log("\n3. Validando isVulnerableOutput (Falsos Positivos NSE):");
    assert(!isVulnerableOutput("State: NOT VULNERABLE"), "State: NOT VULNERABLE deve ser false");
    assert(isVulnerableOutput("State: VULNERABLE"), "State: VULNERABLE deve ser true");
    assert(!isVulnerableOutput("Couldn't find any stored XSS"), "Couldn't find any... deve ser false");
    assert(isVulnerableOutput("VULNERABLE:\n  Slowloris"), "Linha iniciando com VULNERABLE: deve ser true");

    // 4. Non-Root Discovery Arguments Test
    console.log("\n4. Validando argumentos Nmap (Modo Root vs Non-Root):");
    delete process.env.FORCE_NON_ROOT;
    process.env.FORCE_NON_ROOT = '1';
    const nonRootDiscoveryArgs = buildNmapArgs('discovery', '192.168.1.0/24');
    assert(
      nonRootDiscoveryArgs.includes('--unprivileged') && nonRootDiscoveryArgs.includes('-PS21,22,23,80,443,445,554,8080'),
      "Discovery sem root deve incluir --unprivileged e -PS..."
    );

    const nonRootStealthArgs = buildNmapArgs('stealth', '192.168.1.8', 'T2');
    assert(nonRootStealthArgs.includes('-sT') && !nonRootStealthArgs.includes('-sS'), "Stealth sem root deve trocar -sS por -sT");

    // 4b. 10 New Professional Profiles & Flag Composition Tests
    console.log("\n4b. Validando os 10 novos perfis profissionais (sem root, flags e customPorts):");
    const { ALLOWED_PROFILES } = await import('../src/types/scan.js');
    const newProfileIds = [
      'vuln', 'ssl_audit', 'iot_smart', 'http_enum', 'smb_shares',
      'databases', 'remote_access', 'dns_mail', 'full_tcp', 'stealth_evasion'
    ] as const;

    assert(
      newProfileIds.every((id) => (ALLOWED_PROFILES as readonly string[]).includes(id)),
      "Todos os 10 novos perfis estão registrados em ALLOWED_PROFILES"
    );

    const nonRootCompatibleNew = [
      'vuln', 'ssl_audit', 'iot_smart', 'http_enum', 'smb_shares',
      'databases', 'remote_access', 'dns_mail', 'full_tcp'
    ] as const;

    for (const profileId of nonRootCompatibleNew) {
      const args = buildNmapArgs(profileId, '192.168.1.50', 'T4');
      const timingFlags = args.filter((a) => /^-T[0-5]$/.test(a));
      assert(
        args.includes('--unprivileged') && args.includes('-sT') && args.includes('-sV') && timingFlags.length === 1 && args.slice(-2).join(' ') === '-oX -',
        `Perfil '${profileId}' sem root gera --unprivileged, -sT, -sV, único -T4 e -oX -`
      );
    }

    const evasionArgs = buildNmapArgs('stealth_evasion', '192.168.1.50', 'T4');
    const evasionTimings = evasionArgs.filter((a) => /^-T[0-5]$/.test(a));
    assert(
      evasionArgs.includes('--unprivileged') &&
      evasionArgs.includes('-sT') &&
      !evasionArgs.includes('-sS') &&
      evasionArgs.includes('-f') &&
      evasionArgs.includes('--data-length') &&
      evasionArgs.includes('24') &&
      evasionTimings.length === 1 &&
      evasionTimings[0] === '-T2',
      "Perfil 'stealth_evasion' sem root troca -sS por -sT, mantém -f --data-length 24 e não duplica -T2"
    );

    const customFullTcpArgs = buildNmapArgs('full_tcp', '192.168.1.50', 'T3', '80,443');
    assert(
      !customFullTcpArgs.includes('-p-') && customFullTcpArgs.includes('-p') && customFullTcpArgs.includes('80,443'),
      "customPorts substitui -p- corretamente no perfil 'full_tcp'"
    );

    const customSslArgs = buildNmapArgs('ssl_audit', '192.168.1.50', 'T4', '8443');
    assert(
      customSslArgs.filter((a) => a === '-p').length === 1 && customSslArgs[customSslArgs.indexOf('-p') + 1] === '8443',
      "customPorts substitui -p corretamente no perfil 'ssl_audit' sem duplicar -p"
    );

    const customVulnArgs = buildNmapArgs('vuln', '192.168.1.50', 'T4', '8080');
    assert(
      customVulnArgs.filter((a) => a === '-p').length === 1 && customVulnArgs[customVulnArgs.indexOf('-p') + 1] === '8080',
      "customPorts injeta -p corretamente no perfil 'vuln'"
    );

    // 4c. Batch 2: 10 New Profiles (Web OWASP, CMS, Containers, File Sharing, Proxy/VPN, UPnP, VoIP, Printers, Top100+Ver, ACK Firewall)
    console.log("\n4c. Validando os 10 novos perfis especializados (ALLOWLIST, sem root, customPorts e -T4 único):");
    const batch2Ids = [
      'web_headers', 'cms_stack', 'containers_apis', 'file_sharing', 'proxy_vpn',
      'upnp_discovery', 'voip_media', 'printers_peripherals', 'quick_top100', 'ack_firewall'
    ] as const;

    assert(
      batch2Ids.every((id) => (ALLOWED_PROFILES as readonly string[]).includes(id)),
      "Todos os 10 novos perfis estão registrados em ALLOWED_PROFILES"
    );

    const batch2ConnectIds = [
      'web_headers', 'cms_stack', 'containers_apis', 'file_sharing', 'proxy_vpn',
      'upnp_discovery', 'voip_media', 'printers_peripherals', 'quick_top100'
    ] as const;

    for (const profileId of batch2ConnectIds) {
      const args = buildNmapArgs(profileId, '192.168.1.60', 'T4');
      const timingFlags = args.filter((a) => /^-T[0-5]$/.test(a));
      assert(
        args.includes('--unprivileged') && args.includes('-sT') && args.includes('-sV') && timingFlags.length === 1 && args.slice(-2).join(' ') === '-oX -',
        `Perfil '${profileId}' sem root gera --unprivileged, -sT, -sV, único -T4 e -oX -`
      );
    }

    const quickTop100CustomArgs = buildNmapArgs('quick_top100', '192.168.1.60', 'T3', '22,80,443');
    assert(
      !quickTop100CustomArgs.includes('--top-ports') &&
      !quickTop100CustomArgs.includes('100') &&
      quickTop100CustomArgs.filter((a) => a === '-p').length === 1 &&
      quickTop100CustomArgs[quickTop100CustomArgs.indexOf('-p') + 1] === '22,80,443',
      "customPorts substitui '--top-ports 100' por '-p 22,80,443' no perfil 'quick_top100' sem conflito"
    );

    const ackFirewallArgs = buildNmapArgs('ack_firewall', '192.168.1.60', 'T2');
    const ackTimings = ackFirewallArgs.filter((a) => /^-T[0-5]$/.test(a));
    assert(
      ackFirewallArgs.includes('--unprivileged') &&
      ackFirewallArgs.includes('-sA') &&
      !ackFirewallArgs.includes('-sT') &&
      ackFirewallArgs.includes('--reason') &&
      ackTimings.length === 1 &&
      ackTimings[0] === '-T4',
      "Perfil 'ack_firewall' mantém -sA --reason, não duplica -T4 mesmo se outro timing for passado"
    );

    // 4d. Batch 3: 10 New Profiles (Web Backups, Dev/CI, Brokers, AD/LDAP, WinRM/MSRPC, Infra, SCADA, Games, Deep Version, Xmas)
    console.log("\n4d. Validando os 10 novos perfis avançados (ALLOWLIST, sem root, customPorts e -T3 único):");
    const batch3Ids = [
      'web_discovery', 'intranet_dev', 'message_brokers', 'ldap_ad', 'netbios_windows',
      'network_infra', 'industrial_scada', 'game_servers', 'deep_version', 'xmas_stealth'
    ] as const;

    assert(
      batch3Ids.every((id) => (ALLOWED_PROFILES as readonly string[]).includes(id)),
      "Todos os 10 novos perfis estão registrados em ALLOWED_PROFILES"
    );

    const batch3ConnectIds = [
      'web_discovery', 'intranet_dev', 'message_brokers', 'ldap_ad', 'netbios_windows',
      'network_infra', 'industrial_scada', 'game_servers', 'deep_version'
    ] as const;

    for (const profileId of batch3ConnectIds) {
      const args = buildNmapArgs(profileId, '192.168.1.70', 'T4');
      const timingFlags = args.filter((a) => /^-T[0-5]$/.test(a));
      assert(
        args.includes('--unprivileged') && args.includes('-sT') && args.includes('-sV') && timingFlags.length === 1 && args.slice(-2).join(' ') === '-oX -',
        `Perfil '${profileId}' sem root gera --unprivileged, -sT, -sV, único -T4 e -oX -`
      );
    }

    const gameServersArgs = buildNmapArgs('game_servers', '192.168.1.70', 'T4');
    assert(
      !gameServersArgs.join(' ').includes('minecraft-info') &&
      gameServersArgs.includes('banner,murmur-version,teamspeak2-version,ventrilo-info,quake3-info'),
      "Perfil 'game_servers' utiliza apenas scripts NSE oficiais do Nmap"
    );

    const deepVersionCustomArgs = buildNmapArgs('deep_version', '192.168.1.70', 'T4', '80,443,8080');
    assert(
      !deepVersionCustomArgs.includes('--top-ports') &&
      !deepVersionCustomArgs.includes('250') &&
      deepVersionCustomArgs.filter((a) => a === '-p').length === 1 &&
      deepVersionCustomArgs[deepVersionCustomArgs.indexOf('-p') + 1] === '80,443,8080',
      "customPorts substitui '--top-ports 250' por '-p 80,443,8080' no perfil 'deep_version' sem conflito"
    );

    const xmasStealthArgs = buildNmapArgs('xmas_stealth', '192.168.1.70', 'T5');
    const xmasTimings = xmasStealthArgs.filter((a) => /^-T[0-5]$/.test(a));
    assert(
      xmasStealthArgs.includes('--unprivileged') &&
      xmasStealthArgs.includes('-sX') &&
      !xmasStealthArgs.includes('-sT') &&
      xmasStealthArgs.includes('--reason') &&
      xmasTimings.length === 1 &&
      xmasTimings[0] === '-T3',
      "Perfil 'xmas_stealth' mantém -sX --reason, não injeta -sT e não duplica -T3 mesmo se outro timing for passado"
    );

    // 4e. Batch 4: 10 New Pentest, AppSec, Red Team & Corporate Infra Profiles
    console.log("\n4e. Validando os 10 novos perfis Pentest/AppSec/Red Team (ALLOWLIST, sem root, customPorts e -T2 único):");
    const batch4Ids = [
      'critical_cves', 'ad_kerberos_ldap', 'winrm_oob_mgmt', 'tls_compliance', 'http_auth_surface',
      'k8s_devops_infra', 'perimeter_dns_smtp', 'core_routing_mgmt', 'forensic_version', 'acl_bypass_fin'
    ] as const;

    assert(
      batch4Ids.every((id) => (ALLOWED_PROFILES as readonly string[]).includes(id)),
      "Todos os 10 novos perfis estão registrados em ALLOWED_PROFILES"
    );

    const batch4ConnectIds = [
      'critical_cves', 'ad_kerberos_ldap', 'winrm_oob_mgmt', 'tls_compliance', 'http_auth_surface',
      'k8s_devops_infra', 'perimeter_dns_smtp', 'core_routing_mgmt', 'forensic_version'
    ] as const;

    for (const profileId of batch4ConnectIds) {
      const args = buildNmapArgs(profileId, '192.168.1.80', 'T4');
      const timingFlags = args.filter((a) => /^-T[0-5]$/.test(a));
      assert(
        args.includes('--unprivileged') && args.includes('-sT') && args.includes('-sV') && timingFlags.length === 1 && args.slice(-2).join(' ') === '-oX -',
        `Perfil '${profileId}' sem root gera --unprivileged, -sT, -sV, único -T4 e -oX -`
      );
    }

    const forensicCustomArgs = buildNmapArgs('forensic_version', '192.168.1.80', 'T4', '22,80,443');
    assert(
      !forensicCustomArgs.includes('--top-ports') &&
      !forensicCustomArgs.includes('300') &&
      forensicCustomArgs.filter((a) => a === '-p').length === 1 &&
      forensicCustomArgs[forensicCustomArgs.indexOf('-p') + 1] === '22,80,443',
      "customPorts substitui '--top-ports 300' por '-p 22,80,443' no perfil 'forensic_version' sem conflito"
    );

    const aclBypassArgs = buildNmapArgs('acl_bypass_fin', '192.168.1.80', 'T5');
    const aclTimings = aclBypassArgs.filter((a) => /^-T[0-5]$/.test(a));
    assert(
      aclBypassArgs.includes('--unprivileged') &&
      aclBypassArgs.includes('-sF') &&
      !aclBypassArgs.includes('-sT') &&
      aclBypassArgs.includes('-f') &&
      aclBypassArgs.includes('--source-port') &&
      aclBypassArgs.includes('53') &&
      aclBypassArgs.includes('--reason') &&
      aclTimings.length === 1 &&
      aclTimings[0] === '-T2',
      "Perfil 'acl_bypass_fin' mantém -sF -f --source-port 53 --reason, não injeta -sT e não duplica -T2 mesmo se outro timing for passado"
    );

    delete process.env.FORCE_NON_ROOT;

    // 5. XML Parser Validation (16 Scenarios)
    console.log("\n5. Validando XML Parser (16 Cenários do Nmap):");

    // Scenario 1, 3, 5, 9: 1 Host, 1 Port, IPv4, Service/Product/Version
    const xmlSingleHostSinglePort = `<nmaprun><host><status state="up"/><address addr="10.0.0.1" addrtype="ipv4"/><ports><port protocol="tcp" portid="80"><state state="open"/><service name="http" product="nginx" version="1.18.0" extrainfo="Ubuntu"/></port></ports></host></nmaprun>`;
    const res1 = await parseNmapXML(xmlSingleHostSinglePort);
    assert(res1.length === 1 && res1[0].address === '10.0.0.1' && res1[0].ports[0].product === 'nginx', "1/3/5/9. XML com 1 host, 1 porta, IPv4, service/product/version");

    // Scenario 2 & 4: Multiple Hosts & Multiple Ports
    const xmlMultiHostMultiPort = `<nmaprun>
      <host><status state="up"/><address addr="10.0.0.1" addrtype="ipv4"/><ports><port protocol="tcp" portid="80"><state state="open"/></port><port protocol="tcp" portid="443"><state state="open"/></port></ports></host>
      <host><status state="up"/><address addr="10.0.0.2" addrtype="ipv4"/><ports><port protocol="tcp" portid="22"><state state="open"/></port></ports></host>
    </nmaprun>`;
    const res2 = await parseNmapXML(xmlMultiHostMultiPort);
    assert(res2.length === 2 && res2[0].ports.length === 2 && res2[1].ports.length === 1, "2/4. XML com vários hosts e várias portas");

    // Scenario 6: IPv6
    const xmlIPv6 = `<nmaprun><host><status state="up"/><address addr="fe80::1" addrtype="ipv6"/><ports><port protocol="tcp" portid="80"><state state="open"/></port></ports></host></nmaprun>`;
    const res6 = await parseNmapXML(xmlIPv6);
    assert(res6[0]?.address === 'fe80::1', "6. Host com IPv6");

    // Scenario 7: MAC & Vendor
    const xmlMAC = `<nmaprun><host><status state="up"/><address addr="192.168.1.15" addrtype="ipv4"/><address addr="00:11:22:33:44:55" addrtype="mac" vendor="Apple Inc."/><ports><port protocol="tcp" portid="80"><state state="open"/></port></ports></host></nmaprun>`;
    const res7 = await parseNmapXML(xmlMAC);
    assert(res7[0]?.mac === '00:11:22:33:44:55' && res7[0]?.vendor === 'Apple Inc.', "7. Host com MAC e Vendor");

    // Scenario 8: Hostname
    const xmlHostname = `<nmaprun><host><status state="up"/><address addr="192.168.1.1" addrtype="ipv4"/><hostnames><hostname name="router.home" type="PTR"/></hostnames><ports/></host></nmaprun>`;
    const res8 = await parseNmapXML(xmlHostname);
    assert(res8[0]?.hostname === 'router.home', "8. Host com Hostname");

    // Scenario 10 & 11: Port Scripts & Host Scripts
    const xmlScripts = `<nmaprun><host><status state="up"/><address addr="127.0.0.1" addrtype="ipv4"/>
      <hostscript><script id="smb-os-discovery" output="OS: Windows 10"/></hostscript>
      <ports><port protocol="tcp" portid="80"><state state="open"/><script id="http-title" output="Test Page"/></port></ports>
    </host></nmaprun>`;
    const res10 = await parseNmapXML(xmlScripts);
    assert(res10[0]?.hostScripts?.[0]?.id === 'smb-os-discovery' && res10[0]?.ports[0]?.scripts?.[0]?.output === 'Test Page', "10/11. Scripts NSE de porta e de host");

    // Scenario 12: OS Detection
    const xmlOS = `<nmaprun><host><status state="up"/><address addr="10.0.0.5" addrtype="ipv4"/><os><osmatch name="Linux 5.10" accuracy="99"/></os></host></nmaprun>`;
    const res12 = await parseNmapXML(xmlOS);
    assert(res12[0]?.osMatches?.[0]?.name === 'Linux 5.10', "12. OS Detection");

    // Scenario 13: XML Vazio
    const res13 = await parseNmapXML("");
    assert(Array.isArray(res13) && res13.length === 0, "13. XML vazio retorna array vazio sem falhar");

    // Scenario 14: XML Inválido
    let err14 = false;
    try { await parseNmapXML("<nmaprun><corrupt"); } catch (e: any) { err14 = e.name === 'NmapXmlParseError'; }
    assert(err14, "14. XML corrompido/inválido dispara NmapXmlParseError");

    // Scenario 15: XML Sem nmaprun
    let err15 = false;
    try { await parseNmapXML("<otherroot></otherroot>"); } catch (e: any) { err15 = e.name === 'NmapXmlParseError'; }
    assert(err15, "15. XML sem tag <nmaprun> dispara NmapXmlParseError");

    // Scenario 16: Nmap sem hosts
    const res16 = await parseNmapXML("<nmaprun scanner=\"nmap\" args=\"nmap -sn 10.0.0.0/24\"></nmaprun>");
    assert(Array.isArray(res16) && res16.length === 0, "16. Nmap com 0 hosts retorna array vazio sem lançar erro");

    // Scenario 17: Warning com '<' antes de <?xml e host offline sem portas abertas
    const xmlNoisyPrefix = `Warning: <ignore_me> before xml\n<?xml version="1.0"?><nmaprun><host><status state="down" reason="no-response"/><address addr="10.0.0.99" addrtype="ipv4"/><ports><extraports state="filtered" count="100"/></ports></host></nmaprun>`;
    const res17 = await parseNmapXML(xmlNoisyPrefix);
    assert(res17.length === 1 && res17[0].status === 'down' && res17[0].ports.length === 0, "17. Parser ignora avisos com '<' antes de <?xml e lida com host offline / extraports");

    // Scenario 18: Multiple NSE scripts in <port> and <hostscript>
    const xmlMultiNse = `<nmaprun><host><status state="up"/><address addr="10.0.0.10" addrtype="ipv4"/>
      <hostscript>
        <script id="smb-os-discovery" output="OS: Windows Server 2019"/>
        <script id="smb2-security-mode" output="Message signing enabled and required"/>
      </hostscript>
      <ports>
        <port protocol="tcp" portid="443">
          <state state="open"/>
          <service name="https" product="nginx" version="1.24.0"/>
          <script id="ssl-cert" output="Subject: commonName=example.com"/>
          <script id="ssl-heartbleed" output="State: NOT VULNERABLE"/>
        </port>
      </ports>
    </host>
    </nmaprun>`;
    const res18 = await parseNmapXML(xmlMultiNse);
    assert(
      res18.length === 1 &&
      res18[0].hostScripts?.length === 2 &&
      res18[0].ports[0]?.scripts?.length === 2 &&
      res18[0].ports[0].scripts[0].id === 'ssl-cert' &&
      res18[0].hostScripts[1].id === 'smb2-security-mode',
      "18. Múltiplos scripts NSE em <port> e <hostscript> são extraídos corretamente"
    );

    // 6. DB Mutex Concurrency & Corrupt Recovery Test
    console.log("\n6. Validando concorrência e recuperação de banco de dados:");
    await writeDb({ jobs: [], logs: [] });
    const updates = Array.from({ length: 20 }).map((_, idx) => 
      updateDb((db) => {
        db.logs.push(`Log Entry ${idx + 1}`);
      })
    );
    await Promise.all(updates);
    const finalDb = await readDb();
    assert(finalDb.logs.length === 20, "20 atualizações simultâneas no banco foram gravadas sem perda de dados ou corrupção");

    fs.writeFileSync(path.join(tempDir, 'db.json'), '{broken-json', 'utf-8');
    const recoveredDb = await readDb();
    const corruptBackups = fs.readdirSync(tempDir).filter((f) => f.startsWith('db.corrupt-'));
    assert(Array.isArray(recoveredDb.jobs) && recoveredDb.jobs.length === 0 && corruptBackups.length >= 1, "Banco corrompido é isolado em backup e recuperado limpo");

    // 7. Security Path Traversal Tests (resolveOutputPath)
    console.log("\n7. Validando segurança e path traversal (resolveOutputPath):");
    assert(resolveOutputPath("../../package") === null, "Path traversal '../../package' deve retornar null");
    assert(resolveOutputPath("a/../b") === null, "Path traversal 'a/../b' deve retornar null");
    assert(resolveOutputPath("..") === null, "Path traversal '..' deve retornar null");
    assert(resolveOutputPath("") === null, "String vazia deve retornar null");
    assert(resolveOutputPath("a b") === null, "Espaço em branco 'a b' deve retornar null");

    const validPath = resolveOutputPath("abc-123");
    const expectedOutputsDir = path.resolve(tempDir, 'outputs');
    assert(Boolean(validPath && validPath.startsWith(expectedOutputsDir) && validPath.endsWith('abc-123.xml')), "ID válido 'abc-123' deve retornar caminho dentro de OUTPUTS_DIR");

    // Prep environment PATH to include mock nmap binary
    const fixturesBinDir = path.resolve('tests/fixtures/bin');
    const originalPath = process.env.PATH;
    process.env.PATH = `${fixturesBinDir}:${process.env.PATH}`;

    // 8. Race Condition Test (6 sequential scans for profile 'os')
    console.log("\n8. Validando teste de corrida (6 scans rápidos com nmap falso no PATH):");
    await writeDb({ jobs: [], logs: [] });

    const raceJobIds: string[] = [];
    for (let i = 1; i <= 6; i++) {
      const id = `race-test-${i}-${Date.now()}`;
      const target = `127.0.0.${i}`;
      raceJobIds.push(id);

      await updateDb((db) => {
        db.jobs.push({
          id,
          target,
          type: 'os',
          speed: 'T4',
          status: 'queued',
          queued_at: new Date().toISOString(),
          start_time: null,
          end_time: null
        });
      });

      runScan(id, target, 'os', 'T4').catch(console.error);
    }

    // Poll DB until all 6 jobs finish
    let raceDone = false;
    const raceStart = Date.now();
    while (Date.now() - raceStart < 10000) {
      const db = await readDb();
      const activeJobs = db.jobs.filter((j: any) => raceJobIds.includes(j.id) && (j.status === 'running' || j.status === 'queued'));
      if (activeJobs.length === 0) {
        raceDone = true;
        break;
      }
      await new Promise((r) => setTimeout(r, 100));
    }

    const dbAfterRace = await readDb();
    const raceJobs = dbAfterRace.jobs.filter((j: any) => raceJobIds.includes(j.id));
    const allFailed = raceJobs.length === 6 && raceJobs.every((j: any) => j.status === 'failed');
    const noneRunning = raceJobs.every((j: any) => j.status !== 'running' && j.status !== 'queued');

    assert(raceDone && allFailed && noneRunning, "Todos os 6 scans 'os' terminaram como 'failed' sem travar a fila em 'running'");

    // Ensure queue is fully idle before starting timeout test
    await processQueue();

    // 9. Timeout Test (SCAN_TIMEOUT_MIN=0.03)
    console.log("\n9. Validando teste de timeout (SCAN_TIMEOUT_MIN=0.03 no alvo 10.9.9.9):");
    process.env.SCAN_TIMEOUT_MIN = '0.03';

    const timeoutJobId = `timeout-test-${Date.now()}`;
    const timeoutTarget = '10.9.9.9';

    await updateDb((db) => {
      db.jobs.push({
        id: timeoutJobId,
        target: timeoutTarget,
        type: 'fast',
        speed: 'T4',
        status: 'queued',
        queued_at: new Date().toISOString(),
        start_time: null,
        end_time: null
      });
    });

    runScan(timeoutJobId, timeoutTarget, 'fast', 'T4').catch(console.error);

    let timeoutDone = false;
    const timeoutStart = Date.now();
    while (Date.now() - timeoutStart < 12000) {
      const db = await readDb();
      const job = db.jobs.find((j: any) => j.id === timeoutJobId);
      if (job && (job.status === 'failed' || job.status === 'completed')) {
        timeoutDone = true;
        break;
      }
      await new Promise((r) => setTimeout(r, 200));
    }

    delete process.env.SCAN_TIMEOUT_MIN;
    const dbAfterTimeout = await readDb();
    const timeoutJob = dbAfterTimeout.jobs.find((j: any) => j.id === timeoutJobId);
    const isTimeoutFailed = timeoutJob?.status === 'failed' && timeoutJob?.stderr?.toLowerCase().includes('timeout');

    assert(timeoutDone && Boolean(isTimeoutFailed), "Job com timeout (10.9.9.9) finalizou como 'failed' com mensagem de Timeout em stderr");

    // 9b. Cancel Scan Test
    console.log("\n9b. Validando cancelamento de scan ativo (cancelScan):");
    const { cancelScan } = await import('../src/scanner/scanner.js');
    const cancelJobId = `cancel-test-${Date.now()}`;
    await updateDb((db) => {
      db.jobs.push({
        id: cancelJobId,
        target: '10.9.9.9',
        type: 'fast',
        speed: 'T4',
        status: 'queued',
        queued_at: new Date().toISOString(),
        start_time: null,
        end_time: null
      });
    });
    runScan(cancelJobId, '10.9.9.9', 'fast', 'T4').catch(console.error);
    await new Promise((r) => setTimeout(r, 250));
    const wasCancelled = await cancelScan(cancelJobId);
    const dbAfterCancel = await readDb();
    const cancelledJob = dbAfterCancel.jobs.find((j: any) => j.id === cancelJobId);
    assert(wasCancelled && cancelledJob?.status === 'cancelled', "Cancelamento encerrou o processo ativo e marcou status como 'cancelled'");

    // Reset PATH
    process.env.PATH = originalPath;

    // 10. Probe Web Test (> 64 KB page HTTP & HTTPS)
    console.log("\n10. Validando probeWeb para páginas > 64 KB (HTTP e HTTPS autoassinado):");

    // HTTP Server
    const bigPageHtml = '<html><head><title>Big Page HTTP Title</title></head><body>' + 'A'.repeat(200 * 1024) + '</body></html>';
    const httpServer = http.createServer((req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/html', 'Server': 'TestServer/1.0' });
      res.end(bigPageHtml);
    });

    await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', () => resolve()));
    const httpPort = (httpServer.address() as any).port;

    const httpProbeResult = await probeWeb('127.0.0.1', String(httpPort), 'http');
    assert(httpProbeResult.confirmed === true && httpProbeResult.title === 'Big Page HTTP Title' && httpProbeResult.bodyTruncated === true, "HTTP probeWeb em página de 200 KB retornou confirmed:true, título correto e bodyTruncated:true");
    httpServer.close();

    const invalidProbeResult = await probeWeb('bad target with spaces', '80', 'http');
    assert(invalidProbeResult.confirmed === false && Boolean(invalidProbeResult.error), "probeWeb com URL inválida retorna confirmed:false sem rejeitar Promise");

    // HTTPS Server with self-signed certificate
    let keyPem: string = '';
    let certPem: string = '';

    try {
      execSync('openssl req -x509 -newkey rsa:2048 -keyout /tmp/test-key.pem -out /tmp/test-cert.pem -days 1 -nodes -subj "/CN=localhost" 2>/dev/null');
      keyPem = fs.readFileSync('/tmp/test-key.pem', 'utf-8');
      certPem = fs.readFileSync('/tmp/test-cert.pem', 'utf-8');
    } catch (e) {
      // Fallback self-signed cert string if openssl CLI fails
    }

    if (keyPem && certPem) {
      const bigPageHttpsHtml = '<html><head><title>Big Page HTTPS Title</title></head><body>' + 'B'.repeat(200 * 1024) + '</body></html>';
      const httpsServer = https.createServer({ key: keyPem, cert: certPem }, (req, res) => {
        res.writeHead(200, { 'Content-Type': 'text/html', 'Server': 'TestHTTPSServer/1.0' });
        res.end(bigPageHttpsHtml);
      });

      await new Promise<void>((resolve) => httpsServer.listen(0, '127.0.0.1', () => resolve()));
      const httpsPort = (httpsServer.address() as any).port;

      const httpsProbeResult = await probeWeb('127.0.0.1', String(httpsPort), 'https');
      assert(httpsProbeResult.confirmed === true && httpsProbeResult.title === 'Big Page HTTPS Title' && httpsProbeResult.tlsValid === false, "HTTPS probeWeb autoassinado em página de 200 KB retornou confirmed:true e tlsValid:false");
      httpsServer.close();
    } else {
      console.log("   - HTTPS probeWeb skipped (openssl não disponível para gerar cert)");
    }
  } finally {
    // Cleanup isolated temp dir
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch (e) {}
  }

  if (failed) {
    console.error("\n❌ ERRO: UM OU MAIS TESTES FALHARAM!");
    process.exit(1);
  } else {
    console.log("\n=== ✅ TODA A SUÍTE DE TESTES PASSOU COM SUCESSO ===");
    process.exit(0);
  }
}

validate().catch((err) => {
  console.error("FATAL TEST ERROR:", err);
  try {
    fs.rmSync(tempDir, { recursive: true, force: true });
  } catch (e) {}
  process.exit(1);
});
