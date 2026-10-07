import bcrypt from 'bcryptjs';

/**
 * Production values from the official Solar-Log Open JSON object {"801":{"170":null}}.
 * Consumption fields (110-115) are deliberately not exposed: they depend on optional
 * consumption meters and are not reliable enough to build on.
 */
export interface SolarLogLiveData {
  lastUpdate: string;    // 100: timestamp of the last Solar-Log update ("dd.mm.yy HH:MM:SS")
  pac: number;           // 101: AC output power (W)
  pdc: number;           // 102: DC input power (W)
  uac: number;           // 103: AC voltage (V)
  udc: number;           // 104: DC voltage (V)
  yieldDay: number;      // 105: production today (Wh)
  yieldYesterday: number; // 106: production yesterday (Wh)
  yieldMonth: number;    // 107: production this month (Wh)
  yieldYear: number;     // 108: production this year (Wh)
  yieldTotal: number;    // 109: lifetime production (Wh)
  installedPower: number; // 116: installed generator power (Wp)
}

export interface SolarLogSystemInfo {
  serial?: string;
  mac?: string;
  firmware?: string;
  installDate?: string;
  installedPower?: number;      // 161: installed generator power (Wp)
  targetYieldPerKwp?: number;   // 162: expected annual yield (kWh/kWp)
  monthlyDistribution?: number[]; // 152: share of the annual target per month (%)
}

type JsonObject = Record<string, unknown>;

const LIVE_QUERY = { 801: { 170: null } };
const INFO_QUERY = {
  152: null,
  161: null,
  162: null,
  617: null,
  706: null,
  800: { 160: null },
  801: { 101: null },
};

const TIMEOUT_MS = 10000;

export class SolarLogAccessDeniedError extends Error {}

export default class SolarLogApi {
  private readonly baseUrl: string;
  private readonly password: string | null;
  private token = '';

  constructor(host: string, password: string | null = null) {
    this.baseUrl = `http://${host.trim().replace(/^https?:\/\//, '').replace(/\/+$/, '')}`;
    this.password = password || null;
  }

  async getLiveData(): Promise<SolarLogLiveData> {
    const result = await this.query(LIVE_QUERY);
    const data = (result['801'] as JsonObject | undefined)?.['170'];
    if (!data || typeof data !== 'object') {
      throw new Error('Invalid response from Solar-Log');
    }

    const values = data as JsonObject;
    const num = (key: number): number => {
      const value = Number(values[key]);
      return Number.isFinite(value) ? value : 0;
    };

    return {
      lastUpdate: String(values[100] ?? ''),
      pac: num(101),
      pdc: num(102),
      uac: num(103),
      udc: num(104),
      yieldDay: num(105),
      yieldYesterday: num(106),
      yieldMonth: num(107),
      yieldYear: num(108),
      yieldTotal: num(109),
      installedPower: num(116),
    };
  }

  /**
   * Non-official objects, discovered from the Solar-Log web interface. Every field is optional
   * because availability differs between models and firmware versions.
   */
  async getSystemInfo(): Promise<SolarLogSystemInfo> {
    const result = await this.query(INFO_QUERY);

    const str = (value: unknown): string | undefined => {
      if (value === null || value === undefined) return undefined;
      const text = String(value).trim();
      return text && !text.startsWith('QUERY IMPOSSIBLE') ? text : undefined;
    };
    const num = (value: unknown): number | undefined => {
      const parsed = Number(value);
      return value !== null && value !== '' && Number.isFinite(parsed) ? parsed : undefined;
    };

    const distribution = Array.isArray(result['152'])
      ? (result['152'] as unknown[]).map((v) => Number(v))
      : undefined;

    return {
      serial: str(result['706']),
      mac: str(result['617']),
      firmware: str((result['801'] as JsonObject | undefined)?.['101']),
      installDate: str((result['800'] as JsonObject | undefined)?.['160']),
      installedPower: num(result['161']),
      targetYieldPerKwp: num(result['162']),
      monthlyDistribution: distribution?.length === 12 && distribution.every(Number.isFinite)
        ? distribution
        : undefined,
    };
  }

  async testConnection(): Promise<SolarLogLiveData> {
    return this.getLiveData();
  }

  private async query(payload: JsonObject, retry = true): Promise<JsonObject> {
    if (this.password && !this.token) {
      await this.login();
    }

    try {
      const result = await this.getjp(payload);
      if (containsAccessDenied(result)) {
        throw new SolarLogAccessDeniedError('Access denied');
      }
      return result;
    } catch (error) {
      if (!(error instanceof SolarLogAccessDeniedError)) throw error;
      if (!this.password) {
        throw new SolarLogAccessDeniedError('Access denied, the Solar-Log requires a password');
      }
      if (!retry) {
        throw new SolarLogAccessDeniedError('Access denied, please check the password');
      }
      // Session expired: log in again and retry once
      this.token = '';
      return this.query(payload, false);
    }
  }

  private async getjp(payload: JsonObject): Promise<JsonObject> {
    const response = await this.request('/getjp', `token=${this.token};preval=none;${JSON.stringify(payload)}`);
    if (response.status === 401 || response.status === 403) {
      throw new SolarLogAccessDeniedError(`HTTP ${response.status}`);
    }
    if (!response.ok) {
      throw new Error(`HTTP error ${response.status}`);
    }

    const text = await response.text();
    try {
      return JSON.parse(text) as JsonObject;
    } catch {
      throw new Error(`Invalid JSON from Solar-Log: ${text.substring(0, 100)}`);
    }
  }

  private async login(): Promise<void> {
    // 550/103: password must be bcrypt-hashed (newer firmware), 550/104: salt to hash with
    const params = await this.getjp({ 550: { 103: null, 104: null } });
    const loginParams = (params['550'] ?? {}) as JsonObject;
    const hashed = loginParams['103'] === 1 || loginParams['103'] === '1' || loginParams['103'] === true;
    const salt = typeof loginParams['104'] === 'string' ? loginParams['104'] : null;
    const password = hashed && salt ? bcrypt.hashSync(this.password ?? '', salt) : this.password;

    const response = await this.request('/login', `u=user&p=${password}`);
    if (!response.ok) {
      throw new SolarLogAccessDeniedError(`Login failed (HTTP ${response.status})`);
    }

    const cookie = response.headers.getSetCookie().join(';');
    const token = /SolarLog=([^;]+)/.exec(cookie)?.[1];
    if (!token) {
      throw new SolarLogAccessDeniedError('Login failed, please check the password');
    }
    this.token = token;
  }

  private async request(path: string, body: string): Promise<Response> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
      'X-Requested-With': 'XMLHttpRequest',
      'X-SL-CSRF-PROTECTION': '1',
    };
    if (this.token) {
      headers.Cookie = `SolarLog=${this.token}`;
    }

    try {
      return await fetch(`${this.baseUrl}${path}`, {
        method: 'POST',
        headers,
        body,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (error) {
      if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
        throw new Error('Request to Solar-Log timed out');
      }
      throw error;
    }
  }
}

function containsAccessDenied(value: unknown): boolean {
  if (typeof value === 'string') return value.includes('ACCESS DENIED');
  if (value && typeof value === 'object') return Object.values(value).some(containsAccessDenied);
  return false;
}
