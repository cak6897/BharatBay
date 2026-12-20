# Vehicle catalog and PIN-centroid data

## Vehicle catalog

Cars and bikes are stored as distinct `CAR` and `BIKE` catalog types. The API returns `{ vehicle_type, is_exhaustive, variants }`; `is_exhaustive` is always `false`. The repository does not ship an authoritative, complete OEM/manufacturer trim-and-variant dataset. Listing forms remain usable with manual make/model entry until the catalog is imported.

An administrator imports reviewed source data with `POST /admin/catalog/import` and `Authorization: Bearer $CATALOG_ADMIN_TOKEN`:

```json
{
  "source": "https://example.org/source-dataset (reviewed 2026-12)",
  "variants": [
    { "vehicle_type": "CAR", "make": "Example Motors", "model": "Example 1", "variant": "Base" },
    { "vehicle_type": "BIKE", "make": "Example Motorcycles", "model": "Example 2", "variant": "Standard" }
  ]
}
```

Replace the example source and rows with a dataset that may lawfully be used and whose provenance has been reviewed. Imports upsert by type/make/model/variant, so the endpoint can be used to maintain the catalog. No import may be described as exhaustive until an authoritative complete source has been verified.

## PIN centroids and 10 km search

Nearby search uses haversine distance between PIN-code centroids. It does not use a seller's exact location and must not be presented as precise street-level distance. The migration seeds a small set of approximate demonstration centroids; it is incomplete and is not sufficient for statewide coverage. Radius search only operates when the search PIN has a centroid. The server rejects radii greater than 10 km and rejects unknown centroid searches rather than silently pretending to calculate a distance.

Import a reviewed Goa/Karnataka dataset with `POST /admin/pincodes/import` and the same Bearer admin token:

```json
{
  "source": "https://example.org/postal-centroid-source (reviewed 2026-12)",
  "pincodes": [
    { "pincode": "560001", "city": "Bengaluru", "state": "Karnataka", "lat": 12.9762, "lng": 77.5993 }
  ]
}
```

The server validates PIN-code state, latitude and longitude ranges, and records the source string on each row. Use official or otherwise authoritative postal centroid data, document its coordinate precision and refresh date, and do not claim complete search coverage until the dataset covers all supported PIN codes.
