"""Bounded public-page reader. Pin validated DNS addresses, including redirects."""

import asyncio
import ipaddress
import socket
from html.parser import HTMLParser
from urllib.parse import urljoin, urlsplit

import httpx


class PageText(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.parts = []
        self.skip = 0

    def handle_starttag(self, tag, attrs):
        if tag in {"script", "style", "noscript", "svg"}:
            self.skip += 1

    def handle_endtag(self, tag):
        if tag in {"script", "style", "noscript", "svg"}:
            self.skip = max(0, self.skip - 1)

    def handle_data(self, data):
        if not self.skip and data.strip():
            self.parts.append(data.strip())


async def public_addresses(host):
    rows = await asyncio.get_running_loop().getaddrinfo(host, None, type=socket.SOCK_STREAM)
    return list({row[4][0] for row in rows})


class PublicPageReader:
    def __init__(self, *, transport=None, resolver=public_addresses):
        self.transport, self.resolver = transport, resolver

    async def read(self, url):
        try:
            return await asyncio.wait_for(self._read(url), timeout=18)
        except Exception:
            return None

    async def _read(self, url):
        async with httpx.AsyncClient(
            transport=self.transport, trust_env=False, timeout=10
        ) as client:
            for _ in range(3):
                parts = urlsplit(url)
                if (
                    parts.scheme not in {"http", "https"}
                    or not parts.hostname
                    or parts.username
                    or parts.password
                ):
                    return None
                if parts.port not in {None, 80, 443}:
                    return None
                try:
                    addresses = [str(ipaddress.ip_address(parts.hostname))]
                except ValueError:
                    addresses = await self.resolver(parts.hostname)
                if not addresses or any(not ipaddress.ip_address(ip).is_global for ip in addresses):
                    return None
                # Never resolve the hostname again after validation (DNS rebinding).
                pinned = httpx.URL(url).copy_with(host=addresses[0])
                async with client.stream(
                    "GET",
                    pinned,
                    headers={
                        "Host": parts.netloc,
                        "User-Agent": "CareerPilot/0.1 (source verification)",
                        "Accept": "text/html,text/plain",
                    },
                    extensions={"sni_hostname": parts.hostname},
                    follow_redirects=False,
                ) as response:
                    if response.status_code in {301, 302, 303, 307, 308}:
                        location = response.headers.get("location")
                        if not location:
                            return None
                        url = urljoin(url, location)
                        continue
                    if response.status_code != 200 or not any(
                        t in response.headers.get("content-type", "")
                        for t in ("text/html", "text/plain")
                    ):
                        return None
                    chunks, size = [], 0
                    async for chunk in response.aiter_bytes():
                        size += len(chunk)
                        if size > 524288:
                            return None
                        chunks.append(chunk)
                    text = b"".join(chunks).decode(response.encoding or "utf-8", errors="replace")
                    if "text/html" in response.headers.get("content-type", ""):
                        parser = PageText()
                        parser.feed(text)
                        text = "\n".join(parser.parts)
                    return text.strip()[:12000] or None
        return None
