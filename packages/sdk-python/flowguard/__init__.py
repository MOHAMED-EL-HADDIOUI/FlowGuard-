import time
import json
import threading
import requests
import queue
import re
from typing import Dict, Any, List, Optional, Set
from datetime import datetime

# ─── PII Handling ─────────────────────────────────────────────────────────────

DEFAULT_PII_FIELDS = {
    'password', 'passwd', 'secret', 'token', 'access_token', 'refresh_token',
    'id_token', 'authorization', 'api_key', 'apikey', 'x-api-key', 'ssn',
    'social_security_number', 'credit_card', 'card_number', 'card_no',
    'cvv', 'cvc', 'pin', 'private_key', 'client_secret', 'session', 'session_id',
    'cookie', 'csrf', 'nonce', 'otp', 'mfa_code', 'recovery_code'
}

PII_PATTERNS = {
    'email': re.compile(r'^[^\s@]+@[^\s@]+\.[^\s@]+$'),
    'ssn': re.compile(r'^\d{3}-\d{2}-\d{4}$'),
    'bearer': re.compile(r'^Bearer\s+[A-Za-z0-9._-]+$'),
    'jwt': re.compile(r'^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$'),
    'aws': re.compile(r'^AKIA[0-9A-Z]{16}$'),
}

def redact_pii(value: Any, key: Optional[str] = None, custom_fields: Optional[Set[str]] = None) -> Any:
    """Recursively redact PII from a value."""
    if value is None:
        return value
    
    if key and (key.lower() in DEFAULT_PII_FIELDS or (custom_fields and key.lower() in custom_fields)):
        return '[REDACTED]'
    
    if isinstance(value, str):
        for pattern in PII_PATTERNS.values():
            if pattern.match(value):
                return '[REDACTED]'
    
    if isinstance(value, list):
        return [redact_pii(item, key, custom_fields) for item in value]
    
    if isinstance(value, dict):
        return {k: redact_pii(v, k, custom_fields) for k, v in value.items()}
    
    return value

def infer_schema(val: Any) -> Dict[str, Any]:
    """Infer JSON Schema from a Python value."""
    if val is None:
        return {"type": "null"}
    if isinstance(val, str):
        return {"type": "string"}
    if isinstance(val, bool):  # Must check before int since bool is subclass of int
        return {"type": "boolean"}
    if isinstance(val, (int, float)):
        return {"type": "number"}
    if isinstance(val, list):
        return {
            "type": "array",
            "items": infer_schema(val[0]) if val else {"type": "object"}
        }
    if isinstance(val, dict):
        properties = {}
        required = []
        for k, v in val.items():
            properties[k] = infer_schema(v)
            required.append(k)
        return {
            "type": "object",
            "properties": properties,
            "required": required if required else None
        }
    return {"type": "string"}

# ─── Client Config ────────────────────────────────────────────────────────────

class FlowGuardConfig:
    def __init__(
        self,
        api_key: str,
        service: str,
        env: str = "production",
        ingest_url: str = "https://api.flowguard.dev/v1/ingest",
        batch_size: int = 100,
        flush_interval: int = 10,
        pii_fields: Optional[List[str]] = None,
        ignore: Optional[List[str]] = None,
        debug: bool = False
    ):
        self.api_key = api_key
        self.service = service
        self.env = env
        self.ingest_url = ingest_url
        self.batch_size = batch_size
        self.flush_interval = flush_interval
        self.pii_fields = set(pii_fields) if pii_fields else set()
        self.ignore = ignore or ['/health', '/healthz', '/metrics', '/ping', '/favicon.ico']
        self.debug = debug

# ─── FlowGuard Client ─────────────────────────────────────────────────────────

