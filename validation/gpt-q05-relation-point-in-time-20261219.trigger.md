# Validation-only trigger for exact source SHA 0879c13dcd624fbd7efc262a7265350cdf5c272d.
# Focused relation producer, point-in-time, source trust and publisher tests plus full suite.

# Final exact-head run includes tuple restoration, point-in-time producer and temporal rejection tests.

# Retry exact-head after primary-source fixture gained required V2 timestamps.

# Retry exact HEAD after both sealed source fixtures include trust-review metadata.

# Retry after SourceAttestation schema includes local available_at.

# Retry: available_at is now defined on SourceAttestation, not SourceTrustEntry; duplicate field removed.

# Retry: valid neighboring runtime relation fixture now carries required V2 provenance; legacy invalid row remains quarantined.

# Retry: add V2 point-in-time provenance to business-cycle, scanner, adversarial and unit-check fixtures.

# Retry: remaining scanner fixtures now carry V2 provenance; relation metadata uses relation_* keys to avoid generic observation availability mismatch.
