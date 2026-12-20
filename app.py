"""Entry point for the NRW Sachkundenachweis Study App."""

from __future__ import annotations

import argparse
import json
import socket
import threading
import urllib.error
import urllib.request
import webbrowser

from sachkunde import create_app


def _local_client_host(host: str) -> str:
    """Return a connectable local address when binding to wildcard interfaces."""
    return "127.0.0.1" if host in ("0.0.0.0", "::", "") else host


def _is_sachkunde_running(host: str, port: int) -> bool:
    """Return True if an instance of this app is already responding on host:port."""
    client_host = _local_client_host(host)
    url = f"http://{client_host}:{port}/api/dashboard"
    try:
        with urllib.request.urlopen(url, timeout=0.6) as resp:
            if resp.status == 200:
                data = json.loads(resp.read().decode("utf-8"))
                return isinstance(data, dict) and "overall" in data
    except (urllib.error.URLError, TimeoutError, OSError, ValueError):
        return False
    return False


def _is_port_in_use(host: str, port: int) -> bool:
    client_host = _local_client_host(host)
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.settimeout(0.3)
        return sock.connect_ex((client_host, port)) == 0


def _pick_available_port(host: str, preferred_port: int, max_tries: int = 20) -> int:
    for offset in range(max_tries):
        candidate = preferred_port + offset
        if not _is_port_in_use(host, candidate):
            return candidate
    raise OSError(f"No available port found near {preferred_port}.")


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Run the NRW Sachkundenachweis Study App locally."
    )
    parser.add_argument("--host", default="127.0.0.1", help="Bind address (default: 127.0.0.1)")
    parser.add_argument("--port", type=int, default=5050, help="Port (default: 5050)")
    parser.add_argument(
        "--no-browser",
        action="store_true",
        help="Do not automatically open the app in the default browser",
    )
    parser.add_argument("--debug", action="store_true", help="Enable Flask debug mode")
    args = parser.parse_args()

    client_host = _local_client_host(args.host)

    # If our app is already running on the requested port, just open the browser cleanly.
    if _is_sachkunde_running(args.host, args.port):
        url = f"http://{client_host}:{args.port}"
        print(f"Sachkunde NRW is already running at {url}")
        if not args.no_browser:
            print("Opening in your default browser...")
            webbrowser.open(url)
        return

    port = _pick_available_port(args.host, args.port)
    if port != args.port:
        print(f"Port {args.port} is busy; starting on port {port} instead.")

    app = create_app()
    url = f"http://{client_host}:{port}"

    print("=" * 60)
    print("  NRW Sachkundenachweis Study App (EN / DE)")
    print(f"  Open in browser: {url}")
    print(f"  Database file:   {app.config['DB_PATH']}")
    print("  Keep this window open while studying. Close it or press Ctrl+C to stop.")
    print("=" * 60)

    if not args.no_browser:
        threading.Timer(0.8, lambda: webbrowser.open(url)).start()

    app.run(host=args.host, port=port, debug=args.debug, use_reloader=args.debug)


if __name__ == "__main__":
    main()
