import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { isDockerUnreachable } from './dockerAccess.js';

const execFileAsync = promisify(execFile);

const PUBLIC_IP_PATH = '/v1/publicip/ip';
const LOCAL_CONTROL_SERVER = 'http://127.0.0.1:8000';
const CHECK_TIMEOUT_MS = 4500;
const RESTART_TIMEOUT_MS = 60_000;
const RECONNECT_ATTEMPTS = 10;
const RECONNECT_DELAY_MS = 2000;

export interface VpnStatus {
  status: 'healthy' | 'warning' | 'unknown';
  label: string;
  detail: string;
  canSwitch: boolean;
}

interface VpnOptions {
  dockerComposeProject: string;
  gluetunUrl: string;
  gluetunApiKey: string;
}

const OFFLINE = {
  status: 'warning',
  label: 'VPN Offline',
  detail: 'No VPN connection confirmed',
} as const;

const NOT_CHECKED = {
  status: 'unknown',
  label: 'VPN Not Checked',
  detail: 'VPN status is not available',
} as const;

function describeAddress(body: string): Omit<VpnStatus, 'canSwitch'> {
  const data = JSON.parse(body) as { public_ip?: string; country?: string; city?: string };
  if (!data.public_ip) return OFFLINE;
  const label = [data.city, data.country].filter(Boolean).join(', ') || 'VPN';
  return {
    status: 'healthy',
    label,
    detail: `${label} · ${data.public_ip} · Killswitch On`,
  };
}

/** Reads the VPN state from Gluetun's control server, directly when its URL is set or through Docker. */
export class VpnService {
  constructor(private readonly opts: VpnOptions) {}

  async getStatus(): Promise<VpnStatus> {
    return this.opts.gluetunUrl ? this.checkOverHttp() : this.checkThroughDocker();
  }

  async switchNode(): Promise<{ vpnNode: string }> {
    // qBittorrent shares the network of Gluetun, so it has to restart after it
    for (const service of ['gluetun', 'qbittorrent']) {
      try {
        await this.docker(['restart', this.container(service)], RESTART_TIMEOUT_MS);
      } catch (err) {
        console.warn(`[vpn] could not restart ${service}:`, err);
        throw new Error(
          isDockerUnreachable(err) ? 'Docker is not available' : `Could not restart ${service}`
        );
      }
    }
    // The tunnel takes a few seconds to come back after the restart
    for (let attempt = 0; attempt < RECONNECT_ATTEMPTS; attempt++) {
      const vpn = await this.getStatus();
      if (vpn.status === 'healthy') return { vpnNode: vpn.label };
      await new Promise((resolve) => setTimeout(resolve, RECONNECT_DELAY_MS));
    }
    throw new Error('The VPN has not reconnected yet');
  }

  private container(service: string): string {
    return `${this.opts.dockerComposeProject}-${service}-1`;
  }

  private async docker(args: string[], timeout = CHECK_TIMEOUT_MS): Promise<string> {
    const { stdout } = await execFileAsync('docker', args, { timeout });
    return stdout;
  }

  private async checkOverHttp(): Promise<VpnStatus> {
    const [vpn, canSwitch] = await Promise.all([
      fetch(`${this.opts.gluetunUrl}${PUBLIC_IP_PATH}`, {
        headers: this.opts.gluetunApiKey ? { 'X-API-Key': this.opts.gluetunApiKey } : {},
        signal: AbortSignal.timeout(CHECK_TIMEOUT_MS),
      })
        .then(async (res) => (res.ok ? describeAddress(await res.text()) : OFFLINE))
        .catch(() => OFFLINE),
      this.docker(['version', '--format', '{{.Server.Version}}'])
        .then(() => true)
        .catch(() => false),
    ]);
    return { ...vpn, canSwitch };
  }

  private async checkThroughDocker(): Promise<VpnStatus> {
    try {
      const body = await this.docker([
        'exec',
        this.container('gluetun'),
        'wget',
        '-qO-',
        `${LOCAL_CONTROL_SERVER}${PUBLIC_IP_PATH}`,
      ]);
      return { ...describeAddress(body), canSwitch: true };
    } catch (err) {
      return isDockerUnreachable(err)
        ? { ...NOT_CHECKED, canSwitch: false }
        : { ...OFFLINE, canSwitch: !/no such container/i.test(String(err)) };
    }
  }
}
