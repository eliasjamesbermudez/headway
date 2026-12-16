# Headway

A small web app for checking NJ Transit and PATH trains on a regular commute. It opens straight to your usual trip and shows how late each train is.

> Not affiliated with or endorsed by NJ Transit or the Port Authority of New York and New Jersey. Train data comes from NJ Transit's API and the Port Authority's public PATH feed, is shown as provided, and may not be accurate.

![Tests](https://github.com/eliasjamesbermudez/headway/actions/workflows/test.yml/badge.svg)

## Why

NJ Transit's app is built around trip planning. For a daily commute I want three things it makes awkward: my usual trip on open, the real delay up front, and an easy way to follow my train after it leaves. The delay is already in NJ Transit's data. This app just shows it.

## What it does

- **Home:** your favorite NJ Transit trips and PATH stations at a glance. Star any trip or station to add it.
- **My trains:** the next four NJ Transit trains for your trip. A late train shows the scheduled time struck through, with the time adjusted for NJ Transit's reported delay beside it. One tap flips direction.
- **My ride:** tap "I'm on this one" to follow a train: every stop, which have passed, and when it reaches yours.
- **PATH:** live departures from any PATH station, grouped by direction and destination.
- **Alerts:** NJ Transit's alerts for the lines that serve your trip.
- **Data age:** shows how old the data is and warns when it may not be real time.
- **Any trip with a direct train:** pick any two NJ Transit rail stations.

## How it works

A small Node.js server fetches data from NJ Transit's API and the Port Authority's public PATH feed, and serves the web app, so your credentials stay on the server. No dependencies beyond Node.js 24.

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
