# Wiltshire and Hampshire rivers: initial data audit

Checked 28 December 2026. This is an initial audit of the Environment Agency (EA) flood-monitoring API, not a complete survey of all hydrology, pollution or ecological datasets.

The EA provides this beta API under the Open Government Licence v3, without registration. Required attribution is displayed in the prototype. [EA API reference](https://environment.data.gov.uk/flood-monitoring/doc/reference); [licence](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/).

| River | Selected level stations (EA IDs) | Selected flow station | Live snapshot result |
|---|---|---|---|
| Hampshire Avon | Salisbury Ashley Road 43165; Amesbury 43113 | Amesbury WISKI 432130 (EA Hydrology) | Level, 15-minute flow and daily mean flow returned observations |
| Nadder | Tisbury 43108; Wilton 43109 | Wilton WISKI 432210 (EA Hydrology) | Level, 15-minute flow and daily mean flow returned observations |
| Wylye | South Newton 43111; Brixton Deverill 43116 | Brixton Deverill 432310 | Two levels and flow returned observations |
| Bourne | Tidworth Manor Bridge 43157; Idmiston 43158 | Salisbury Bourne WISKI 432420 (EA Hydrology) | Level, 15-minute flow and daily mean flow returned observations |
| Ebble | Nunton Bridge 43120; Ebbesbourne Wake 43177 | Nunton Bridge 432520 | Two levels and flow returned observations |
| Test (added 30 December) | Wherwell E13810; Stockbridge Side E13533; Longbridge E13363 | Testwood 3327SE | See below |
| Itchen (added 30 December) | Easton 3101SE; Winchester City Mill E12450; Allbrook weir E12430 | Allbrook and Highbridge summed flow E12446 | See below |

The Test and Itchen gauges come from the EA flood-monitoring API's "Test and Itchen" catchment. Stockbridge Side is on a side channel: on 30 December the Stockbridge Main gauge (E13523) returned no readings relative to its local gauge datum, only heights above sea level. For the same reason Winchester uses City Mill rather than Durngate (E12460), which returned no gauge-relative readings. The Itchen flow is the EA's own sum for the Allbrook and Highbridge channels, not a figure calculated here. The private diary's river list and database rule still cover only the original five rivers.

The 2026-12-28 14:25 UTC refresh returned latest readings and nonempty histories for all 18 selected measures: ten EA flood-monitoring levels, two EA flood-monitoring flows and six EA Hydrology flows. The earlier 14:19 refresh had a missing latest value and five timed-out histories. All readings retain their own timestamps; a nonempty history does not imply gap-free coverage.

## Flow investigation: other three rivers

The [NRFA station metadata service](https://nrfaapps.ceh.ac.uk/nrfa/nrfa-api.html) identifies **Avon at Amesbury** as NRFA 43005 / EA WISKI 432130, **Nadder at Wilton** as NRFA 43006 / EA WISKI 432210, and **Bourne at Salisbury Bourne** as NRFA 43026 / EA WISKI 432420. While those WISKI IDs returned 404 when used as flood-monitoring station IDs, the [EA Hydrology API](https://environment.data.gov.uk/hydrology/doc/reference) resolves all three via `station.wiskiID` and provides 15-minute instantaneous and daily-mean flow measures. Its response metadata identifies the Open Government Licence v3. The app includes these as distinct series, preserves source quality/completeness and links to each measure.

On 28 December, the latest Hydrology instantaneous values were timestamped 28 December 13:30, while latest daily means were dated 26 December 09:00; all were marked `Unchecked` and daily means were marked `Complete`. `Complete` concerns completeness, not quality approval. The service's JSON returned timestamps without timezone offsets. The [EA confirms that its hydrological data are recorded in GMT year-round](https://environment.data.gov.uk/support/faqs/275875350/275875667); the app preserves the original strings and interprets zone-free Hydrology timestamps as GMT. The [EA defines a water day](https://environment.data.gov.uk/support/faqs/275875350/275875633) from 09:00 GMT through 08:59 the following day, and its example associates the daily mean with the starting date. The daily cards show the beginning of that interval, not a momentary measurement.

The separate [NRFA API licence](https://eidc.ceh.ac.uk/licences/nrfa-data-terms-and-conditions-for-api-access-to-time-series-data-and-metadata) limits internet downloads and permits only limited secure temporary caching for up to 30 days, with further conditions. NRFA time-series values have therefore not been integrated into the static, downloadable snapshot. NRFA was used only for station-identification research; its archived flows should not be treated as open-government-licensed EA API data.

## Station identification and measurement semantics

Level station river names were checked against the EA station catalogue, using only the Hampshire Avon catchment; this avoids confusing the Hampshire Avon with the Bristol Avon or the Salisbury Bourne with the Test catchment's Bourne Rivulet. Flow stations often omit river names. The EA links [Brixton Deverill level station 43116 to WISKI 432310](https://environment.data.gov.uk/flood-monitoring/id/stations/43116.html), corroborated by the [National River Flow Archive](https://nrfa.ceh.ac.uk/data/station/info/43029). The EA links [Nunton Bridge station 43120 to WISKI 432520](https://environment.data.gov.uk/flood-monitoring/id/stations/43120.html); [432520's measure](https://environment.data.gov.uk/flood-monitoring/id/stations/432520.html) is flow. These are separate API station identifiers; the app displays them separately.

The collector selects one 15-minute instantaneous stage measure per level station, preferring mASD if offered, and flow in m³/s. The unit and timestamp are preserved per measure. Gauge-relative level values should not be directly compared across gauges; flow and level are different quantities. The prototype does not infer discharge, trends or flood risk.

## Recency and limitations

The EA says readings are usually measured every 15 minutes, but telemetry transfer often occurs only once or twice daily and individual measurements may update at different rates. The API documents recent readings for up to four weeks. A 28-day collection returned history for all 12 selected measures; the first and last timestamps are visible in the app. Missing intervals exist, so the charts break lines for gaps exceeding 45 minutes. The collector rejects a response advertising a next page rather than displaying a potentially truncated series; automatic pagination is not yet implemented. Historical archives and the [National River Flow Archive](https://nrfa.ceh.ac.uk/data/search) need separate review before presenting long-term series.

Latest is not the same as current: the page shows the snapshot collection time and each observation time, and flags timestamps more than 48 hours old (for daily means this is measured from the start of the water day). This is a display threshold, not an EA quality assessment. No independent validation or water-quality inference has been performed. The collector retries temporary connection errors, timeouts, rate limits and selected server errors twice with bounded delays, with two concurrent workers. Failed individual readings and histories use clearly labelled previous cached data when the exact same measure is available; otherwise they remain unavailable. A completely failed run preserves the previous snapshot. Retries cannot guarantee the upstream service has data.

## Next audit steps

- Check the meaning of individual quality flags before combining series with other sources.
- Add tested pagination, scheduled collection and robust long-term historical storage before extending chart coverage beyond the current 28-day snapshot.
- Audit EA hydrology, groundwater, weather, water-quality, storm-overflow and ecology sources individually, including licence and temporal limitations.
- Check the platform's freshness against the supplier, monitor failure rates and establish a central scheduler before public deployment.
