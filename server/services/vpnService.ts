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
const DOCKER_CHECK_TTL_MS = 30_000;

export interface VpnStatus {
  status: 'healthy' | 'warning' | 'unknown';
  label: string;
  detail: string;
  /** One or two words. */
  metric: string;
  /** Gluetun said that it has no connection, or it is not running. */
  isDown: boolean;
  canSwitch: boolean;
}

interface VpnOptions {
  gluetunContainer: string;
  qbitContainer: string;
  gluetunUrl: string;
  gluetunApiKey: string;
}

const OFFLINE = {
  status: 'warning',
  label: 'VPN Offline',
  detail: 'Not connected to the VPN',
  metric: 'Offline',
  isDown: true,
} as const;

/** Nobody could tell, which says nothing about the connection. */
const notChecked = (detail: string, status: VpnStatus['status'] = 'unknown') => ({
  status,
  label: 'VPN Not Checked',
  detail,
  metric: 'Not Checked',
  isDown: false,
});

function describeAddress(body: string): Omit<VpnStatus, 'canSwitch'> {
  const data = JSON.parse(body) as { public_ip?: string; country?: string; city?: string };
  if (!data.public_ip) return OFFLINE;
  const label = [data.city, data.country].filter(Boolean).join(', ') || 'VPN';
  return {
    status: 'healthy',
    label,
    detail: `${label} (${data.public_ip})`,
    metric: 'Connected',
    isDown: false,
  };
}

/** Reads the VPN state from Gluetun's control server, directly when its URL is set or through Docker. */
export class VpnService {
  private switching: Promise<{ vpnNode: string }> | null = null;
  private hasContainer = false;
  private dockerAvailableCache: { value: boolean; checkedAt: number } | null = null;

  constructor(private readonly opts: VpnOptions) {}

  /** Null when this host has no Gluetun. */
  async getStatus(): Promise<VpnStatus | null> {
    return this.opts.gluetunUrl ? this.checkOverHttp() : this.checkThroughDocker();
  }

  switchNode(): Promise<{ vpnNode: string }> {
    if (this.switching) return this.switching;
    const job = this.performSwitch().finally(() => {
      if (this.switching === job) this.switching = null;
    });
    this.switching = job;
    return job;
  }

  private async performSwitch(): Promise<{ vpnNode: string }> {
    // qBittorrent shares the network of Gluetun, so it has to restart after it
    for (const container of [this.opts.gluetunContainer, this.opts.qbitContainer]) {
      try {
        await this.docker(['restart', container], RESTART_TIMEOUT_MS);
      } catch (err) {
        console.warn(`[vpn] could not restart ${container}:`, err);
        throw new Error(
          isDockerUnreachable(err) ? 'Docker is not available' : `Could not restart ${container}`
        );
      }
    }
    // The tunnel takes a few seconds to come back after the restart
    for (let attempt = 0; attempt < RECONNECT_ATTEMPTS; attempt++) {
      const vpn = await this.getStatus();
      if (vpn?.status === 'healthy') return { vpnNode: vpn.label };
      await new Promise((resolve) => setTimeout(resolve, RECONNECT_DELAY_MS));
    }
    throw new Error('The VPN has not reconnected yet');
  }

  private async isDockerAvailable(): Promise<boolean> {
    const now = Date.now();
    if (this.dockerAvailableCache && now - this.dockerAvailableCache.checkedAt < DOCKER_CHECK_TTL_MS) {
      return this.dockerAvailableCache.value;
    }
    const available = await this.docker(['version', '--format', '{{.Server.Version}}'])
      .then(() => true)
      .catch(() => false);
    this.dockerAvailableCache = { value: available, checkedAt: now };
    return available;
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
        .then(async (res) => {
          if (res.ok) return describeAddress(await res.text());
          const isKeyWrong = res.status === 401 || res.status === 403;
          return notChecked(isKeyWrong ? 'The API key is wrong' : 'Gives no answer', 'warning');
        })
        .catch(() => notChecked('Does not answer', 'warning')),
      this.isDockerAvailable(),
    ]);
    return { ...vpn, canSwitch };
  }

  private async checkThroughDocker(): Promise<VpnStatus | null> {
    try {
      const body = await this.docker([
        'exec',
        this.opts.gluetunContainer,
        'wget',
        '-qO-',
        `${LOCAL_CONTROL_SERVER}${PUBLIC_IP_PATH}`,
      ]);
      this.hasContainer = true;
      return { ...describeAddress(body), canSwitch: true };
    } catch (err) {
      if (/no such container/i.test(String(err))) {
        this.hasContainer = false;
        return null;
      }
      if (/is not running/i.test(String(err))) return { ...OFFLINE, canSwitch: true };
      if (!isDockerUnreachable(err)) {
        return { ...notChecked('Does not say if it is connected'), canSwitch: true };
      }
      return this.hasContainer
        ? { ...notChecked('Docker does not answer'), canSwitch: false }
        : null;
    }
  }
}
