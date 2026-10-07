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

## Requirements

The app reads the official **Open JSON interface** (`/getjp`), which does not use the Solar-Log login. Enable it in the Solar-Log web interface under *Configuration → System → Access control → Open JSON interface*.

The address can be an IP address, a host name (optionally with port) or a full URL. If the Solar-Log is behind a reverse proxy with HTTP Basic auth, username and password can be configured.

System information and the forecast come from non-official objects. Depending on the firmware and on whether the user area is password protected, the Solar-Log may not return them; the app then simply hides those values.

## Development

```sh
npm install -g homey
npm install
homey app run
```

`homey app validate --level publish` checks the app against the store requirements.

Object IDs are documented in the [ioBroker Solar-Log adapter](https://github.com/iobroker-community-adapters/ioBroker.solarlog/blob/master/docs/solarlog_dataobjects.md).

## Image credits

App image: [Image by wirestock on Magnific](https://www.magnific.com/free-photo/aerial-view-private-house-with-solar-panels-roof_10292215.htm).
