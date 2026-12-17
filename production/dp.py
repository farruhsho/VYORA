#!/usr/bin/env python3
"""DASTOVIA production runner: python production/dp.py <command>  (see production/README.md)."""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from dastovia_production.cli import main  # noqa: E402

if __name__ == "__main__":
    sys.exit(main())
