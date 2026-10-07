import Homey from 'homey';
import SolarLogApi, { SolarLogLiveData, SolarLogSystemInfo } from '../../lib/SolarLogApi';

interface Settings {
  address: string;
  auth_username: string;
  auth_password: string;
  poll_interval: number;
}

const DEFAULT_POLL_INTERVAL = 30;
const SYSTEM_INFO_INTERVAL_MS = 6 * 60 * 60 * 1000;
const MAX_FAILURES_BEFORE_UNAVAILABLE = 3;
// Below this DC power the AC/DC ratio is dominated by measurement noise and timing
const MIN_DC_POWER_FOR_EFFICIENCY = 100;

const TARGET_CAPABILITIES = [
  'pv_target.month',
  'pv_target_progress.month',
  'pv_target.year',
  'pv_target_progress.year',
];

class SolarLogDevice extends Homey.Device {
  private api!: SolarLogApi;
  private pollTimer: NodeJS.Timeout | null = null;
  private infoTimer: NodeJS.Timeout | null = null;
  private failures = 0;
  private systemInfo: SolarLogSystemInfo = {};

  override async onInit(): Promise<void> {
    await this.migrateCapabilities();

    const settings = this.getSettings() as Settings;
    this.api = createApi(settings);

    await this.refreshSystemInfo();
    this.infoTimer = this.homey.setInterval(() => this.refreshSystemInfo(), SYSTEM_INFO_INTERVAL_MS);
    this.startPolling(settings.poll_interval);

    this.log(`Solar-Log device initialized (${settings.address})`);
  }

  override async onSettings({ newSettings, changedKeys }: {
    oldSettings: { [key: string]: boolean | string | number | undefined | null };
    newSettings: { [key: string]: boolean | string | number | undefined | null };
    changedKeys: string[];
  }): Promise<string | void> {
    const settings = newSettings as unknown as Settings;

    if (changedKeys.some((key) => ['address', 'auth_username', 'auth_password'].includes(key))) {
      const api = createApi(settings);
      // Throwing rejects the new settings and shows the message to the user
      await api.testConnection();
      this.api = api;
      this.homey.setTimeout(() => this.refreshSystemInfo(), 0);
    }

    this.startPolling(settings.poll_interval);
  }

  override async onUninit(): Promise<void> {
    this.stopTimers();
  }

  override async onDeleted(): Promise<void> {
    this.stopTimers();
  }

  private stopTimers(): void {
    if (this.pollTimer) this.homey.clearTimeout(this.pollTimer);
    if (this.infoTimer) this.homey.clearInterval(this.infoTimer);
    this.pollTimer = null;
    this.infoTimer = null;
  }

  private startPolling(intervalSeconds: number | undefined): void {
    if (this.pollTimer) this.homey.clearTimeout(this.pollTimer);
    const intervalMs = (intervalSeconds || DEFAULT_POLL_INTERVAL) * 1000;

    const poll = async (): Promise<void> => {
      await this.poll();
      this.pollTimer = this.homey.setTimeout(poll, intervalMs);
    };
    this.pollTimer = this.homey.setTimeout(poll, 0);
  }

  private async poll(): Promise<void> {
    try {
      const live = await this.api.getLiveData();
      await this.updateCapabilities(live);

      this.failures = 0;
      if (!this.getAvailable()) await this.setAvailable();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.failures++;
      this.error(`Poll failed (${this.failures}):`, message);

      if (this.failures >= MAX_FAILURES_BEFORE_UNAVAILABLE && this.getAvailable()) {
        await this.setUnavailable(message).catch(this.error);
      }
    }
  }

  private async refreshSystemInfo(): Promise<void> {
    try {
      this.systemInfo = await this.api.getSystemInfo();
    } catch (error) {
      this.error('Could not read system info:', error instanceof Error ? error.message : error);
      return;
    }

    const info = this.systemInfo;
    const labels: Record<string, string> = {
      info_serial: info.serial ?? '-',
      info_firmware: info.firmware ?? '-',
      info_mac: info.mac ?? '-',
      info_install_date: info.installDate ?? '-',
      info_installed_power: info.installedPower ? `${(info.installedPower / 1000).toFixed(2)} kWp` : '-',
    };
    const changed = Object.entries(labels).filter(([key, value]) => this.getSetting(key) !== value);
    if (changed.length > 0) {
      await this.setSettings(Object.fromEntries(changed)).catch(this.error);
    }

    // The forecast is optional in the Solar-Log configuration, only show it when it is set up
    const hasForecast = this.yearTarget() !== null;
    for (const capability of TARGET_CAPABILITIES) {
      if (hasForecast && !this.hasCapability(capability)) {
        await this.addCapability(capability).catch(this.error);
      } else if (!hasForecast && this.hasCapability(capability)) {
        await this.removeCapability(capability).catch(this.error);
      }
    }
  }

