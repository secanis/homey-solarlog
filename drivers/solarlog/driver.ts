import Homey from 'homey';
import type PairSession from 'homey/lib/PairSession';
import SolarLogApi from '../../lib/SolarLogApi';

interface ConnectData {
  ip?: string;
  password?: string;
}

export default class SolarLogDriver extends Homey.Driver {

  override async onInit(): Promise<void> {
    this.log('Solar-Log driver initialized');
  }

  override async onPair(session: PairSession): Promise<void> {
    session.setHandler('connect', async (data: ConnectData) => {
      const ip = data.ip?.trim();
      if (!ip) {
        throw new Error(this.homey.__('pair.ip_required'));
      }

      const api = new SolarLogApi(ip, data.password || null);
      await api.testConnection();
      const info = await api.getSystemInfo().catch((err) => {
        this.log('System info not available:', err instanceof Error ? err.message : err);
        return undefined;
      });

      const id = info?.serial ?? info?.mac ?? ip;
      return {
        name: 'Solar-Log',
        data: { id: `solarlog-${id}` },
        settings: {
          ip,
          password: data.password ?? '',
        },
      };
    });
  }

}
