# SPAR Produktwelt price history

Automatically collected price history for [SPAR Produktwelt](https://www.spar.at/produktwelt/). `main` contains only this README and scraped data; the website is served from `gh-pages` via GitHub Pages.

## Contents

```text
catalog/spar-at/products/<shard>.jsonl      products (active or inactive)
catalog/spar-at/sweeps/<sweepId>.json       completed catalogue sweeps
history/spar-at/8999/events/<shard>.jsonl   price events (append-only)
history/spar-at/8999/sweeps/<sweepId>.json  completed price sweeps
```

- Store `8999` is SPAR's national/default Produktwelt price; no physical market or stock data.
- `<shard>` is the first two hex characters of SHA-256(productId); `<sweepId>` is a UTC timestamp.

## Notes

- A product gets an event on first observation and when its price data changes. Unchanged products produce no event; completed sweeps record what was checked.
- `price.calculatedPrice` is the actual price; `price` keeps SPAR's fields (`basePrice`, `stattPrice`, `omnibusPrice`, `comparisonPrice`, `aktionsKennzeichen`). Missing prices are stored as `"price": null, "priceStatus": "NOT_PRICED"`.
- Prices are in EUR. `observedAt` is the collection time; `price.forDate` is SPAR's price date.
