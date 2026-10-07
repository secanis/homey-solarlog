import Homey from 'homey';
import type PairSession from 'homey/lib/PairSession';
import SolarLogApi from '../../lib/SolarLogApi';

interface ConnectData {
  address?: string;
  username?: string;
  password?: string;
}

class SolarLogDriver extends Homey.Driver {

  override async onInit(): Promise<void> {
    this.log('Solar-Log driver initialized');
  }

  override async onPair(session: PairSession): Promise<void> {
    session.setHandler('connect', async (data: ConnectData) => {
      const address = data.address?.trim();
      if (!address) {
        throw new Error(this.homey.__('pair.address_required'));
      }

      const auth = data.username ? { username: data.username, password: data.password ?? '' } : null;
      const api = new SolarLogApi(address, auth);
      await api.testConnection();
      const info = await api.getSystemInfo().catch((err) => {
        this.log('System info not available:', err instanceof Error ? err.message : err);
        return undefined;
      });

      const id = info?.serial ?? info?.mac ?? address;
      return {
        name: 'Solar-Log',
        data: { id: `solarlog-${id}` },
        settings: {
          address,
          auth_username: data.username ?? '',
          auth_password: data.password ?? '',
        },
      };
    });
  }

}

export = SolarLogDriver;
