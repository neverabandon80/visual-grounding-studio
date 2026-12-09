"""Importing app and grounder must not pull in model packages (app has none installed)."""

import sys

import app
import grounder


def test_import_without_model_packages():
    assert app and grounder
    for name in ("torch", "wevisone_vl", "transformers"):
        assert name not in sys.modules
