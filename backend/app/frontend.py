"""The built screen (frontend/dist) on the product port.

index.html gets this request's settings (the reverse proxy prefix, VISUALGROUNDING_PUBLIC_URL for the
MCP address in the guide) and no-cache; hashed assets are
served as they are. Mounted only when STATIC_DIR is set (the app image sets it).
"""

import json
import logging
import os
import re
from pathlib import Path

from starlette.datastructures import Headers
from starlette.responses import HTMLResponse, Response
from starlette.staticfiles import StaticFiles
from starlette.types import Scope

from app.services import images

log = logging.getLogger("app.frontend")

STATIC_DIR = os.environ.get("STATIC_DIR", "")
# index.html carries this placeholder; the app replaces it with the screen's settings.
CONFIG_PLACEHOLDER = "__VISUALGROUNDING_CONFIG__"
NO_CACHE = {"Cache-Control": "no-cache"}
_SEGMENT = re.compile(r"[A-Za-z0-9._~-]+")


def forwarded_prefix(raw: str | None) -> str:
    """The reverse proxy prefix from X-Forwarded-Prefix as "/a" or "/a/b", or "" when absent.

    The value goes into HTML, so only plain path segments pass; "." and ".." never do.
    """
    segments = [s for s in (raw or "").strip().split("/") if s]
    if any(not _SEGMENT.fullmatch(s) or s in (".", "..") for s in segments):
        log.warning("ignoring malformed X-Forwarded-Prefix %r", raw)
        return ""
    return "/" + "/".join(segments) if segments else ""


def screen_config(prefix: str) -> str:
    """The settings JSON for the script tag; "<" is escaped so it cannot close the tag."""
    config = {"prefix": prefix, "public_url": images.PUBLIC_URL.rstrip("/")}
    return json.dumps(config).replace("<", "\\u003c")


class FrontendFiles(StaticFiles):
    """Built frontend; HTML answers carry this request's settings and no-cache."""

    async def get_response(self, path: str, scope: Scope) -> Response:
        response = await super().get_response(path, scope)
        if response.media_type != "text/html":
            return response
        # The build has one page, index.html.
        html = (Path(self.directory) / "index.html").read_text(encoding="utf-8")
        prefix = forwarded_prefix(Headers(scope=scope).get("x-forwarded-prefix"))
        html = html.replace(CONFIG_PLACEHOLDER, screen_config(prefix))
        return HTMLResponse(html, status_code=response.status_code, headers=NO_CACHE)
