"""ClinicCast AI - modular healthcare demand forecasting pipeline.

Fictional Pune community hospital network. All data is synthetic or user-supplied;
no patient records are sent to external services.

Submodules are imported on demand so the dependency-free ``core_math`` module and
its automated tests run without the optional scientific stack installed.
"""
from __future__ import annotations

import importlib

__version__ = "1.0.0"
__all__ = ["aggregation", "analysis", "backtesting", "core_math", "data_generator",
           "diagnosis", "forecasting", "models", "pipeline", "planning",
           "preprocessing", "reconciliation", "reporting", "scenarios"]


def __getattr__(name: str):
    if name in __all__:
        return importlib.import_module(f".{name}", __name__)
    raise AttributeError(f"module {__name__!r} has no attribute {name!r}")
