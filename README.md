# Solar-Log for Homey

Brings the production data of a [Solar-Log](https://www.solar-log.com) PV monitoring system to Homey over the local network.

The app only covers solar **production**. Grid import, export and household consumption belong to a dedicated smart meter integration, and individual consumers such as charging stations to their own integrations. The consumption values of the Solar-Log are therefore not used.

## Values

| Capability | Source |
| --- | --- |
| AC power, AC voltage | Live data (101, 103) |
| DC power, DC voltage | Live data (102, 104) |
| DC current | Calculated: DC power / DC voltage |
| Yield today, yesterday, month, year | Live data (105–108) |
| Total yield (used by Homey Energy) | Live data (109) |
| Utilization | Calculated: AC power / installed power (116) |
| Inverter efficiency | Calculated: AC power / DC power, above 100 W DC |
| Target yield and progress (month, year) | Forecast configured in the Solar-Log (152, 161, 162), only shown when set up |

Serial number, firmware, MAC address, installation date and installed power are shown in the device settings.

Password-protected Solar-Logs are supported, including firmware versions that require a bcrypt-hashed password.

## Development

```sh
npm install -g homey
npm install
homey app run
```

`homey app validate --level publish` checks the app against the store requirements.

Object IDs are documented in the [ioBroker Solar-Log adapter](https://github.com/iobroker-community-adapters/ioBroker.solarlog/blob/master/docs/solarlog_dataobjects.md).
