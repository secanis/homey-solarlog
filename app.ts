import Homey from 'homey';

export default class SolarLogApp extends Homey.App {

  override async onInit(): Promise<void> {
    this.log('Solar-Log app initialized');
  }

}
