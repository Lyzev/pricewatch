# Pricewatch data

Automated collection of price data from Austrian supermarkets. The `main` branch contains only this README file, the `catalog/` folder, and the `history/` folder. The website is published from the `gh-pages` branch.

## Layout

```text
catalog/spar-at/products/<shard>.jsonl      products
catalog/spar-at/sweeps/<sweepId>.json       catalogue sweeps
history/spar-at/8999/events/<shard>.jsonl   price events (append-only)
history/spar-at/8999/sweeps/<sweepId>.json  price sweeps
```

- `spar-at` is the source; `8999` is the national price target.
- `<shard>` is the first two hex characters of SHA-256(productId); `<sweepId>` is a UTC timestamp.
- A product gets an event on first observation and when its price data changes. Unchanged products produce no event; completed sweeps record what was checked.
- `price.calculatedPrice` is the price. `price` keeps the source fields; missing prices are stored as `"price": null, "priceStatus": "NOT_PRICED"`.
- Prices are in EUR. `observedAt` is the collection time; `price.forDate` is the source price date.