class FlowGuardClient:
    def __init__(self, config: FlowGuardConfig):
        self.config = config
        self.buffer = queue.Queue()
        self.stop_event = threading.Event()
        self.worker_thread = threading.Thread(target=self._flush_loop, daemon=True)
        self.worker_thread.start()

    def record(self, method: str, path: str, request_body: Any, response_body: Any, status_code: int, latency_ms: float):
        try:
            # Redact PII before schema inference
            clean_request = redact_pii(request_body, custom_fields=self.config.pii_fields) if request_body else None
            clean_response = redact_pii(response_body, custom_fields=self.config.pii_fields) if response_body else None
            
            snapshot = {
                "method": method,
                "path": path,
                "requestSchema": infer_schema(clean_request) if clean_request else None,
                "responseSchema": {
                    str(status_code): infer_schema(clean_response)
                },
                "capturedAt": datetime.utcnow().isoformat() + "Z",
                "latencyMs": latency_ms
            }
            self.buffer.put(snapshot)
            if self.buffer.qsize() >= self.config.batch_size:
                self._trigger_flush()
        except Exception as e:
            if self.config.debug:
                print(f"[FlowGuard] Capture error: {e}")

    def _trigger_flush(self):
        pass

    def _flush_loop(self):
        while not self.stop_event.is_set():
            time.sleep(self.config.flush_interval)
            self._flush_now()

    def _flush_now(self):
        snapshots = []
        while not self.buffer.empty() and len(snapshots) < self.config.batch_size:
            snapshots.append(self.buffer.get())

        if not snapshots:
            return

        payload = {
            "service": self.config.service,
            "env": self.config.env,
            "sdkVersion": "python-1.0.0",
            "snapshots": snapshots
        }

        try:
            resp = requests.post(
                self.config.ingest_url,
                headers={
                    "Authorization": f"Bearer {self.config.api_key}",
                    "Content-Type": "application/json"
                },
                json=payload,
                timeout=5
            )
            if self.config.debug and not resp.ok:
                print(f"[FlowGuard] Ingest failed: {resp.status_code} {resp.text}")
        except Exception as e:
            if self.config.debug:
                print(f"[FlowGuard] Network error during ingest: {e}")

    def shutdown(self):
        self.stop_event.set()
        self._flush_now()

# ─── FastAPI / Starlette Middleware ───────────────────────────────────────────

try:
    from starlette.middleware.base import BaseHTTPMiddleware
    from starlette.requests import Request
    from starlette.responses import Response, StreamingResponse

    class FlowGuardMiddleware(BaseHTTPMiddleware):
        """FlowGuard middleware for FastAPI and Starlette applications."""
        
        def __init__(self, app, config: FlowGuardConfig):
            super().__init__(app)
            self.client = FlowGuardClient(config)
            self._ignore_patterns = self._compile_ignore_patterns(config.ignore)

        def _compile_ignore_patterns(self, patterns: List[str]) -> List[re.Pattern]:
            compiled = []
            for pattern in patterns:
                escaped = re.escape(pattern)
                regex_pattern = escaped.replace(r'\*\*', '.*').replace(r'\*', '[^/]*')
                compiled.append(re.compile(f'^{regex_pattern}$'))
            return compiled

        def _should_ignore(self, path: str) -> bool:
            return any(p.match(path) for p in self._ignore_patterns)

        async def dispatch(self, request: Request, call_next):
            if self._should_ignore(request.url.path):
                return await call_next(request)
            
            start_time = time.time()

            # Capture request body
            request_body = None
            try:
                body = await request.body()
                if body:
                    request_body = json.loads(body.decode('utf-8'))
            except:
                pass

            # Call next to get response
            response = await call_next(request)

            latency_ms = (time.time() - start_time) * 1000

            # Capture response body
            response_body = None
            if hasattr(response, 'body') and response.body:
                try:
                    response_body = json.loads(response.body.decode('utf-8'))
                except:
                    pass

            # Record asynchronously (non-blocking)
            threading.Thread(
                target=self.client.record,
                daemon=True,
                args=(
                    request.method,
                    request.url.path,
                    request_body,
                    response_body,
                    response.status_code,
                    latency_ms
                )
            ).start()

            return response

except ImportError:
    pass

# ─── Flask Middleware ─────────────────────────────────────────────────────────

