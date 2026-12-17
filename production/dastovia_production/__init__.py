"""DASTOVIA provider-independent production runner (founder brief 7).

Standard library only. Entry point: ``python production/dp.py <command>``.
The router uses exact registry keys from production/models/registry.json and
the ordered chains in production/models/profiles.json; it never substitutes
another model version or family.
"""

__version__ = "1.0.0"
