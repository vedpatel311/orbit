"""Request guards for a server that listens on localhost.

Any website open in the browser can send requests to localhost, so binding to it is
not enough. Host validation stops DNS rebinding; the Origin check and the custom
header stop cross-site writes (a custom header forces a CORS preflight, which this
server never grants).
"""

from urllib.parse import urlsplit

from starlette.types import ASGIApp, Receive, Scope, Send

from app.core.errors import error_response

SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}
CLIENT_HEADER = "x-orbit-client"

CSP = (
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
    "img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; "
    "worker-src 'self' blob:; frame-src 'self'; object-src 'none'; base-uri 'self'; "
    "form-action 'self'; frame-ancestors 'self'"
)


class LocalGuard:
    def __init__(self, app: ASGIApp, allowed_hosts: set[str]):
        self.app = app
        self.allowed_hosts = allowed_hosts

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        headers = {k.decode("latin-1"): v.decode("latin-1") for k, v in scope["headers"]}
        problem = self._check(scope["method"], headers)
        if problem:
            await error_response(403, "forbidden", problem)(scope, receive, send)
            return

        async def send_with_headers(message):
            if message["type"] == "http.response.start":
                existing = {k.lower() for k, _ in message["headers"]}
                extra = {
                    b"x-content-type-options": b"nosniff",
                    b"referrer-policy": b"same-origin",
                    b"x-frame-options": b"SAMEORIGIN",
                    b"content-security-policy": CSP.encode(),
                }
                # Interactive API docs load assets from a CDN, so they opt out of the CSP.
                if scope["path"] == "/api/docs":
                    extra.pop(b"content-security-policy")
                message["headers"] = [
                    *message["headers"],
                    *((k, v) for k, v in extra.items() if k not in existing),
                ]
            await send(message)

        await self.app(scope, receive, send_with_headers)

    def _check(self, method: str, headers: dict[str, str]) -> str | None:
        if headers.get("host", "") not in self.allowed_hosts:
            return "This host is not allowed."
        origin = headers.get("origin")
        if origin and urlsplit(origin).netloc not in self.allowed_hosts:
            return "This origin is not allowed."
        if method not in SAFE_METHODS:
            if headers.get("sec-fetch-site") in ("cross-site", "same-site"):
                return "Cross-site requests are not allowed."
            if CLIENT_HEADER not in headers:
                return f"Missing {CLIENT_HEADER} header."
        return None
