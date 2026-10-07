import Homey from 'homey';

class SolarLogApp extends Homey.App {

  override async onInit(): Promise<void> {
    this.log('Solar-Log app initialized');
  }

}

export = SolarLogApp;
