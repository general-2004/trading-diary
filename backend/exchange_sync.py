import hashlib
import hmac
import time
import asyncio
from datetime import datetime, timezone
from typing import List, Optional
from urllib.parse import unquote, urlencode

import httpx
from fastapi import HTTPException
from pydantic import BaseModel, Field


class SyncRequest(BaseModel):
    exchange: str
    connection_name: Optional[str] = None
    api_key: str
    api_secret: str
    days: int = Field(default=90, ge=1, le=730)


class NormalizedTrade(BaseModel):
    external_id: str
    exchange: str
    pair: str
    direction: str
    entry_price: Optional[float] = None
    exit_price: Optional[float] = None
    pnl: float
    date: str


class CurrentPosition(BaseModel):
    exchange: str
    pair: str
    direction: str
    size: float
    entry_price: Optional[float] = None
    mark_price: Optional[float] = None
    take_profit: Optional[float] = None
    stop_loss: Optional[float] = None
    unrealized_pnl: float = 0
    leverage: Optional[float] = None


def _exchange_json(response: httpx.Response, exchange: str):
    try:
        return response.json()
    except ValueError as exc:
        if exchange.lower() == "bybit" and response.status_code == 403:
            raise HTTPException(
                status_code=502,
                detail=(
                    "Bybit blocked the server request with HTTP 403. The TradeLog Render service currently runs in Oregon (US); "
                    "move the backend to a region supported for your Bybit account, then sync again."
                ),
            ) from exc
        raise HTTPException(
            status_code=502,
            detail=f"{exchange} returned a non-JSON response (HTTP {response.status_code}). Try syncing again shortly.",
        ) from exc


async def fetch_public_mark_prices(exchange: str, symbols: List[str]) -> dict:
    exchange = exchange.lower().strip()
    requested = {symbol.upper().strip() for symbol in symbols if symbol.strip()}
    if not requested:
        return {}
    if exchange not in {"bybit", "binance"}:
        raise HTTPException(status_code=400, detail="Live mark prices are supported for Binance and Bybit")

    endpoint = (
        "https://api.bybit.com/v5/market/tickers"
        if exchange == "bybit"
        else "https://fapi.binance.com/fapi/v1/premiumIndex"
    )
    params = {"category": "linear"} if exchange == "bybit" else None
    async with httpx.AsyncClient(timeout=httpx.Timeout(connect=4, read=8, write=4, pool=4)) as client:
        try:
            response = await client.get(endpoint, params=params)
            response.raise_for_status()
            data = response.json()
        except (httpx.HTTPError, ValueError) as error:
            raise HTTPException(status_code=502, detail=f"Unable to refresh {exchange} market prices") from error

    if exchange == "bybit":
        if data.get("retCode") != 0:
            raise HTTPException(status_code=502, detail=f"Bybit market price error: {data.get('retMsg', 'unknown error')}")
        ticker_rows = data.get("result", {}).get("list", [])
    else:
        ticker_rows = data if isinstance(data, list) else [data]

    return {
        str(row.get("symbol", "")).upper(): float(row["markPrice"])
        for row in ticker_rows
        if str(row.get("symbol", "")).upper() in requested and row.get("markPrice")
    }