try:
    from flask import Flask, Request, Response, g
    import io

    class FlowGuardFlaskMiddleware:
        """FlowGuard middleware for Flask applications."""
        
        def __init__(self, app: Flask, config: FlowGuardConfig):
            self.app = app
            self.client = FlowGuardClient(config)
            self._ignore_patterns = self._compile_ignore_patterns(config.ignore)
            
            @app.before_request
            def before_request():
                g.flowguard_start = time.time()
                g.flowguard_body = request.get_json(silent=True)
            
            @app.after_request
            def after_request(response: Response):
                if self._should_ignore(request.path):
                    return response
                
                latency_ms = (time.time() - g.flowguard_start) * 1000
                
                # Capture response body
                response_body = None
                if response.is_json:
                    response_body = response.get_json(silent=True)
                
                # Record asynchronously
                threading.Thread(
                    target=self.client.record,
                    daemon=True,
                    args=(
                        request.method,
                        request.path,
                        g.flowguard_body,
                        response_body,
                        response.status_code,
                        latency_ms
                    )
                ).start()
                
                return response

        def _compile_ignore_patterns(self, patterns: List[str]) -> List[re.Pattern]:
            compiled = []
            for pattern in patterns:
                escaped = re.escape(pattern)
                regex_pattern = escaped.replace(r'\*\*', '.*').replace(r'\*', '[^/]*')
                compiled.append(re.compile(f'^{regex_pattern}$'))
            return compiled

        def _should_ignore(self, path: str) -> bool:
            return any(p.match(path) for p in self._ignore_patterns)

except ImportError:
    pass

# ─── Django Middleware ────────────────────────────────────────────────────────

try:
    from django.http import HttpRequest, HttpResponse
    from django.utils.deprecation import MiddlewareMixin
    import json as django_json

    class FlowGuardDjangoMiddleware(MiddlewareMixin):
        """FlowGuard middleware for Django applications."""
        
        def __init__(self, get_response=None):
            self.get_response = get_response
            # Config would need to come from Django settings
            self.client = None
            self._ignore_patterns = []
            self._init_from_settings()

        def _init_from_settings(self):
            from django.conf import settings
            flowguard_settings = getattr(settings, 'FLOWGUARD', {})
            
            if not flowguard_settings:
                return
            
            config = FlowGuardConfig(
                api_key=flowguard_settings.get('API_KEY', ''),
                service=flowguard_settings.get('SERVICE', ''),
                env=flowguard_settings.get('ENV', 'production'),
                ignore=flowguard_settings.get('IGNORE', []),
                debug=flowguard_settings.get('DEBUG', False)
            )
            
            self.client = FlowGuardClient(config)
            self._ignore_patterns = self._compile_ignore_patterns(config.ignore)

        def _compile_ignore_patterns(self, patterns: List[str]) -> List[re.Pattern]:
            compiled = []
            for pattern in patterns:
                escaped = re.escape(pattern)
                regex_pattern = escaped.replace(r'\*\*', '.*').replace(r'\*', '[^/]*')
                compiled.append(re.compile(f'^{regex_pattern}$'))
            return compiled

        def _should_ignore(self, path: str) -> bool:
            return any(p.match(path) for p in self._ignore_patterns)

        def process_request(self, request: HttpRequest):
            if not self.client or self._should_ignore(request.path):
                return None
            request._flowguard_start = time.time()
            try:
                request._flowguard_body = django_json.loads(request.body)
            except:
                request._flowguard_body = None
            return None

        def process_response(self, request: HttpRequest, response: HttpResponse):
            if not self.client or self._should_ignore(request.path):
                return response
            
            latency_ms = (time.time() - getattr(request, '_flowguard_start', time.time())) * 1000
            
            # Capture response body
            response_body = None
            try:
                content = response.content.decode('utf-8')
                if content:
                    response_body = django_json.loads(content)
            except:
                pass
            
            # Record asynchronously
            threading.Thread(
                target=self.client.record,
                daemon=True,
                args=(
                    request.method,
                    request.path,
                    getattr(request, '_flowguard_body', None),
                    response_body,
                    response.status_code,
                    latency_ms
                )
            ).start()
            
            return response

except ImportError:
    pass

# ─── Exports ──────────────────────────────────────────────────────────────────

__all__ = [
    'FlowGuardConfig',
    'FlowGuardClient',
    'FlowGuardMiddleware',  # FastAPI/Starlette
    'FlowGuardFlaskMiddleware',
    'FlowGuardDjangoMiddleware',
    'redact_pii',
    'infer_schema',
]
