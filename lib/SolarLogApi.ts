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

export interface BasicAuth {
  username: string;
  password: string;
}

export default class SolarLogApi {
  private readonly baseUrl: string;
  private readonly authorization: string | null;

  /**
   * @param address IP address or host name, optionally with port, or a full http(s) URL
   *   (e.g. when the Solar-Log is behind a reverse proxy)
   * @param auth optional HTTP Basic auth credentials, only needed for a reverse proxy
   */
  constructor(address: string, auth: BasicAuth | null = null) {
    const trimmed = address.trim().replace(/\/+$/, '');
    this.baseUrl = /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
    this.authorization = auth?.username
      ? `Basic ${Buffer.from(`${auth.username}:${auth.password}`).toString('base64')}`
      : null;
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
   * because availability differs between models and firmware versions, and the Solar-Log denies
   * them when the user area is password protected.
   */
  async getSystemInfo(): Promise<SolarLogSystemInfo> {
    const result = await this.query(INFO_QUERY);

    const str = (value: unknown): string | undefined => {
      if (value === null || value === undefined || containsAccessDenied(value)) return undefined;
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
    const live = await this.getLiveData();
    if (!live.lastUpdate) {
      throw new Error('Unexpected response, is the Open JSON interface enabled?');
    }
    return live;
  }

  private async query(payload: JsonObject): Promise<JsonObject> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (this.authorization) {
      headers.Authorization = this.authorization;
    }

    let response: Response;
    try {
      response = await fetch(`${this.baseUrl}/getjp`, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (error) {
      if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
        throw new Error('Request to Solar-Log timed out');
      }
      throw error;
    }

    if (response.status === 401) {
      throw new Error('HTTP 401, please check the Basic auth credentials');
    }
    if (!response.ok) {
      throw new Error(`HTTP error ${response.status}`);
    }

    const text = await response.text();
    let result: JsonObject;
    try {
      result = JSON.parse(text) as JsonObject;
    } catch {
      throw new Error(`Invalid JSON from Solar-Log: ${text.substring(0, 100)}`);
    }

    // The live object is denied when the Open JSON interface is disabled
    if (containsAccessDenied((result['801'] as JsonObject | undefined)?.['170'])) {
      throw new Error('Access denied, please enable the Open JSON interface in the Solar-Log');
    }
    return result;
  }
}

function containsAccessDenied(value: unknown): boolean {
  if (typeof value === 'string') return value.includes('ACCESS DENIED');
  if (value && typeof value === 'object') return Object.values(value).some(containsAccessDenied);
  return false;
}
