"""The ingestion worker, split by data source. ingest.py is the entry point and re-exports every name."""
MODULES = ('config', 'net', 'blosc', 'gauges', 'weather', 'satellite', 'photo', 'depth', 'marine', 'places', 'tropical', 'coastal', 'outlook', 'features', 'collect', 'run')   # import order: each module only imports from the ones before it