  private async updateCapabilities(live: SolarLogLiveData): Promise<void> {
    // Some inverters do not report DC values at all; show "no value" instead of a misleading 0
    const dcAvailable = !(live.pac > 0 && live.pdc === 0 && live.udc === 0);
    const current = live.udc >= 1 ? live.pdc / live.udc : 0;
    const efficiency = live.pdc >= MIN_DC_POWER_FOR_EFFICIENCY && live.pac > 0
      ? Math.min(100, (live.pac / live.pdc) * 100)
      : null;

    const installedPower = live.installedPower || this.systemInfo.installedPower || 0;
    const utilization = installedPower > 0 ? (live.pac / installedPower) * 100 : null;

    const values: Record<string, number | null> = {
      measure_power: live.pac,
      'meter_power.today': live.yieldDay / 1000,
      'meter_power.yesterday': live.yieldYesterday / 1000,
      'meter_power.month': live.yieldMonth / 1000,
      'meter_power.year': live.yieldYear / 1000,
      'measure_power.dc': dcAvailable ? live.pdc : null,
      'measure_voltage.dc': dcAvailable ? live.udc : null,
      'measure_current.dc': dcAvailable ? round(current, 2) : null,
      'measure_voltage.ac': live.uac,
      pv_utilization: utilization === null ? null : round(utilization, 1),
      inverter_efficiency: efficiency === null ? null : round(efficiency, 1),
    };

    // Homey Energy expects a cumulative meter; ignore the 0 or lower values a Solar-Log can
    // report briefly after a restart
    const totalKwh = live.yieldTotal / 1000;
    const previousTotal = this.getCapabilityValue('meter_power') as number | null;
    if (totalKwh > 0 && (previousTotal === null || totalKwh >= previousTotal)) {
      values.meter_power = totalKwh;
    }

    const yearTarget = this.yearTarget();
    const monthTarget = this.monthTarget();
    if (yearTarget !== null && monthTarget !== null) {
      values['pv_target.year'] = round(yearTarget, 0);
      values['pv_target.month'] = round(monthTarget, 0);
      values['pv_target_progress.year'] = round((live.yieldYear / 1000 / yearTarget) * 100, 1);
      values['pv_target_progress.month'] = round((live.yieldMonth / 1000 / monthTarget) * 100, 1);
    }

    for (const [capability, value] of Object.entries(values)) {
      if (!this.hasCapability(capability)) continue;
      await this.setCapabilityValue(capability, value).catch(this.error);
    }
  }

  private yearTarget(): number | null {
    const { installedPower, targetYieldPerKwp } = this.systemInfo;
    if (!installedPower || !targetYieldPerKwp) return null;
    return targetYieldPerKwp * (installedPower / 1000);
  }

  private monthTarget(): number | null {
    const yearTarget = this.yearTarget();
    // Apps run in UTC, use the month in the user's timezone
    const month = Number(new Intl.DateTimeFormat('en', {
      month: 'numeric',
      timeZone: this.homey.clock.getTimezone(),
    }).format(new Date())) - 1;
    const share = this.systemInfo.monthlyDistribution?.[month];
    if (yearTarget === null || !share) return null;
    return (share / 100) * yearTarget;
  }

  /** Align the capabilities of existing devices with the current driver manifest. */
  private async migrateCapabilities(): Promise<void> {
    const wanted: string[] = this.driver.manifest.capabilities;
    for (const capability of this.getCapabilities()) {
      if (!wanted.includes(capability)) {
        this.log('Removing capability', capability);
        await this.removeCapability(capability).catch(this.error);
      }
    }
    for (const capability of wanted) {
      if (!this.hasCapability(capability) && !TARGET_CAPABILITIES.includes(capability)) {
        this.log('Adding capability', capability);
        await this.addCapability(capability).catch(this.error);
      }
    }
  }
}

function createApi(settings: Settings): SolarLogApi {
  const auth = settings.auth_username
    ? { username: settings.auth_username, password: settings.auth_password ?? '' }
    : null;
  return new SolarLogApi(settings.address ?? '', auth);
}

function round(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

export = SolarLogDevice;