def sign_binance(query_string: str, api_secret: str) -> str:
    return hmac.new(
        api_secret.encode("utf-8"),
        query_string.encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()


async def fetch_binance_futures_trades(
    api_key: str, api_secret: str, days: int = 30
) -> List[NormalizedTrade]:
    base_url = "https://fapi.binance.com"
    income_endpoint = "/fapi/v1/income"
    trades_endpoint = "/fapi/v1/userTrades"

    now_ms = int(time.time() * 1000)
    seven_days_ms = 7 * 24 * 60 * 60 * 1000
    start_limit_ms = now_ms - (days * 24 * 60 * 60 * 1000)
    headers = {"X-MBX-APIKEY": api_key}
    raw_trades = {}
    symbols = set()

    async with httpx.AsyncClient(timeout=10.0) as client:
        async def signed_get(endpoint: str, params: dict):
            signed_params = {**params, "recvWindow": 5000, "timestamp": int(time.time() * 1000)}
            query = urlencode(signed_params)
            signature = sign_binance(query, api_secret)
            response = await client.get(
                f"{base_url}{endpoint}?{query}&signature={signature}",
                headers=headers,
            )
            try:
                data = response.json()
            except ValueError as error:
                raise HTTPException(
                    status_code=502,
                    detail=f"Binance returned a non-JSON response (HTTP {response.status_code}). Try again shortly.",
                ) from error
            if response.status_code != 200:
                detail = data.get("msg", response.text) if isinstance(data, dict) else response.text
                raise HTTPException(status_code=400, detail=f"Binance error: {detail}")
            if not isinstance(data, list):
                raise HTTPException(status_code=502, detail="Binance returned an unexpected trade response format.")
            return data

        # Binance requires `symbol` for userTrades. First ask its account-wide
        # realized-PnL history which symbols actually had closed positions.
        chunk_end = now_ms
        while chunk_end > start_limit_ms:
            chunk_start = max(start_limit_ms, chunk_end - seven_days_ms)

            async def collect_income_symbols(start_ms: int, end_ms: int):
                incomes = await signed_get(income_endpoint, {
                    "incomeType": "REALIZED_PNL",
                    "startTime": start_ms,
                    "endTime": end_ms,
                    "limit": 1000,
                })
                if len(incomes) >= 1000:
                    if end_ms - start_ms <= 60 * 60 * 1000:
                        raise HTTPException(
                            status_code=400,
                            detail="Binance returned too many realized-PnL records in one hour; use the exchange CSV export for this period.",
                        )
                    mid_ms = (start_ms + end_ms) // 2
                    await collect_income_symbols(start_ms, mid_ms)
                    await collect_income_symbols(mid_ms + 1, end_ms)
                    return
                symbols.update(item.get("symbol") for item in incomes if item.get("symbol"))

            await collect_income_symbols(chunk_start, chunk_end)
            chunk_end = chunk_start - 1

        async def fetch_symbol_window(symbol: str, start_ms: int, end_ms: int):
            items = await signed_get(trades_endpoint, {
                "symbol": symbol,
                "startTime": start_ms,
                "endTime": end_ms,
                "limit": 1000,
            })
            # A full page may be truncated. Split the time window so dense
            # symbols still return every fill without mixing fromId with dates.
            if len(items) >= 1000:
                if end_ms - start_ms <= 60 * 60 * 1000:
                    raise HTTPException(
                        status_code=400,
                        detail=f"Binance returned 1,000+ {symbol} fills in one hour; narrow this sync period or use CSV import.",
                    )
                mid_ms = (start_ms + end_ms) // 2
                left = await fetch_symbol_window(symbol, start_ms, mid_ms)
                right = await fetch_symbol_window(symbol, mid_ms + 1, end_ms)
                return left + right
            return items

        for symbol in sorted(symbols):
            chunk_end = now_ms
            while chunk_end > start_limit_ms:
                chunk_start = max(start_limit_ms, chunk_end - seven_days_ms)
                items = await fetch_symbol_window(symbol, chunk_start, chunk_end)
                for item in items:
                    raw_trades[f"{symbol}:{item['id']}"] = item
                chunk_end = chunk_start - 1

    normalized: List[NormalizedTrade] = []
    for item in raw_trades.values():
        realized_pnl = float(item.get("realizedPnl", 0))
        if realized_pnl == 0:
            continue

        side = item.get("side", "BUY")
        position_side = str(item.get("positionSide", "BOTH")).upper()
        direction = position_side if position_side in {"LONG", "SHORT"} else ("LONG" if side == "SELL" else "SHORT")
        dt_iso = datetime.fromtimestamp(item["time"] / 1000, tz=timezone.utc).isoformat()

        normalized.append(
            NormalizedTrade(
                external_id=f"binance_{item['symbol']}_{item['id']}",
                exchange="binance",
                pair=item["symbol"],
                direction=direction,
                pnl=round(realized_pnl, 4),
                date=dt_iso,
            )
        )

    normalized.sort(key=lambda t: t.date, reverse=True)
    return normalized


async def fetch_bybit_closed_pnl(
    api_key: str, api_secret: str, days: int = 30
) -> List[NormalizedTrade]:
    api_key = api_key.strip()
    api_secret = api_secret.strip()
    base_url = "https://api.bybit.com"
    endpoint = "/v5/position/closed-pnl"
    recv_window = "10000"

    seven_days_ms = 7 * 24 * 60 * 60 * 1000
    normalized: List[NormalizedTrade] = []
    seen_ids = set()

    timeout_cfg = httpx.Timeout(connect=5.0, read=10.0, write=5.0, pool=5.0)
    async with httpx.AsyncClient(timeout=timeout_cfg) as client:
        # Render's clock is UTC/NTP-synchronised. Bybit's public time endpoint
        # is only an optional clock-skew correction; it must not make all trade
        # syncs fail when that endpoint is blocked or changes its response.
        local_start_ms = int(time.time() * 1000)
        server_ms = local_start_ms
        try:
            time_resp = await client.get(f"{base_url}/v5/market/time")
            time_data = _exchange_json(time_resp, "Bybit")
            if time_resp.status_code == 200 and isinstance(time_data, dict):
                time_result = time_data.get("result")
                if not isinstance(time_result, dict):
                    time_result = {}
                if time_result.get("timeNano"):
                    server_ms = int(time_result["timeNano"]) // 1_000_000
                elif time_result.get("timeSecond"):
                    server_ms = int(time_result["timeSecond"]) * 1_000
                elif time_data.get("time"):
                    parsed_time = int(time_data["time"])
                    server_ms = parsed_time if parsed_time > 10_000_000_000 else parsed_time * 1_000
        except (httpx.HTTPError, HTTPException, ValueError, TypeError, KeyError):
            server_ms = local_start_ms
        time_offset_ms = server_ms - local_start_ms
        requested_cutoff_ms = server_ms - (days * 24 * 60 * 60 * 1000)
        # Bybit treats the two-year retention boundary as exclusive and may
        # reject a request landing exactly on it. Use the exchange clock and
        # step one minute inside that boundary for Pro's full-history request.
        server_now = datetime.fromtimestamp(server_ms / 1000, tz=timezone.utc)
        try:
            retention_start = server_now.replace(year=server_now.year - 2)
        except ValueError:  # Feb 29 -> Feb 28 two years earlier
            retention_start = server_now.replace(year=server_now.year - 2, day=28)
        retention_cutoff_ms = int(retention_start.timestamp() * 1000) + 60_000
        cutoff_ms = max(requested_cutoff_ms, retention_cutoff_ms)

        async def fetch_chunk(category: str, chunk_start: int, chunk_end: int):
            chunk_trades = []
            chunk_seen_ids = set()
            cursor: Optional[str] = None
            seen_cursors = set()
            page_count = 0
            while True:
                params = {
                    "category": category,
                    "limit": "100",
                    "startTime": str(chunk_start),
                    "endTime": str(chunk_end),
                }
                if cursor:
                    params["cursor"] = cursor

                query_string = "&".join(f"{k}={params[k]}" for k in sorted(params))
                ts = str(int(time.time() * 1000) + time_offset_ms)
                origin = f"{ts}{api_key}{recv_window}{query_string}"
                signature = hmac.new(
                    api_secret.encode("utf-8"),
                    origin.encode("utf-8"),
                    hashlib.sha256,
                ).hexdigest()
                headers = {
                    "X-BAPI-API-KEY": api_key,
                    "X-BAPI-SIGN": signature,
                    "X-BAPI-TIMESTAMP": ts,
                    "X-BAPI-RECV-WINDOW": recv_window,
                }
                resp = await client.get(f"{base_url}{endpoint}?{query_string}", headers=headers)
                data = _exchange_json(resp, "Bybit")
                if not isinstance(data, dict):
                    raise HTTPException(status_code=502, detail="Bybit returned an unexpected closed-trades response format.")
                if resp.status_code != 200 or data.get("retCode") != 0:
                    msg = data.get("retMsg") or resp.text
                    raise HTTPException(status_code=400, detail=f"Bybit error: {msg}")

                result = data.get("result")
                if not isinstance(result, dict):
                    raise HTTPException(status_code=502, detail="Bybit returned an unexpected closed-trades response format.")
                items = result.get("list", [])
                if not isinstance(items, list):
                    raise HTTPException(status_code=502, detail="Bybit returned an unexpected closed-trades list format.")
                for item in items:
                    updated_ms = int(item.get("updatedTime") or item.get("createdTime") or server_ms)
                    if updated_ms < cutoff_ms or updated_ms > server_ms:
                        continue
                    order_id = item.get("orderId") or f"{item.get('symbol')}_{updated_ms}"
                    ext_id = f"bybit_{category}_{order_id}_{updated_ms}"
                    if ext_id in chunk_seen_ids:
                        continue
                    chunk_seen_ids.add(ext_id)
                    avg_entry = item.get("avgEntryPrice")
                    avg_exit = item.get("avgExitPrice")
                    chunk_trades.append(NormalizedTrade(
                        external_id=ext_id,
                        exchange="bybit",
                        pair=item.get("symbol", ""),
                        # Bybit reports the closing order side: closing a long
                        # is Sell, while closing a short is Buy.
                        direction="LONG" if item.get("side") == "Sell" else "SHORT",
                        entry_price=float(avg_entry) if avg_entry not in (None, "") else None,
                        exit_price=float(avg_exit) if avg_exit not in (None, "") else None,
                        pnl=round(float(item.get("closedPnl", 0)), 4),
                        date=datetime.fromtimestamp(updated_ms / 1000, tz=timezone.utc).isoformat(),
                    ))

                raw_cursor = (result.get("nextPageCursor") or "").strip()
                next_cursor = unquote(raw_cursor) if raw_cursor else ""
                if not next_cursor or next_cursor in seen_cursors or not items:
                    break
                seen_cursors.add(next_cursor)
                cursor = next_cursor
                page_count += 1
                if page_count >= 1000:
                    raise HTTPException(status_code=400, detail="Bybit returned too many pages for a 7-day window.")
            return chunk_trades

        chunks = []
        chunk_end = server_ms
        while chunk_end > cutoff_ms:
            chunk_start = max(cutoff_ms, chunk_end - seven_days_ms)
            chunks.append((chunk_start, chunk_end))
            chunk_end = chunk_start - 1

        # A year requires about 52 time windows. Fetch a few windows at a
        # time so initial sync does not wait on hundreds of serial HTTP calls.
        semaphore = asyncio.Semaphore(8)

        async def limited_fetch(category: str, start_ms: int, end_ms: int):
            async with semaphore:
                return await fetch_chunk(category, start_ms, end_ms)

        tasks = [
            limited_fetch(category, start_ms, end_ms)
            for category in ("linear", "inverse")
            for start_ms, end_ms in chunks
        ]
        results = await asyncio.gather(*tasks)
        for chunk_trades in results:
            for trade in chunk_trades:
                if trade.external_id not in seen_ids:
                    seen_ids.add(trade.external_id)
                    normalized.append(trade)

    normalized.sort(key=lambda t: t.date, reverse=True)
    return normalized


async def sync_trades_from_exchange(payload: SyncRequest) -> List[NormalizedTrade]:
    exchange = payload.exchange.lower().strip()

    if exchange == "binance":
        return await fetch_binance_futures_trades(
            api_key=payload.api_key,
            api_secret=payload.api_secret,
            days=min(payload.days, 90),
        )

    if exchange == "bybit":
        return await fetch_bybit_closed_pnl(
            api_key=payload.api_key,
            api_secret=payload.api_secret,
            days=payload.days,
        )

    if exchange == "okx":
        raise HTTPException(
            status_code=403,
            detail="OKX integration is available on Pro plan.",
        )

    raise HTTPException(status_code=400, detail="Unsupported exchange")


async def fetch_bybit_open_positions(api_key: str, api_secret: str) -> List[CurrentPosition]:
    api_key, api_secret = api_key.strip(), api_secret.strip()
    recv_window = "10000"
    async with httpx.AsyncClient(timeout=httpx.Timeout(connect=5, read=10, write=5, pool=5)) as client:
        cursor = None
        positions = []
        while True:
            params = {"category": "linear", "settleCoin": "USDT", "limit": "200"}
            if cursor:
                params["cursor"] = cursor
            query = urlencode(sorted(params.items()))
            # Bybit recommends a local NTP-synchronised UTC clock for signed
            # requests. Avoid depending on the public time endpoint here: it
            # can be unavailable from hosting providers while private API
            # requests themselves remain reachable.
            timestamp = str(int(time.time() * 1000))
            signature = hmac.new(api_secret.encode(), f"{timestamp}{api_key}{recv_window}{query}".encode(), hashlib.sha256).hexdigest()
            headers = {
                "X-BAPI-API-KEY": api_key,
                "X-BAPI-SIGN": signature,
                "X-BAPI-TIMESTAMP": timestamp,
                "X-BAPI-RECV-WINDOW": recv_window,
            }
            response = await client.get(f"https://api.bybit.com/v5/position/list?{query}", headers=headers)
            data = _exchange_json(response, "Bybit")
            if not isinstance(data, dict):
                raise HTTPException(status_code=502, detail="Bybit returned an unexpected response format.")
            if response.status_code != 200 or data.get("retCode") != 0:
                raise HTTPException(status_code=400, detail=f"Bybit positions error: {data.get('retMsg') or response.text}")
            result = data.get("result", {})
            positions.extend(CurrentPosition(
                exchange="bybit",
                pair=item.get("symbol", ""),
                direction="LONG" if str(item.get("side", "")).lower() == "buy" else "SHORT",
                size=float(item.get("size") or 0),
                entry_price=float(item["avgPrice"]) if item.get("avgPrice") else None,
                mark_price=float(item["markPrice"]) if item.get("markPrice") else None,
                take_profit=float(item["takeProfit"]) if item.get("takeProfit") else None,
                stop_loss=float(item["stopLoss"]) if item.get("stopLoss") else None,
                unrealized_pnl=float(item.get("unrealisedPnl") or 0),
                leverage=float(item["leverage"]) if item.get("leverage") else None,
            ) for item in result.get("list", []) if float(item.get("size") or 0) > 0)
            cursor = result.get("nextPageCursor") or None
            if not cursor:
                break
        return positions


async def fetch_binance_open_positions(api_key: str, api_secret: str) -> List[CurrentPosition]:
    base_url = "https://fapi.binance.com"
    headers = {"X-MBX-APIKEY": api_key.strip()}
    async with httpx.AsyncClient(timeout=10.0) as client:
        async def signed_get(endpoint: str, params: dict):
            signed = {**params, "recvWindow": 5000, "timestamp": int(time.time() * 1000)}
            query = urlencode(signed)
            signature = sign_binance(query, api_secret.strip())
            response = await client.get(f"{base_url}{endpoint}?{query}&signature={signature}", headers=headers)
            data = _exchange_json(response, "Binance")
            if response.status_code != 200:
                detail = data.get("msg") if isinstance(data, dict) else None
                raise HTTPException(status_code=400, detail=f"Binance positions error: {detail or response.text}")
            return data

        raw_positions = await signed_get("/fapi/v2/positionRisk", {})
        open_orders = await signed_get("/fapi/v1/openOrders", {})
        positions = []
        for item in raw_positions:
            amount = float(item.get("positionAmt") or 0)
            if amount == 0:
                continue
            side = str(item.get("positionSide") or "BOTH").upper()
            direction = side if side in {"LONG", "SHORT"} else ("LONG" if amount > 0 else "SHORT")
            symbol_orders = [order for order in open_orders if order.get("symbol") == item.get("symbol") and str(order.get("positionSide") or "BOTH").upper() in {side, "BOTH"}]
            take_profit = next((float(order.get("stopPrice") or 0) for order in symbol_orders if "TAKE_PROFIT" in str(order.get("type", "")).upper() and float(order.get("stopPrice") or 0) > 0), None)
            stop_loss = next((float(order.get("stopPrice") or 0) for order in symbol_orders if "STOP" in str(order.get("type", "")).upper() and "TAKE_PROFIT" not in str(order.get("type", "")).upper() and float(order.get("stopPrice") or 0) > 0), None)
            positions.append(CurrentPosition(
                exchange="binance", pair=item.get("symbol", ""), direction=direction, size=abs(amount),
                entry_price=float(item["entryPrice"]) if item.get("entryPrice") else None,
                mark_price=float(item["markPrice"]) if item.get("markPrice") else None,
                take_profit=take_profit, stop_loss=stop_loss,
                unrealized_pnl=float(item.get("unRealizedProfit") or 0),
                leverage=float(item["leverage"]) if item.get("leverage") else None,
            ))
        return positions


async def fetch_open_positions(payload: SyncRequest) -> List[CurrentPosition]:
    exchange = payload.exchange.lower().strip()
    if exchange == "bybit":
        return await fetch_bybit_open_positions(payload.api_key, payload.api_secret)
    if exchange == "binance":
        return await fetch_binance_open_positions(payload.api_key, payload.api_secret)
    raise HTTPException(status_code=400, detail="Current positions are supported for Binance and Bybit")


async def fetch_exchange_equity(payload: SyncRequest) -> float:
    exchange = payload.exchange.lower().strip()
    if exchange == "bybit":
        api_key, api_secret = payload.api_key.strip(), payload.api_secret.strip()
        recv_window = "10000"
        async with httpx.AsyncClient(timeout=httpx.Timeout(connect=5, read=10, write=5, pool=5)) as client:
            params = {"accountType": "UNIFIED"}
            query = urlencode(sorted(params.items()))
            timestamp = str(int(time.time() * 1000))
            signature = hmac.new(api_secret.encode(), f"{timestamp}{api_key}{recv_window}{query}".encode(), hashlib.sha256).hexdigest()
            headers = {
                "X-BAPI-API-KEY": api_key,
                "X-BAPI-SIGN": signature,
                "X-BAPI-TIMESTAMP": timestamp,
                "X-BAPI-RECV-WINDOW": recv_window,
            }
            response = await client.get(f"https://api.bybit.com/v5/account/wallet-balance?{query}", headers=headers)
            data = response.json()
            if response.status_code != 200 or data.get("retCode") != 0:
                raise HTTPException(status_code=400, detail=f"Bybit account balance error: {data.get('retMsg') or response.text}")
            accounts = data.get("result", {}).get("list", [])
            if not accounts or accounts[0].get("totalEquity") is None:
                raise HTTPException(status_code=502, detail="Bybit did not return Unified account equity")
            return float(accounts[0]["totalEquity"])

    if exchange == "binance":
        api_key, api_secret = payload.api_key.strip(), payload.api_secret.strip()
        signed = {"recvWindow": 5000, "timestamp": int(time.time() * 1000)}
        query = urlencode(signed)
        signature = sign_binance(query, api_secret)
        async with httpx.AsyncClient(timeout=10.0) as client:
            response = await client.get(
                f"https://fapi.binance.com/fapi/v3/account?{query}&signature={signature}",
                headers={"X-MBX-APIKEY": api_key},
            )
            data = response.json()
            if response.status_code != 200:
                raise HTTPException(status_code=400, detail=f"Binance futures balance error: {data.get('msg') or response.text}")
            value = data.get("totalMarginBalance")
            if value is None:
                raise HTTPException(status_code=502, detail="Binance did not return futures account equity")
            return float(value)

    raise HTTPException(status_code=400, detail="Account balance tracking is supported for Binance and Bybit")
