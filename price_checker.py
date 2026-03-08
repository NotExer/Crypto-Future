import time
import requests

COINGECKO_BASE = "https://api.coingecko.com/api/v3"

_last_request_time = 0


def _get(url, params=None, timeout=15):
    """Hace request a CoinGecko con rate-limit y reintento."""
    global _last_request_time
    now = time.time()
    elapsed = now - _last_request_time
    if elapsed < 1.5:
        time.sleep(1.5 - elapsed)
    _last_request_time = time.time()

    resp = requests.get(url, params=params, timeout=timeout)
    if resp.status_code == 429:
        retry_after = int(resp.headers.get("Retry-After", 30))
        print(f"[PRICE_CHECKER] Rate limited, esperando {retry_after}s...")
        time.sleep(retry_after)
        _last_request_time = time.time()
        resp = requests.get(url, params=params, timeout=timeout)
    resp.raise_for_status()
    return resp


def get_prices(crypto_ids: list[str], currencies: list[str]) -> dict:
    """Obtiene precios actuales desde CoinGecko.
    Retorna dict como: {"bitcoin": {"usd": 65000, "cop": 250000000}}
    """
    if not crypto_ids or not currencies:
        return {}

    params = {
        "ids": ",".join(crypto_ids),
        "vs_currencies": ",".join(currencies),
    }
    try:
        resp = _get(f"{COINGECKO_BASE}/simple/price", params=params)
        return resp.json()
    except Exception as e:
        print(f"[PRICE_CHECKER] Error obteniendo precios: {e}")
        return {}


def search_cryptos(query: str) -> list[dict]:
    """Busca criptomonedas por nombre o símbolo."""
    try:
        resp = _get(f"{COINGECKO_BASE}/search", params={"query": query})
        coins = resp.json().get("coins", [])
        return [{"id": c["id"], "name": c["name"], "symbol": c["symbol"], "thumb": c["thumb"]} for c in coins[:15]]
    except Exception as e:
        print(f"[PRICE_CHECKER] Error buscando cryptos: {e}")
        return []


def get_supported_currencies() -> list[str]:
    """Retorna las monedas fiat/cripto soportadas por CoinGecko."""
    try:
        resp = _get(f"{COINGECKO_BASE}/simple/supported_vs_currencies")
        return resp.json()
    except Exception as e:
        print(f"[PRICE_CHECKER] Error obteniendo monedas soportadas: {e}")
        return ["usd", "cop", "eur", "btc", "eth"]


def get_market_chart(crypto_id: str, currency: str, days: int = 7) -> dict:
    """Obtiene datos históricos de precio para graficar."""
    try:
        params = {"vs_currency": currency, "days": days}
        resp = _get(f"{COINGECKO_BASE}/coins/{crypto_id}/market_chart", params=params)
        data = resp.json()
        return {
            "prices": data.get("prices", []),
            "market_caps": data.get("market_caps", []),
            "total_volumes": data.get("total_volumes", []),
        }
    except Exception as e:
        print(f"[PRICE_CHECKER] Error obteniendo market chart: {e}")
        return {"prices": [], "market_caps": [], "total_volumes": []}


def get_top_coins(currency: str = "usd", count: int = 10) -> list[dict]:
    """Obtiene las top criptomonedas con precio, cambio 24h y sparkline."""
    try:
        params = {
            "vs_currency": currency,
            "order": "market_cap_desc",
            "per_page": count,
            "page": 1,
            "sparkline": "true",
            "price_change_percentage": "24h",
        }
        resp = _get(f"{COINGECKO_BASE}/coins/markets", params=params)
        coins = resp.json()
        return [
            {
                "id": c["id"],
                "name": c["name"],
                "symbol": c["symbol"].upper(),
                "image": c["image"],
                "current_price": c["current_price"],
                "price_change_percentage_24h": c.get("price_change_percentage_24h", 0),
                "market_cap": c.get("market_cap", 0),
                "sparkline": c.get("sparkline_in_7d", {}).get("price", []),
            }
            for c in coins
        ]
    except Exception as e:
        print(f"[PRICE_CHECKER] Error obteniendo top coins: {e}")
        return []
