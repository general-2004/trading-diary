import hashlib
import hmac
import time
import httpx

API_KEY = "I1TNA0iR0JVLq8ZzcI"
API_SECRET = "Kowy5rdgtxh2DiF79wIo2EV5yFzh439XugxZ"
BASE_URL = "https://api.bybit.com"
RECV_WINDOW = "10000"

with httpx.Client(timeout=10.0) as client:
    t = client.get(f"{BASE_URL}/v5/market/time").json()
    server_ms = int(t["result"]["timeNano"]) // 1_000_000

    params = {
        "category": "linear",
        "limit": "10",
    }
    query_string = "&".join(f"{k}={params[k]}" for k in sorted(params))
    ts = str(server_ms)
    origin = f"{ts}{API_KEY}{RECV_WINDOW}{query_string}"
    sign = hmac.new(API_SECRET.encode(), origin.encode(), hashlib.sha256).hexdigest()

    headers = {
        "X-BAPI-API-KEY": API_KEY,
        "X-BAPI-SIGN": sign,
        "X-BAPI-TIMESTAMP": ts,
        "X-BAPI-RECV-WINDOW": RECV_WINDOW,
    }
    resp = client.get(f"{BASE_URL}/v5/position/closed-pnl", params=params, headers=headers)
    print("Status:", resp.status_code)
    print("Body:", resp.text)