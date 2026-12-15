# Headway

A small web app for checking NJ Transit trains on a regular commute. It opens straight to your usual trip and shows how late each train is.

> Not affiliated with or endorsed by NJ Transit. Train data comes from NJ Transit's API, is shown as provided, and may not be accurate.

![Tests](https://github.com/eliasjamesbermudez/headway/actions/workflows/test.yml/badge.svg)

## Why

NJ Transit's app is built around trip planning. For a daily commute I want three things it makes awkward: my usual trip on open, the real delay up front, and an easy way to follow my train after it leaves. The delay is already in NJ Transit's data. This app just shows it.

## What it does

- **My trains:** the next four trains for your trip. A late train shows the scheduled time struck through, with the time adjusted for NJ Transit's reported delay beside it. One tap flips direction.
- **Alerts:** NJ Transit's alerts for the lines that serve your trip.
- **Data age:** shows when the data was fetched and warns when it's over a minute old.
- **Any trip with a direct train:** pick any two NJ Transit rail stations.

Next up: following a train you're on, stop by stop.

## How it works

A small Node.js server fetches data from NJ Transit's API and serves the web app, so your credentials stay on the server. No dependencies beyond Node.js 24.

## Run it

You need Node.js 24 and NJ Transit developer credentials ([register here](https://developer.njtransit.com/)).

```sh
cp .env.example .env          # then fill in your credentials
node --test                   # run the tests (no credentials needed)
node --env-file=.env scripts/serve.mjs
```

Open http://localhost:3000 and pick your stations.

## License

MIT. See [LICENSE](LICENSE). NJ Transit data is subject to NJ Transit's own terms.
