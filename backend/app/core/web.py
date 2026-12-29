"""Reads one public web page, when the user asked for it.

The address comes from the user's notes and the page from a stranger, so neither is trusted: only
public addresses are contacted, each redirect is checked again, and the address that was checked is
the one connected to, so a name that resolves differently the second time gains nothing.
"""

import ipaddress
import re
import socket
import time
from dataclasses import dataclass
from html.parser import HTMLParser
from urllib.parse import urljoin, urlsplit

import httpx

from app.core.errors import Invalid

MAX_BYTES = 3_000_000
MAX_TEXT = 60_000
MAX_REDIRECTS = 5
MAX_SECONDS = 20
PORTS = {"http": 80, "https": 443}
# Public on paper, but these lead to IPv4 addresses that would need a check of their own.
TUNNELS = [ipaddress.ip_network(n) for n in ("64:ff9b::/96", "64:ff9b:1::/48", "2002::/16")]


class CannotRead(Invalid):
    pass


@dataclass
class WebPage:
    url: str
    title: str
    text: str


def is_public(address: str) -> bool:
    ip = ipaddress.ip_address(address)
    if isinstance(ip, ipaddress.IPv6Address):
        if ip.ipv4_mapped:
            ip = ip.ipv4_mapped
        elif any(ip in tunnel for tunnel in TUNNELS):
            return False
    return ip.is_global and not ip.is_multicast


def _resolve(host: str, port: int) -> str:
    try:
        found = {str(r[4][0]) for r in socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)}
    except (OSError, UnicodeError):
        raise CannotRead("Orbit couldn't find this site. Check the link.") from None
    if not found or not all(is_public(a) for a in found):
        raise CannotRead("Orbit only opens public web pages.")
    return min(found, key=lambda a: ":" in a)


def _check(url: str) -> tuple[str, str]:
    """The host, and the address to connect to."""
    try:
        parts = urlsplit(url)
        port = parts.port
    except ValueError:
        raise CannotRead("This isn't a web address Orbit can open.") from None
    if parts.scheme not in PORTS or not parts.hostname or parts.username or parts.password:
        raise CannotRead("This isn't a web address Orbit can open.")
    if port not in (None, PORTS[parts.scheme]):
        raise CannotRead("Orbit only opens public web pages.")
    return parts.hostname, _resolve(parts.hostname, PORTS[parts.scheme])


def fetch(url: str, transport: httpx.BaseTransport | None = None) -> WebPage:
    deadline = time.monotonic() + MAX_SECONDS
    with httpx.Client(
        transport=transport, timeout=10, trust_env=False, follow_redirects=False
    ) as client:
        for _ in range(MAX_REDIRECTS + 1):
            host, address = _check(url)
            target = httpx.URL(url).copy_with(host=address)
            request = client.build_request(
                "GET",
                target,
                headers={
                    "Host": host,
                    "User-Agent": "Orbit/1.0 (personal reader)",
                    "Accept": "text/html,text/plain",
                },
                # The certificate must be for the site's name, not for its address.
                extensions={"sni_hostname": host},
            )
            try:
                response = client.send(request, stream=True)
                try:
                    if response.is_redirect:
                        url = urljoin(url, response.headers.get("location", ""))
                        continue
                    return _read(url, response, deadline)
                finally:
                    response.close()
            except httpx.HTTPError:
                raise CannotRead("The site didn't answer. Try again later.") from None
    raise CannotRead("This link keeps redirecting.")


def _read(url: str, response: httpx.Response, deadline: float) -> WebPage:
    if response.status_code != 200:
        raise CannotRead(f"The site refused to show this page (error {response.status_code}).")
    kind = response.headers.get("content-type", "").split(";")[0].strip().lower()
    if kind not in ("text/html", "application/xhtml+xml", "text/plain"):
        raise CannotRead("This link isn't a page of text. Download the file and drop it in.")
    data = b""
    for chunk in response.iter_bytes():
        data += chunk
        if len(data) > MAX_BYTES:
            raise CannotRead("This page is too large.")
        if time.monotonic() > deadline:
            raise CannotRead("The site is too slow. Try again later.")
    text = data.decode(response.charset_encoding or "utf-8", errors="replace")
    if kind == "text/plain":
        return WebPage(url, "", text[:MAX_TEXT])
    parser = _Text()
    parser.feed(text)
    parser.close()
    return WebPage(url, parser.title.strip()[:300], parser.result()[:MAX_TEXT])


class _Text(HTMLParser):
    SKIP = {"script", "style", "noscript", "template", "svg", "nav", "footer", "form", "iframe"}
    BREAK = {"p", "div", "br", "li", "tr", "section", "article", "blockquote", "pre"} | {
        f"h{n}" for n in range(1, 7)
    }

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.title = ""
        self._parts: list[str] = []
        self._skipping: list[str] = []
        self._in_title = False

    def handle_starttag(self, tag, attrs):
        if tag in self.SKIP:
            self._skipping.append(tag)
        elif tag == "title" and not self._skipping:
            self._in_title = True
        elif tag in self.BREAK:
            self._parts.append("\n")

    def handle_endtag(self, tag):
        if tag in self._skipping:
            while self._skipping.pop() != tag:
                pass
        elif tag == "title":
            self._in_title = False
        elif tag in self.BREAK:
            self._parts.append("\n")

    def handle_data(self, data):
        if self._in_title:
            self.title += data
        elif not self._skipping:
            self._parts.append(re.sub(r"\s+", " ", data))

    def result(self) -> str:
        lines = (line.strip() for line in "".join(self._parts).split("\n"))
        return "\n".join(line for line in lines if line)
