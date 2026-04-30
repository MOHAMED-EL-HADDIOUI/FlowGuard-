# FlowGuard Python SDK

> Automated API Contract Testing for Python - Drop a 1-line SDK. Never break consumers again.

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![PyPI](https://img.shields.io/pypi/v/flowguard-sdk)](https://pypi.org/project/flowguard-sdk/)
[![Python](https://img.shields.io/pypi/pyversions/flowguard-sdk)](https://pypi.org/project/flowguard-sdk/)

## Installation

```bash
pip install flowguard-sdk
```

## Quick Start

### FastAPI

```python
from fastapi import FastAPI
from flowguard import FlowGuardMiddleware, FlowGuardConfig
import os

app = FastAPI()

app.add_middleware(
    FlowGuardMiddleware,
    config=FlowGuardConfig(
        api_key=os.environ["FLOWGUARD_API_KEY"],
        service="my-fastapi-service",
        env="production",
    )
)

@app.get("/users/{user_id}")
async def get_user(user_id: str):
    return {"id": user_id, "name": "Alice", "email": "alice@example.com"}
```

### Flask

```python
from flask import Flask
from flowguard import FlowGuardFlaskMiddleware, FlowGuardConfig
import os

app = Flask(__name__)

FlowGuardFlaskMiddleware(app, FlowGuardConfig(
    api_key=os.environ["FLOWGUARD_API_KEY"],
    service="my-flask-service",
))

@app.route("/users/<user_id>")
def get_user(user_id):
    return {"id": user_id, "name": "Alice"}
```

### Django

Add to `settings.py`:

```python
MIDDLEWARE = [
    # ... other middleware
    'flowguard.FlowGuardDjangoMiddleware',
]

FLOWGUARD = {
    'API_KEY': os.environ['FLOWGUARD_API_KEY'],
    'SERVICE': 'my-django-service',
    'ENV': 'production',
    'IGNORE': ['/health/', '/admin/', '/static/*'],
}
```

## Configuration

```python
FlowGuardConfig(
    # Required
    api_key="fg_live_xxxx",        # Your FlowGuard API key
    service="my-service",           # Unique service name
    
    # Optional
    env="production",               # Default: "production"
    ingest_url="https://api.flowguard.dev/v1/ingest",
    batch_size=100,                 # Snapshots per flush
    flush_interval=10,              # Seconds between flushes
    pii_fields=["my_secret"],       # Custom PII field names
    ignore=["/health", "/internal/*"],  # Paths to skip
    debug=False,                    # Enable debug logging
)
```

## PII Handling

FlowGuard automatically redacts sensitive fields:

**Built-in redacted fields:**
- `password`, `secret`, `token`, `api_key`, `authorization`
- `ssn`, `credit_card`, `card_number`, `cvv`
- And more...

**Custom PII fields:**
```python
config = FlowGuardConfig(
    api_key="...",
    service="...",
    pii_fields=["internal_secret", "user_pin"],
)
```

## Path Normalization

The SDK automatically normalizes paths:
- `/users/123` → `/users/:id`
- `/orders/abc123/items` → `/orders/:order_id/items`

## Graceful Shutdown

```python
import atexit
from flowguard import FlowGuardClient

client = FlowGuardClient(config)

atexit.register(client.shutdown)
```

## Performance

- **Non-blocking**: All network calls run in background threads
- **Batched**: Up to 100 snapshots per flush
- **Fail-open**: Never affects your application if FlowGuard is unavailable
- **Memory efficient**: ~2MB overhead for typical services

## License

MIT © FlowGuard, Inc.
