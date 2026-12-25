# DensityAlt

**A free density altitude calculator with live airport weather**, plus a small set of other calculators and short guides for pilots.

🔗 **Live:** [densityalt.com](https://densityalt.com)

![DensityAlt](og-image.png)

## ⚠️ Disclaimer

**Educational estimates only.** DensityAlt is **not for flight planning, dispatch, weight-and-balance, or medical use.** The physiological models are for healthy, unacclimatized adults at acute exposure and will not match any individual. Always fly the numbers in your POH/AFM and current official weather. Use of this tool is at your own risk.

## License

The **code** is released under the [MIT License](LICENSE) — reuse it, learn from it, build on it. Two bundled parts in `netlify/lib/` keep their own licences: resvg (MPL 2.0) and the Inter fonts (SIL Open Font License).

The **"DensityAlt" name, logo, favicon, and Open Graph image are not covered by the MIT license** and remain trademarks/brand assets of their owner. If you fork this, please ship it under your own name and branding.

## What's inside

**Calculators** (one page each, listed at `/calculators`)

- **Density altitude** (homepage): field elevation, temperature and altimeter setting to pressure altitude, ISA deviation and density altitude, with live METAR lookup by ICAO code worldwide or US FAA ID.
- **Atmosphere & hypoxia explorer**: drag an aircraft up a 0–65,000 ft column and watch pressure, density, temperature and blood-oxygen saturation (SpO₂) change.
- **Pressure altitude**, **ISA deviation** (with an ISA table), **true airspeed**, **cloud base**, **freezing level**, **crosswind** and **pivotal altitude**.
- **Oxygen at altitude**: effective oxygen and estimated SpO₂ by altitude.
- **Cabin altitude**: the lowest cabin altitude a representative maximum pressure differential can hold.
- **Takeoff & landing distance**: Koch-chart style estimate of the density altitude penalty.
- **Horsepower at altitude** and the **power curve**, with the region of reversed command.

**Live pages**

- **Hot & High**: live density altitude at about 400 high, hot US airports, plus the 50 paved ones with the highest summer density altitude.
- **Airport badge**: an embeddable live density altitude badge (SVG, PNG for email, iframe card).

**Guides** (`/learn`): density altitude, takeoff performance, types of altitude, the region of reversed command and the FAA oxygen rules.

**About** (`/about`): who makes it, where every number comes from, and a feedback form.

## Tech

- **Vanilla HTML + CSS + JavaScript**: one HTML file per page, a shared `app.js` and `styles.css`. No framework and no build step.
- The pictures are hand-drawn on `<canvas>` or as inline SVG, and the altitude bar under a result is plain HTML.
- Keep it simple: one column, one card per page, one sentence under a result, and a four-item menu.
- **Netlify functions** (`netlify/functions`) serve the weather proxy, the Hot & High board and the badge. The PNG badge uses a bundled copy of resvg (WebAssembly) and Inter; see `netlify/lib/resvg/README.md`.

## How the numbers are computed

- **Atmosphere** — International Standard Atmosphere (ISA): the barometric formula in the troposphere, and the isothermal layer above the tropopause.
- **Blood oxygen** — alveolar gas equation feeding the Severinghaus SpO₂ relation; tuned to published acute-exposure SaO₂ data.
- **Density altitude** — `PA = elev + (29.92 − altimeter)·1000`, then `DA = PA + 120·(OAT − ISA temp)`.
- **Horsepower** — Gagg–Farrar relation `HP ≈ rated·(1.132σ − 0.132)`, σ = density ratio.
- **Power curve** — parabolic drag polar `C_D = C_D0 + C_L²/(πAR·e)`; power required = drag × TAS (1g level flight at gross weight).
- **Cabin altitude** — `cabin_P = min(sea level, ambient + ΔP)`, inverted to an altitude.

## Data

- **Airports** (`netlify/lib/airports.json`): FAA airport data (NASR, 24 December 2026 cycle) for US fields; [OurAirports](https://ourairports.com/data/) (public domain) elsewhere, every elevation checked against a terrain model and nearly 60 major airports against national AIPs.
- **Weather**: METARs from [aviationweather.gov](https://aviationweather.gov/data/api/); [Open-Meteo](https://open-meteo.com/) where no current METAR is within 25 nm.

## References

- FAA *Pilot's Handbook of Aeronautical Knowledge* (FAA-H-8083-25) and *Airplane Flying Handbook* (FAA-H-8083-3) — density altitude, the FAR 91.211 oxygen rules, and the power curve / region of reversed command.
- J.D. Anderson, *Introduction to Flight* — parabolic drag polar and the power-required curve.
- Alveolar gas equation + Severinghaus SpO₂ relation, with acute-exposure SaO₂ figures from high-altitude physiology literature (e.g. J.B. West).
- Power-curve V-speeds from the aircraft handbooks (Cessna 152 and 172S, Piper Archer, Diamond DA40, Cirrus SR22), in calibrated knots.
- FAA *Density Altitude* pamphlet (FAA-P-8740-2) — the Koch chart behind the takeoff tool.

## Contributing

Found a wrong number, an airport that won't look up, or have a tool idea? Open an issue.
